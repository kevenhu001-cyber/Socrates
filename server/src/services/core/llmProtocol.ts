import { createHash, randomUUID } from 'node:crypto';
import { TRANSIENT_RETRYABLE_STATUS } from './llm/retry.js';
import {
  assertThinkingModeSupported,
  instantEncodingFor,
  mapEffortLevel,
  resolveModelCapability,
  type ModelCapability,
} from '../../lib/modelCapabilities.js';

/** Provider contracts, verified against official docs on 2026-10-23/24.
 * Keep model-specific controls here rather than guessing from a brand name.
 * See docs/audits/2026-10-23-provider-api-contracts.md for sources and
 * lib/modelCapabilities.ts for the registry those controls are read from. */

/** The declared capabilities of a model id. */
export function modelCapability(model: string): ModelCapability {
  return resolveModelCapability(model);
}

/** Local capability gate. Throws before any upstream call is made. */
export function validateThinkingMode(
  model: string,
  effort?: string,
  extra?: Record<string, unknown>,
): void {
  assertThinkingModeSupported(resolveModelCapability(model), effort, extra);
}

export interface ProviderControls {
  /** The capabilities the request was built from. */
  capability: ModelCapability;
  /**
   * Body keys a compatibility fallback must not drop.
   *
   * Dropping one of these changes what the model does — it would resume
   * thinking although the user asked for Instant, or lose the reasoning
   * channel the UI renders as a thinking pill.
   */
  protectedKeys: string[];
}

/**
 * Apply every provider-specific control to a request body.
 *
 * The body arrives carrying the OpenAI-standard fields plus whatever the
 * client put in `extra_body`. This function reconciles them with what the
 * model is actually documented to accept:
 *
 *   - "no thinking" is encoded the way THIS model accepts it, or not sent
 *     at all when the model never thinks;
 *   - a reasoning-effort level is translated into the provider's own
 *     vocabulary, or omitted when the provider ignores or rejects it;
 *   - fields the provider does not accept (temperature, service_tier) are
 *     removed instead of being sent and ignored.
 */
export function applyProviderControls(
  body: Record<string, unknown>,
  opts: {
    model: string;
    apiBase: string;
    userId?: string | null;
    reasoning_effort?: string;
    extra_body?: Record<string, unknown>;
    /** Per-provider override (`api_keys.instant_encoding`). */
    instantEncoding?: string | null;
  },
): ProviderControls {
  const capability = resolveModelCapability(opts.model);
  assertThinkingModeSupported(capability, opts.reasoning_effort, opts.extra_body);
  const protectedKeys = new Set<string>();

  /* ── Thinking and effort ─────────────────────────────────────────── */
  const effort = opts.reasoning_effort;
  if (effort === 'none') {
    const encoding = instantEncodingFor(capability, opts.apiBase, opts.instantEncoding);
    if (encoding === 'thinking_disabled') {
      delete body.reasoning_effort;
      body.thinking = { type: 'disabled' };
      protectedKeys.add('thinking');
    } else if (encoding === 'enable_thinking_false') {
      delete body.reasoning_effort;
      body.enable_thinking = false;
      protectedKeys.add('enable_thinking');
    } else if (encoding === 'chat_template_kwargs') {
      delete body.reasoning_effort;
      body.chat_template_kwargs = { enable_thinking: false };
      protectedKeys.add('chat_template_kwargs');
    } else if (encoding === 'reasoning_effort_none') {
      body.reasoning_effort = 'none';
    } else if (capability.thinking === 'not_applicable') {
      /* The model never thinks, so "no thinking" needs no switch. Sending
       * one would be a field the provider may reject. */
      delete body.reasoning_effort;
    } else {
      /* Nothing is declared for this model. The OpenAI-standard field is
       * the only expression of "no thinking" that needs no vendor guess. */
      body.reasoning_effort = 'none';
    }
  } else if (effort) {
    const mapped = mapEffortLevel(capability, effort);
    if (mapped) body.reasoning_effort = mapped;
    else delete body.reasoning_effort;
  } else if (capability.defaultEffort) {
    const mapped = mapEffortLevel(capability, capability.defaultEffort);
    body.reasoning_effort = mapped ?? capability.defaultEffort;
  }

  /* The model always thinks; pin the documented mode so a provider default
   * change cannot silently alter it. */
  if (capability.adaptiveThinking) {
    body.thinking = { type: 'adaptive' };
    protectedKeys.add('thinking');
  }

  /* Every thinking turn asks the provider for a public reasoning summary —
     the OpenAI-compatible `reasoning.summary` request OpenRouter documents.
     Endpoints that know the field (OpenRouter, some OpenAI-compatible
     gateways) return `reasoning.summary` details the stream already
     publishes to the UI; endpoints that reject unknown fields get the
     compatibility variant with it stripped, so it is never protected. */
  const thinkingOff =
    body.reasoning_effort === 'none' ||
    (typeof body.thinking === 'object' &&
      body.thinking !== null &&
      (body.thinking as { type?: string }).type === 'disabled') ||
    body.enable_thinking === false ||
    (typeof body.chat_template_kwargs === 'object' &&
      body.chat_template_kwargs !== null &&
      (body.chat_template_kwargs as { enable_thinking?: boolean }).enable_thinking === false);
  if (!thinkingOff && capability.thinking !== 'not_applicable') {
    const requested =
      typeof body.reasoning === 'object' && body.reasoning !== null
        ? (body.reasoning as Record<string, unknown>)
        : {};
    body.reasoning = { ...requested, summary: 'auto' };
  }

  /* ── Token accounting ────────────────────────────────────────────── */
  if (capability.maxTokensParam === 'max_completion_tokens') {
    const maxTokens = body.max_tokens;
    if (maxTokens !== undefined) {
      body.max_completion_tokens = maxTokens;
      delete body.max_tokens;
    }
  }

  /* ── Fields the provider does not honour ─────────────────────────── */
  if (
    !capability.supportsTemperature ||
    /* The GPT-6 family documents that temperature must be removed unless
       reasoning is switched off. Sending it anyway is a 400, not a hint. */
    (capability.temperatureRequiresNoReasoning && body.reasoning_effort !== 'none')
  ) {
    /* Sending a knob the provider ignores implies it takes effect. */
    delete body.temperature;
  }
  if (!capability.supportsServiceTier) {
    delete body.service_tier;
  }
  if (capability.supportsReasoningSplit) {
    /* The reasoning channel is what the UI renders as a thinking pill. */
    body.reasoning_split = true;
    protectedKeys.add('reasoning_split');
  }

  // user_id is server-owned, opaque and stable. Only send it to the documented
  // first-party endpoint; a gateway may implement a different parameter set.
  let host = '';
  try {
    host = new URL(opts.apiBase).hostname;
  } catch {
    /* empty-catch: intentional — the URL was validated when the provider was configured */
  }
  if (host === 'api.deepseek.com' && opts.userId) {
    body.user_id = `socrates_${createHash('sha256').update(opts.userId).digest('hex').slice(0, 32)}`;
  }

  return { capability, protectedKeys: [...protectedKeys] };
}

