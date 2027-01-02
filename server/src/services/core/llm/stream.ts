/**
 * Streaming chat completion over OpenAI-compatible SSE.
 */
import { randomUUID } from 'node:crypto';
import { providerPayloadFailure } from '../llmProtocol.js';
import { observePromptCacheUsage } from '../../../lib/promptCacheUsage.js';
import { type ChatCompletionRequestOptions } from './types.js';
import { isToolFinishReason } from './protocol.js';
import { requestProvider, type ProviderResult, type ProviderFailure } from './request.js';
import {
  appendToolArgumentDelta,
  createToolArgumentStream,
  mergeToolNameDelta,
} from './toolArgs.js';
import { isRecord, publicSummaryText, reasoningText, visibleTypedText } from './values.js';

export async function streamChatCompletion(
  opts: ChatCompletionRequestOptions & { usedToolCallIds?: Set<string> },
  onChunk: (chunk: string) => void,
  onDone: (info: {
    finishReason: string | null;
    usage?: unknown;
    reasoningDetails?: Record<string, unknown>[];
  }) => void,
  onError: (err: Error) => void,
  onReasoning?: (reasoning: string) => void,
  onToolUse?: (tc: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }) => void,
  onToolCallDelta?: (delta: {
    index: number;
    id?: string;
    name?: string;
    argumentsDelta?: string;
    arguments: string;
    final?: boolean;
  }) => void,
  onPublicSummary?: (summary: string) => void,
) {
  const { signal, tools } = opts;

  try {
    type StreamValue = {
      finishReason: string | null;
      usage?: unknown;
      reasoningDetails?: Record<string, unknown>[];
    };

    /* Consume one successful response body. A provider failure hidden in a
       200 payload — base_resp / error object, SSE or bare JSON — returns
       `{failure}` so requestProvider can apply the same retry contract as
       a real HTTP error. Once real output has committed to the caller the
       failure is forced terminal: replaying would duplicate content. */
    const consume = async (response: Response): Promise<ProviderResult<StreamValue>> => {
      if (!response.body) throw new Error('LLM API returned empty body');
      const reader = response.body.getReader();
      try {
        const decoder = new TextDecoder();
        let buffer = '';
        let bareJson = '';
        let finishReason: string | null = null;
        const reasoningDetails: Record<string, unknown>[] = [];
        let pendingPublicSummary = '';
        let publishedSummary = '';
        const acceptSummary = (text: string, snapshot = false) => {
          if (!text || !onPublicSummary) return;
          const next = text.slice(0, 500);
          if (snapshot && (publishedSummary || !next.startsWith(pendingPublicSummary))) return;
          // Some gateways stream growing snapshots instead of suffixes.
          if (next.startsWith(pendingPublicSummary)) pendingPublicSummary = next;
          else pendingPublicSummary += next.slice(0, 500 - pendingPublicSummary.length);
        };
        const flushPublicSummary = () => {
          const summary = pendingPublicSummary.trim();
          pendingPublicSummary = '';
          if (
            !summary ||
            summary === publishedSummary ||
            /<\/?(?:think|thinking|reasoning|analysis)\b/i.test(summary)
          )
            return;
          publishedSummary = summary;
          onPublicSummary?.(summary);
        };
        /* Raw `usage` object from the upstream, if it sent one. Kept raw rather
           than normalised here so services/core/usageTracker.ts owns the
           per-provider shape handling in exactly one place. */
        let providerUsage: unknown = null;
        /* tool_call deltas arrive indexed by `index`. We accumulate them
           into full {id, type, function:{name, arguments}} objects that
           mirror what the model would have produced in a non-streaming
           response. Providers that omit `index` are tracked by id instead
           (see _accumulateToolCall). */
        const toolCallAcc = new Map();
        // Some compatible providers restart IDs on every request. Reserve one
        // ID per slot before emitting any preview so a failed/committed surface
        // cannot be reused by a later call in this same turn.
        const usedToolCallIds = opts.usedToolCallIds ?? new Set<string>();
        const claimToolCallId = (upstreamId = ''): string => {
          let id = upstreamId.slice(0, 160);
          while (!id || usedToolCallIds.has(id)) id = `call_${randomUUID()}`;
          usedToolCallIds.add(id);
          return id;
        };
        const offeredNames = tools?.map((tool) => tool.function.name) ?? [];
        const _toolSlotById = new Map<string, number>();
        let _nextToolSlot = 0;
        let _lastToolSlot = -1;
        /* throttle the tool_call_delta emission so a
           high-frequency upstream doesn't flood the SSE channel. We coalesce
           the per-delta callbacks to at most one per ~30 ms (or every 64
           bytes of accumulated arguments) so the client gets a smooth
           typewriter effect instead of jittery 1-char bursts. */
        const lastToolDeltas = new Map<
          number,
          { at: number; bytes: number; id?: string; name: string }
        >();
        const _emitToolDelta = (entry: {
          __index: number;
          id?: string;
          function: { name: string; arguments: string };
        }) => {
          if (typeof onToolCallDelta !== 'function') return;
          const now = Date.now();
          const bytes = (entry.function.arguments || '').length;
          const name = entry.function.name;
          const last = lastToolDeltas.get(entry.__index);
          if (
            last &&
            last.id === entry.id &&
            last.name === name &&
            now - last.at < 30 &&
            bytes - last.bytes < 64
          )
            return;
          lastToolDeltas.set(entry.__index, { at: now, bytes, id: entry.id, name });
          try {
            onToolCallDelta({
              index: entry.__index,
              id: entry.id,
              name,
              arguments: entry.function.arguments,
            });
          } catch {
            /* empty-catch: intentional — a consumer callback threw; stream parsing must continue */
          }
        };
        const _accumulateToolCall = (
          tc: Record<string, unknown>,
          positionInDelta = 0,
          entriesInDelta = 1,
        ) => {
          const rawIndex = tc.index;
          const id = typeof tc.id === 'string' && tc.id ? tc.id : '';
          /* Slot resolution, most reliable signal first:
             1. `index` — the OpenAI contract, present on every delta of a call.
             2. a known id — the provider omits `index` but identifies the call.
             3. a NEW id with no index — a second call; it gets its own slot.
                Folding it onto slot 0 (the old fallback) overwrote the first
                call's arguments and lost one of the two calls entirely.
             4. several entries packed into one delta with neither field — the
                array position is the only ordering we have.
             5. a single anonymous entry — a continuation of the open call. */
          let slot: number;
          if (Number.isInteger(rawIndex)) slot = rawIndex as number;
          else if (id && _toolSlotById.has(id)) slot = _toolSlotById.get(id)!;
          else if (id) slot = _nextToolSlot;
          else if (entriesInDelta > 1) slot = positionInDelta;
          else slot = _lastToolSlot >= 0 ? _lastToolSlot : _nextToolSlot;
          if (id) _toolSlotById.set(id, slot);
          _nextToolSlot = Math.max(_nextToolSlot, slot + 1);
          _lastToolSlot = slot;

          const functionPart =
            tc.function && typeof tc.function === 'object'
              ? (tc.function as Record<string, unknown>)
              : undefined;
          const incomingName = functionPart?.name ?? tc.name;
          const incomingArguments = functionPart?.arguments ?? tc.arguments;
          const prev = toolCallAcc.get(slot) || {
            id: undefined,
            type: 'function',
            function: { name: '', arguments: '' },
            __index: slot,
            __argStream: createToolArgumentStream(),
          };
          /* The stream mode is per call slot, so a provider that snapshots
             arguments is detected once and then trusted for the whole call. */
          const argStream = appendToolArgumentDelta(prev.__argStream, incomingArguments);
          const next = {
            id: prev.id ?? (id ? claimToolCallId(id) : undefined),
            type: 'function' as const,
            function: {
              name: mergeToolNameDelta(prev.function.name, incomingName, offeredNames),
              arguments: argStream.text,
            },
            __index: slot,
            __argStream: argStream,
          };
          toolCallAcc.set(slot, next);
          _emitToolDelta(next);
        };

        /* Anything already handed to a downstream callback makes a retry
           unsafe: replaying the request would double-emit it. A role-only
           delta commits nothing and may still be discarded. `sawAnswer` /
           `sawReasoning` track real visible output separately so a usage- or
           finish-only frame cannot suppress a later complete message, while
           `committed` keeps the wider, conservative meaning for retries. */
        let committed = false;
        let sawAnswer = false;
        let hasText = false;
        let sawReasoning = false;
        let failure: ProviderFailure | null = null;

        // Both complete lines and the final unterminated line use the same parser.
        const consumeLine = (line: string): 'continue' | 'done' | 'error' => {
          const trimmed = line.trim();
          const isData = trimmed.startsWith('data:');
          if (!isData && !bareJson && !trimmed.startsWith('{')) return 'continue';
          const payload = isData ? trimmed.slice(5).trimStart() : bareJson + trimmed;
          bareJson = '';
          if (payload === '[DONE]') return 'done';
          let json;
          try {
            json = JSON.parse(payload);
          } catch {
            // Some gateways return a pretty-printed error body with HTTP 200.
            // Bound this buffer and reset it as soon as real SSE data arrives.
            if (!isData && payload.length < 65_536) bareJson = payload;
            return 'continue';
          }
          if (!isRecord(json)) return 'continue';
          const error = providerPayloadFailure(json);
          if (error) {
            failure = { ...error, terminal: committed || error.terminal };
            return 'error';
          }
          const choice = Array.isArray(json.choices) ? json.choices[0] : undefined;
          /* A one-time complete `choices[0].message` snapshot is accepted —
             some gateways answer a stream request with a bare JSON body or a
             `data:` frame carrying `message` instead of deltas. Non-assistant
             roles and arbitrary non-data lines stay ignored. */
          const message =
            isRecord(choice) &&
            isRecord(choice.message) &&
            (choice.message.role === undefined || choice.message.role === 'assistant')
              ? choice.message
              : undefined;
          if (!isData && !message) return 'continue';
          // Usage may arrive in a frame with no choices, after the final delta.
          if (isRecord(json.usage)) {
            providerUsage = json.usage;
            committed = true;
          }
          if (!isRecord(choice)) {
            // A gateway may forward the typed Responses summary alongside
            // Chat Completions deltas. The final snapshot repeats the deltas.
            if (finishReason !== 'content_filter' && onPublicSummary) {
              if (
                json.type === 'response.reasoning_summary_text.delta' &&
                typeof json.delta === 'string'
              )
                acceptSummary(json.delta);
              if (
                json.type === 'response.reasoning_summary_text.done' &&
                typeof json.text === 'string'
              )
                acceptSummary(json.text, true);
            }
            return 'continue';
          }
          /* content_filter is terminal output suppression — a later
             finish_reason must never reopen it, and deltas after the filter
             frame stay suppressed. The frame carrying the finish_reason
             itself still counts: providers send the refusal text and the
             filter marker together, and dropping it would end the turn
             with no visible answer. */
          const alreadyFiltered = finishReason === 'content_filter';
          if (
            !alreadyFiltered &&
            typeof choice.finish_reason === 'string' &&
            choice.finish_reason
          ) {
            finishReason = choice.finish_reason;
            committed = true;
          }
          /* Feed a message snapshot through the SAME accumulator as a delta,
             but only while no real answer already streamed — a final echoed
             message would otherwise duplicate the text. */
          const snapshot =
            !isRecord(choice.delta) && message && !sawAnswer && finishReason !== 'content_filter'
              ? message
              : undefined;
          const delta = isRecord(choice.delta) ? choice.delta : snapshot;
          // A final message snapshot can be the only source of a public
          // summary even if prose and private reasoning already streamed.
          if (message && finishReason !== 'content_filter' && onPublicSummary) {
            acceptSummary(publicSummaryText(message), true);
          }
          if (!isRecord(delta) || alreadyFiltered) return 'continue';
          const content =
            typeof delta.content === 'string' ? delta.content : visibleTypedText(delta.content);
          /* A snapshot may repeat reasoning the deltas already emitted —
             skip its reasoning so it is not announced twice. */
          const skipReasoning = Boolean(snapshot && sawReasoning);
          const details =
            !skipReasoning && Array.isArray(delta.reasoning_details)
              ? delta.reasoning_details.filter(isRecord)
              : [];
          // Keep provider blocks unchanged and ordered for the next tool hop.
          reasoningDetails.push(...details);
          const reasoning =
            (!skipReasoning && reasoningText(delta)) ||
            details
              .filter(
                (detail) => detail.type === 'reasoning.text' && typeof detail.text === 'string',
              )
              .map((detail) => detail.text)
              .join('');
          const hasTools =
            (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) ||
            isRecord(delta.function_call);
          if (content || hasTools) sawAnswer = true;
          if (content.trim()) hasText = true;
          if (reasoning || details.length) sawReasoning = true;
          if (sawAnswer || sawReasoning) committed = true;
          if (reasoning && onReasoning) {
            try {
              onReasoning(reasoning);
            } catch {
              /* empty-catch: intentional — a reasoning listener must not break stream parsing */
            }
          }
          // Buffer only typed public summaries, never reasoning.text,
          // reasoning_content or encrypted blocks. Publish at a phase boundary
          // so the transcript doesn't reflow for every streamed token.
          if (onPublicSummary && finishReason !== 'content_filter') {
            if (!snapshot) acceptSummary(publicSummaryText(delta));
            if (content || hasTools) flushPublicSummary();
          }
          /* A filtered finish never dispatches its calls, so accumulating
             them would only leak tool previews for work that cannot run. */
          if (finishReason !== 'content_filter') {
            if (Array.isArray(delta.tool_calls)) {
              for (let i = 0; i < delta.tool_calls.length; i++) {
                const call = delta.tool_calls[i];
                if (isRecord(call)) _accumulateToolCall(call, i, delta.tool_calls.length);
              }
            }
            if (isRecord(delta.function_call)) _accumulateToolCall(delta.function_call);
          }
          if (content) onChunk(content);
          return 'continue';
        };

        readStream: while (true) {
          const { done, value } = await reader.read();
          if (done) {
            consumeLine(buffer + decoder.decode());
            break;
          }
          if (!value?.byteLength) continue;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const terminal = consumeLine(line);
            if (terminal === 'error') break readStream;
            // The gateway can keep the body open after the protocol terminator.
            if (terminal === 'done') break readStream;
          }
        }
        /* An in-body failure aborts before any final tool flush so a partial
           tool preview never fires the real calls. */
        if (failure) return { failure };

        const hasCallableTools = Array.from(toolCallAcc.values()).some((entry) =>
          Boolean(entry.function?.name),
        );
        const shouldDispatchTools =
          isToolFinishReason(finishReason) ||
          finishReason == null ||
          finishReason === 'length' ||
          (finishReason === 'stop' && hasCallableTools);
        const finalizedToolCalls = Array.from(toolCallAcc.values()).map((entry) => ({
          ...entry,
          id: entry.id ?? (shouldDispatchTools ? claimToolCallId() : undefined),
        }));

        /* emit a final tool_call_delta so the
           client gets the last few bytes that were throttled out by
           _emitToolDelta's time/size guard. Without this, the UI may
           show a code body that's 1-3 characters short of the final
           argument string until the next onToolUse frame arrives. A
           filtered or aborted stream previews and dispatches nothing. */
        if (
          typeof onToolCallDelta === 'function' &&
          !signal?.aborted &&
          finishReason !== 'content_filter'
        ) {
          for (const entry of finalizedToolCalls) {
            try {
              onToolCallDelta({
                index: entry.__index,
                id: entry.id,
                name: entry.function.name,
                arguments: entry.function.arguments,
                final: true,
              });
            } catch {
              /* empty-catch: intentional — a consumer callback threw during the final tool-delta flush */
            }
          }
        }

        /* Dispatch accumulated tool calls when the model decided to call
           a tool. The chat route listens for these in its tool-execution
           loop (Phase 3). Beyond the canonical tool finish reasons we also
           dispatch when the upstream omitted finish_reason entirely (null —
           some gateways never send the marker) or reported 'length': in both
           cases the accumulated calls would otherwise vanish silently and the
           turn would end with no answer. 'length' arguments are truncated and
           still fail argument parsing downstream, where they get the
           structured correction package — strictly better than a dead end.
           'stop'/'content_filter' finishes are honoured literally: a model
           that closed in prose is not invited to run the calls it may have
           streamed speculatively. */
        if (finalizedToolCalls.length > 0 && typeof onToolUse === 'function' && !signal?.aborted) {
          if (shouldDispatchTools) {
            for (const tc of finalizedToolCalls) {
              /* Hand out the protocol shape only — the accumulator's slot index
                 and stream-mode state must not leak into the tool-call object
                 the pipeline echoes back to the provider. */
              try {
                onToolUse({ id: tc.id, type: 'function', function: { ...tc.function } });
              } catch {
                /* empty-catch: intentional — a tool-use listener threw; the remaining calls still dispatch */
              }
            }
          } else {
            console.warn(
              '[LLM] streamed tool calls dropped — upstream finish_reason was',
              JSON.stringify(finishReason),
            );
          }
        }

        if (!signal?.aborted && finishReason !== 'content_filter') flushPublicSummary();
        observePromptCacheUsage(providerUsage);
        return {
          reply:
            finishReason === 'content_filter'
              ? 'filtered'
              : hasText || (shouldDispatchTools && hasCallableTools)
                ? 'output'
                : 'empty',
          value: {
            finishReason,
            usage: providerUsage,
            ...(reasoningDetails.length ? { reasoningDetails } : {}),
          },
        };
      } finally {
        // Early error frames and DONE must not leave an unread provider body
        // holding a pool slot — release it before any retry. Cleanup errors
        // must not mask the stream result.
        try {
          await reader.cancel();
        } catch {
          /* empty-catch: intentional — the upstream body may already have failed; cleanup must not mask the result */
        }
        reader.releaseLock();
      }
    };

    const { value, speedApplied } = await requestProvider(opts, true, consume);
    if (opts.response_speed === 'fast' && speedApplied === 'standard') {
      opts.onPreferenceFallback?.({
        preference: 'response_speed',
        requested: 'fast',
        applied: 'standard',
      });
    }
    onDone(value);
  } catch (err) {
    if (signal?.aborted) {
      onDone({ finishReason: null });
    } else {
      const normalized =
        err instanceof Error
          ? err
          : new Error(typeof err === 'string' && err.length > 0 ? err : 'LLM request failed');
      onError(normalized);
    }
  }
}
