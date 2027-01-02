/**
 * Single owner of the upstream POST loop for both the buffered and the
 * streaming completion paths. Variants, attempt counts and the shared
 * wall-clock backoff budget live here; the response-specific work (JSON
 * parse / SSE consume) is injected as `consume`.
 */
import { modelCapability, isPermanentQuotaError, providerHeaders } from '../llmProtocol.js';
import {
  observeProviderCall,
  type ProviderOutcome,
  type ProviderReply,
} from '../../../lib/telemetry.js';
import { createUpstreamRetryBudget } from '../../../lib/upstreamRetryBudget.js';
import { chatCompletionsEndpoint } from '../../../lib/providerUrl.js';
import { getLlmDispatcher, markLlmActivity } from './dispatcher.js';
import {
  LlmProviderError,
  type ChatCompletionRequestOptions,
  type TurnCompatibility,
} from './types.js';
import {
  RATE_LIMIT_STATUS,
  TRANSIENT_ATTEMPTS,
  attemptsForUpstreamStatus,
  isRetryableUpstreamStatus,
  isTransientSocketReset,
  sleep,
  upstreamRetryDelayMs,
} from './retry.js';
import { nextCompatibilityVariant, requestBodyVariants } from './protocol.js';

export type ProviderFailure = { status: number; body: string; terminal?: boolean };
export type ProviderResult<T> = { value: T; reply: ProviderReply } | { failure: ProviderFailure };

function failureOutcome(error: LlmProviderError): ProviderOutcome {
  if (error.reason === 'quota_exhausted' || error.status === 402) return 'quota';
  if (error.status === 429) return 'rate_limit';
  if (error.status === 401 || error.status === 403) return 'auth';
  if (error.status >= 500 || isRetryableUpstreamStatus(error.status)) return 'upstream';
  return 'rejected';
}

export async function requestProvider<T>(
  opts: ChatCompletionRequestOptions,
  stream: boolean,
  consume: (response: Response) => Promise<ProviderResult<T>>,
): Promise<{ value: T; speedApplied: 'standard' | 'fast' }> {
  const observation = observeProviderCall(stream);
  let outcome: ProviderOutcome = 'local';
  try {
    return await sendRequest(opts, stream, consume, observation.attempt, (stage) => {
      outcome = stage;
    });
  } catch (error) {
    if (error instanceof LlmProviderError) outcome = failureOutcome(error);
    if (error instanceof Error && error.name === 'AbortError') outcome = 'cancelled';
    throw error;
  } finally {
    observation.finish(opts.signal?.aborted ? 'cancelled' : outcome);
  }
}

async function sendRequest<T>(
  opts: ChatCompletionRequestOptions,
  stream: boolean,
  consume: (response: Response) => Promise<ProviderResult<T>>,
  recordAttempt: ReturnType<typeof observeProviderCall>['attempt'],
  setOutcome: (stage: ProviderOutcome) => void,
) {
  const { apiKey, signal } = opts;
  const endpoint = chatCompletionsEndpoint(opts.apiBase);
  const budget = createUpstreamRetryBudget();
  const variants = requestBodyVariants(opts, stream);
  /* Optional fields this call had to drop; committed to the turn-scoped set
     only after the call actually produced output. */
  const learned: TurnCompatibility = new Set();
  for (let index = 0; ;) {
    const variant = variants[index];
    const body = JSON.stringify(variant.body);
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted)
        throw Object.assign(new Error('LLM request aborted'), { name: 'AbortError' });
      markLlmActivity();
      setOutcome('transport');
      recordAttempt(attempt > 0 ? 'retry' : index === 0 ? 'initial' : 'compatibility');
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: providerHeaders(apiKey, stream),
          body,
          signal,
          dispatcher: getLlmDispatcher(endpoint),
        } as unknown as RequestInit);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') throw err;
        if (signal?.aborted)
          throw Object.assign(new Error('LLM request aborted'), { name: 'AbortError' });
        const retryDelayMs = isTransientSocketReset(err) ? 350 : 1000;
        if (attempt >= TRANSIENT_ATTEMPTS - 1 || !budget.reserve(retryDelayMs))
          throw Object.assign(err as Error, { retryable: false });
        await sleep(retryDelayMs, signal);
        continue;
      }
      /* A HTTP-200 body can still carry a provider failure (base_resp,
         error object); `consume` reports those as failures so they obey
         the same status/terminal retry contract as a real HTTP error. */
      setOutcome('response');
      const result: ProviderResult<T> = response.ok
        ? await consume(response)
        : {
            failure: {
              status: response.status,
              body: await response.text().catch(() => ''),
            },
          };
      if ('value' in result) {
        setOutcome(result.reply);
        /* Only a usable reply proves the stripped fields were the problem —
           never learn from an empty/filtered/cancelled call or a throw. */
        if (result.reply === 'output' && !signal?.aborted && opts.turnCompatibility) {
          for (const field of learned) opts.turnCompatibility.add(field);
        }
        return { value: result.value, speedApplied: variant.speedApplied };
      }
      const { status, body: errBody, terminal } = result.failure;
      const permanent = isPermanentQuotaError(errBody);
      const delayMs = upstreamRetryDelayMs(status, attempt, response.headers.get('retry-after'));
      const fallback =
        !terminal && !permanent && status === 400
          ? nextCompatibilityVariant(variants, index, errBody)
          : -1;
      if (status === 400) {
        console.warn(
          '[LLM] rejected request',
          JSON.stringify({
            capability: modelCapability(opts.model).id,
            variant: variant.reason,
            fields: Object.keys(variant.body),
            toolCount: Array.isArray(opts.tools) ? opts.tools.length : 0,
            stream,
          }),
        );
      }
      if (fallback >= 0) {
        switch (variants[fallback].reason) {
          case 'provider-400-without-priority':
            learned.add('service_tier');
            break;
          case 'provider-400-with-temperature':
            learned.add('temperature');
            break;
          case 'provider-400-with-stream-options':
            learned.add('stream_options');
            break;
          case 'provider-400-with-tool-choice':
            if (variant.body.tool_choice === 'auto') learned.add('auto_choice');
            break;
          /* The strictest variant drops every optional reasoning field —
             remember only the decorative summary request the other
             fields do not map to a tracked key. */
          case 'provider-400-with-optional-fields':
            learned.add('reasoning');
            break;
        }
        console.warn(
          '[LLM] provider rejected optional request fields; retrying with compatibility payload',
          JSON.stringify({ status, variant: variants[fallback].reason, stream }),
        );
        index = fallback;
        break;
      }
      if (
        terminal ||
        permanent ||
        !isRetryableUpstreamStatus(status) ||
        attempt >= attemptsForUpstreamStatus(status) - 1 ||
        !budget.reserve(delayMs)
      ) {
        console.warn(
          '[LLM] request failed',
          JSON.stringify({ status, attempts: attempt + 1, stream }),
        );
        throw new LlmProviderError(
          status,
          errBody,
          status === RATE_LIMIT_STATUS && !permanent ? delayMs : undefined,
        );
      }
      console.warn(
        '[LLM] upstream ' + status + '; retrying',
        JSON.stringify({ attempt: attempt + 1, delayMs, stream }),
      );
      await sleep(delayMs, signal);
    }
  }
}