export function providerHeaders(apiKey: string, stream: boolean): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    Accept: stream ? 'text/event-stream' : 'application/json',
    'Accept-Encoding': 'identity',
    'User-Agent': 'Socrates/0.1',
    'X-Request-Id': randomUUID(),
  };
}

/** Never remove tools/reasoning in response to an unrelated invalid request.
 * An unknown 400 is terminal: blind compatibility attempts multiply traffic
 * and can break the assistant/tool-result protocol. */
export function permitsCompatibilityFallback(body: string, reason: string): boolean {
  /* A nested tool-schema field named temperature/priority is not the
     top-level toggle — never strip body fields over a schema diagnostic. */
  if (/\btools(?:\[\d+\]|\.\d+)\.|\bfunction\.parameters\b/i.test(body)) return false;
  if (
    /context.{0,30}(?:exceed|length|limit)|requires? adaptive|thinking.{0,30}(?:disabled|not supported)|invalid.{0,20}(?:api.?key|messages)|reasoning_content.{0,40}(?:missing|required)/i.test(
      body,
    )
  )
    return false;
  if (reason === 'provider-400-with-tool-choice') {
    return (
      /tool[_ -]?choice/i.test(body) &&
      /unsupported|not supported|unknown|unrecognized|unexpected|not allowed|not permitted|extra (?:input|field)|reject|only supports?/i.test(
        body,
      )
    );
  }
  /* A rejected tool_choice or tool-schema diagnostic must not masquerade
     as a generic "tools unsupported" fallback — tools stay. */
  if (
    reason === 'provider-400-with-tools' &&
    /tool[_ -]?choice|tools?\s*(?:\[|\.\d)|tool_calls?|tool_call_id|tool (?:schema|parameters)|function\.parameters/i.test(
      body,
    )
  )
    return false;
  const field =
    reason === 'provider-400-without-priority'
      ? 'service_tier|priority'
      : reason === 'provider-400-with-temperature'
        ? 'temperature'
        : reason === 'provider-400-with-tools'
          ? 'tools?|tool_choice|function.call'
          : reason === 'provider-400-with-stream-options'
            ? 'stream_options|include_usage'
            : reason === 'provider-400-with-cache-options'
              ? 'prompt_cache_key|session_id|cache_control'
              : 'reasoning_effort|reasoning_split|reasoning|thinking|enable_thinking|chat_template_kwargs';
  return (
    new RegExp(`(?:${field})`, 'i').test(body) &&
    /unsupported|not supported|unknown|unrecognized|unexpected|not allowed|not permitted|extra (?:input|field)|reject/i.test(
      body,
    )
  );
}

/**
 * Classify an error embedded in an HTTP-200 body (or an SSE frame).
 * `terminal: true` means the request must NOT be replayed: the failure is
 * deterministic (auth, spent balance, unknown shape) or the payload already
 * delivered output, so a retry would duplicate work or bill. A diagnosed
 * invalid-request 400 is also non-terminal — it feeds the compatibility
 * variant selection, never an ordinary transient retry. Only an explicitly
 * transient report — a rate-limit code/type, or a real HTTP status in the
 * transient set — may be retried; a default-mapped 502 is terminal.
 */
export function providerPayloadFailure(
  payload: unknown,
): { status: number; body: string; terminal?: boolean } | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const baseResp =
    p.base_resp && typeof p.base_resp === 'object' && !Array.isArray(p.base_resp)
      ? (p.base_resp as Record<string, unknown>)
      : null;
  const error =
    p.error && typeof p.error === 'object' && !Array.isArray(p.error)
      ? (p.error as Record<string, unknown>)
      : null;
  const code = Number(baseResp?.status_code ?? error?.code ?? p.code ?? 0);
  if (!p.error && !(baseResp && Number.isFinite(code) && code !== 0) && !(code && !p.choices))
    return null;
  const message = String(
    error?.message || p.error || baseResp?.status_msg || p.message || 'Upstream error',
  );
  /* Type and code are both meaningful — a `rate_limit_error` wrapper around
     an `insufficient_quota` code must still read as a spent balance. */
  const type = [error?.type, error?.code].filter((v) => typeof v === 'string').join(' ');
  /* A payload that already reported usage, choices or tool calls alongside
     its error produced output — replaying would double-bill it. */
  const producedOutput =
    Boolean(p.usage && typeof p.usage === 'object') ||
    (Array.isArray(p.choices) && p.choices.length > 0) ||
    Boolean(p.tool_calls);
  /* Real HTTP codes can hide in nested fields as well as the envelope. */
  const httpStatus = [Number(error?.status), Number(p.status), code].find(
    (n) => Number.isFinite(n) && n >= 400 && n <= 599,
  );
  /* A spent balance is terminal even when the message text alone is vague
     or mentions rate limits — the explicit type/code wins. rpm/tpm
     exhaustion inside `quota_exceeded_error` stays temporary. */
  const permanentQuota =
    /insufficient[_ ](?:quota|balance)/i.test(type) || isPermanentQuotaError(message);
  const status =
    code === 1004 || /auth|invalid.api.key/i.test(type)
      ? 401
      : code === 1008
        ? 402
        : code === 2013 || /invalid.request|bad.request/i.test(type)
          ? 400
          : httpStatus !== undefined && !TRANSIENT_RETRYABLE_STATUS.has(httpStatus)
            ? httpStatus
            : [1002, 1039, 1045, 2045, 2046, 2062].includes(code) || /rate.limit|quota/i.test(type)
              ? 429
              : (httpStatus ?? 502);
  const explicitTransient =
    (status === 429 && !permanentQuota) ||
    (httpStatus !== undefined && httpStatus === status && TRANSIENT_RETRYABLE_STATUS.has(status));
  /* The typed insufficient_quota must surface as quota_exhausted even when
     the human message is vague — LlmProviderError re-derives the reason
     from this body, so keep a safe internal marker on it. */
  const body = permanentQuota ? 'insufficient_quota' : message;
  return {
    status,
    body,
    terminal: producedOutput || permanentQuota || (status !== 400 && !explicitTransient),
  };
}

export function isPermanentQuotaError(body: string): boolean {
  // Explicit balance codes outrank a generic rate_limit_error wrapper.
  if (/\binsufficient_(?:quota|balance)\b/i.test(body)) return true;
  // "quota_exceeded_error: rpm exhausted" is a temporary rate limit, not a
  // spent balance. Classify the actual provider message, not just its type.
  return (
    /insufficient[_ ]balance|credit balance|payment required|billing|monthly.{0,25}(?:quota|limit)|daily.{0,25}(?:quota|limit)|(?:quota|credits?) (?:exhausted|exceeded)/i.test(
      body,
    ) && !/rpm|tpm|per.minute|rate.limit/i.test(body)
  );
}
