/* Parse SSE frames into chat deltas and typed tool events. The HTTP
 * transport owns retries and reader lifecycle; this module owns the wire
 * protocol and its semantic-output state. */
import { createInlineThinkScanner, type InlineThinkScanner } from './inlineThinkScanner.ts';
import { notifySpeedFallbackOnce } from './speedFallback.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import { type ChatApiError } from './api/shared.ts';
import { makeStreamError } from './api/streamError.ts';
import { type StreamCallOptions } from './stream.ts';

const CALLBACK_BY_EVENT: Record<string, string> = Object.freeze({
  tool_use: 'onToolUse',
  tool_result: 'onToolResult',
  tool_progress: 'onToolProgress',
  execution_start: 'onExecutionStart',
  tool_call_delta: 'onToolCallDelta',
  /* Completed observed work, sent before [DONE]. */
  turn_summary: 'onTurnSummary',
  turn_activity: 'onTurnActivity',
  turn_event: 'onTurnEvent',
});

/* The cast stands in for `vite/client` types, which this package does not
   pull in; non-Vite contexts (vitest) leave `env` undefined. */
const DEV =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) ===
  true;

/** What the transport hands the frame processor. */
export interface StreamProcessorContext {
  onDelta?: (text: string, full: string) => void;
  onThinking?: (text: string) => void;
  onActiveTurnBound?: (turnId: string) => void;
  opts?: StreamCallOptions | null;
}

/* Tools whose successful result is itself the visible answer: the transcript
   draws a card. Discovery/search tools are steps, so their success must not
   make an empty turn look answered. Mirrors the server's finalize guard. */
const VISIBLE_ARTIFACT_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
]);

interface ProcessorState {
  full: string;
  reasoning: string;
  receivedDone: boolean;
  hasToolOutput: boolean;
  /** Ids of tool calls whose result the transcript renders as an answer. */
  artifactCalls: Set<string>;
  hasVisibleArtifact: boolean;
  formattedHtml: { html: string; widgets?: unknown[] } | null;
  semanticActivity: boolean;
  streamError: ChatApiError | null;
  hasWarnedMissingThinking: boolean;
  thinkScanner: InlineThinkScanner;
}

function warnBadFrame(eventName: string, error: unknown): void {
  if (!DEV) return;
  try {
    console.warn(
      '[stream] failed to handle ' + eventName + ' frame:',
      (error && (error as Error).message) || error,
    );
  } catch (caught) {
    reportSwallow(caught, 'chat/streamFrameProcessor.warnBadFrame');
  }
}

/* Keep the same error shape for request failures and structured SSE errors.
 * The implementation lives in a leaf module so a server-side contract test can
 * import it without pulling the SPA store through speedFallback → i18n. */
export { makeStreamError };

interface ParsedFrame {
  eventName: string | null;
  dataParts: string[];
}

function parseFrame(frame: string): ParsedFrame {
  const lines = frame.split('\n');
  const dataParts: string[] = [];
  let eventName: string | null = null;
  for (const line of lines) {
    if (line.indexOf('data:') === 0) dataParts.push(line.slice(5).trim());
    else if (line.indexOf('event:') === 0) {
      const event = line.slice(6).trim();
      if (event) eventName = event;
    }
  }
  return { eventName, dataParts };
}

function isSuccessfulToolResult(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result.id === 'string' &&
    result.ok !== false &&
    !['failed', 'error', 'stopped', 'cancelled'].includes(String(result.status))
  );
}

function noteArtifactToolUse(state: ProcessorState, payload: unknown): void {
  const calls = Array.isArray(payload) ? payload : [payload];
  for (const call of calls) {
    if (!call || typeof call !== 'object') continue;
    const id = (call as { id?: unknown }).id;
    const name = (call as { name?: unknown }).name;
    if (typeof id !== 'string' || !id || typeof name !== 'string') continue;
    if (!VISIBLE_ARTIFACT_TOOLS.has(name)) continue;
    if (state.artifactCalls.size >= 64) state.artifactCalls.clear();
    state.artifactCalls.add(id);
  }
}

function noteArtifactToolResult(state: ProcessorState, payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const result = payload as { id?: unknown; ok?: unknown; status?: unknown };
  if (typeof result.id !== 'string' || !state.artifactCalls.has(result.id)) return;
  if (result.ok === false) return;
  if (['failed', 'error', 'stopped', 'cancelled'].includes(String(result.status))) return;
  state.hasVisibleArtifact = true;
}

function dispatchCallbackEvent(
  state: ProcessorState,
  context: StreamProcessorContext,
  eventName: string | null,
  dataParts: string[],
): boolean {
  if (!eventName || !Object.prototype.hasOwnProperty.call(CALLBACK_BY_EVENT, eventName))
    return false;
  if (eventName !== 'turn_activity' && eventName !== 'turn_event') state.semanticActivity = true;
  const callback =
    context.opts && (context.opts as Record<string, unknown>)[CALLBACK_BY_EVENT[eventName]!];
  if (dataParts.length) {
    try {
      const payload = JSON.parse(dataParts.join('\n'));
      if (eventName === 'tool_result' && isSuccessfulToolResult(payload)) {
        state.hasToolOutput = true;
        noteArtifactToolResult(state, payload);
      } else if (eventName === 'tool_use') {
        noteArtifactToolUse(state, payload);
      }
      if (typeof callback === 'function') {
        // Include any visible text held for a possible split <think> tag.
        if (eventName === 'tool_use') state.thinkScanner.flushVisibleTail();
        (callback as (payload: unknown) => void)(payload);
      }
    } catch (error) {
      warnBadFrame(eventName, error);
    }
  }
  return true;
}

function handleTurnBound(context: StreamProcessorContext, dataParts: string[]): void {
  if (!dataParts.length) return;
  try {
    const turn = JSON.parse(dataParts.join('\n'));
    if (!turn || typeof turn.turnId !== 'string') return;
    if (typeof context.onActiveTurnBound === 'function') context.onActiveTurnBound(turn.turnId);
    if (context.opts && typeof context.opts.onTurnBound === 'function') {
      (context.opts.onTurnBound as (turnId: string) => void)(turn.turnId);
    }
  } catch (error) {
    warnBadFrame('turn_bound', error);
  }
}

function handlePreferenceFallback(dataParts: string[]): void {
  if (!dataParts.length) return;
  try {
    const fallback = JSON.parse(dataParts.join('\n'));
    if (fallback && fallback.preference === 'response_speed') notifySpeedFallbackOnce();
  } catch (error) {
    warnBadFrame('preference_fallback', error);
  }
}

function handleStreamErrorEvent(state: ProcessorState, dataParts: string[]): void {
  try {
    const error = JSON.parse(dataParts.join('\n'));
    state.streamError = makeStreamError(
      error.error || error.message || JSON.stringify(error),
      error.status,
      error,
    );
  } catch (_) {
    state.streamError = makeStreamError(dataParts.join(' ').slice(0, 200));
  }
}

function handleControlEvent(
  state: ProcessorState,
  context: StreamProcessorContext,
  eventName: string | null,
  dataParts: string[],
): boolean {
  if (eventName === 'turn_bound') {
    handleTurnBound(context, dataParts);
    return true;
  }
  if (eventName === 'preference_fallback') {
    handlePreferenceFallback(dataParts);
    return true;
  }
  if (eventName === 'error' && dataParts.length) {
    handleStreamErrorEvent(state, dataParts);
    return true;
  }
  return false;
}

function emitReasoning(
  state: ProcessorState,
  context: StreamProcessorContext,
  reasoning: unknown,
): void {
  if (typeof reasoning !== 'string' || !reasoning.length) return;
  state.semanticActivity = true;
  state.reasoning += reasoning;
  if (typeof context.onThinking !== 'function') return;
  try {
    context.onThinking(reasoning);
  } catch (error) {
    reportSwallow(error, 'chat/streamFrameProcessor.reasoning');
  }
}

function warnMissingThinkingCallback(state: ProcessorState, context: StreamProcessorContext): void {
  if (
    state.hasWarnedMissingThinking ||
    typeof context.onThinking === 'function' ||
    (!state.thinkScanner.isOpen && !state.thinkScanner.hasPendingThought)
  )
    return;
  state.hasWarnedMissingThinking = true;
  try {
    console.warn(
      '[API stream] inline <think> detected but caller did not provide onThinking; thinking pill will not light up. Pass an onThinking callback in callAPIStream(...,onThinking,opts).',
    );
  } catch (error) {
    reportSwallow(error, 'chat/streamFrameProcessor.missingThinkingCallback');
  }
}

function emitVisibleDelta(
  state: ProcessorState,
  context: StreamProcessorContext,
  delta: unknown,
): void {
  if (typeof delta !== 'string' || !delta.length) return;
  state.semanticActivity = true;
  state.thinkScanner.push(delta);
  warnMissingThinkingCallback(state, context);
}

function recordTruncatedStreamError(state: ProcessorState, payload: string): void {
  const hasErrorField = payload.indexOf('"error"') >= 0 || payload.indexOf("'error'") >= 0;
  if (hasErrorField && /error|fail|unavailable/i.test(payload)) {
    state.streamError = makeStreamError(payload.slice(0, 200));
  }
}

function applyMessageError(
  state: ProcessorState,
  message: Record<string, unknown> | null,
): boolean {
  const messageError = message && message.error;
  if (!messageError) return false;
  const detail =
    typeof messageError === 'string'
      ? messageError
      : (messageError as { message?: string })?.message || 'upstream error';
  state.streamError = makeStreamError(detail, message?.status, message);
  return true;
}

function firstChoiceDelta(message: Record<string, unknown> | null): Record<string, unknown> | null {
  const choices = message?.choices;
  if (!Array.isArray(choices)) return null;
  const choice = choices[0] as { delta?: unknown } | undefined;
  if (!choice || !choice.delta || typeof choice.delta !== 'object') return null;
  return choice.delta as Record<string, unknown>;
}

function reasoningText(delta: Record<string, unknown> | null): string {
  const value = delta?.reasoning_content ?? delta?.reasoning ?? delta?.thinking;
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { text?: unknown }).text === 'string'
  ) {
    return (value as { text: string }).text;
  }
  return '';
}

function processDataPayload(
  state: ProcessorState,
  context: StreamProcessorContext,
  payload: string,
): void {
  if (payload === '[DONE]') {
    state.receivedDone = true;
    return;
  }
  if (!payload || payload === '__FORMATTED__') return;

  let message: (Record<string, unknown> & { widgets?: unknown[] }) | null;
  try {
    message = JSON.parse(payload);
  } catch {
    recordTruncatedStreamError(state, payload);
    return;
  }

  // Only a top-level string property identifies the server-rendered result.
  if (state.formattedHtml === null && typeof message?.html === 'string') {
    state.formattedHtml = { ...message, html: message.html };
    state.semanticActivity = true;
    return;
  }
  if (applyMessageError(state, message)) return;
  const delta = firstChoiceDelta(message);
  emitReasoning(state, context, reasoningText(delta));
  emitVisibleDelta(state, context, delta && delta.content);
}

function processFrame(state: ProcessorState, context: StreamProcessorContext, frame: string): void {
  if (state.receivedDone) return;
  const { eventName, dataParts } = parseFrame(frame);
  if (dispatchCallbackEvent(state, context, eventName, dataParts)) return;
  if (handleControlEvent(state, context, eventName, dataParts)) return;
  if (!dataParts.length) return;
  processDataPayload(state, context, dataParts.join('\n'));
}

function finishFrame(state: ProcessorState): void {
  if (state.thinkScanner.finish()) state.semanticActivity = true;
}

export function createStreamFrameProcessor(context: StreamProcessorContext) {
  const state: ProcessorState = {
    full: '',
    reasoning: '',
    receivedDone: false,
    hasToolOutput: false,
    artifactCalls: new Set<string>(),
    hasVisibleArtifact: false,
    formattedHtml: null,
    semanticActivity: false,
    streamError: null,
    hasWarnedMissingThinking: false,
    thinkScanner: null as unknown as InlineThinkScanner,
  };
  state.thinkScanner = createInlineThinkScanner({
    onVisibleText(text: string) {
      state.full += text;
      try {
        if (context.onDelta) context.onDelta(text, state.full);
      } catch (error) {
        console.warn('[API stream] onDelta threw:', error && (error as Error).message);
      }
    },
    onThinking: context.onThinking ? (text) => emitReasoning(state, context, text) : undefined,
  });

  return {
    processFrame(frame: string) {
      processFrame(state, context, frame);
    },
    finish() {
      finishFrame(state);
    },
    get full() {
      return state.full;
    },
    get reasoning() {
      return state.reasoning;
    },
    get receivedDone() {
      return state.receivedDone;
    },
    get hasToolOutput() {
      return state.hasToolOutput;
    },
    get hasVisibleArtifact() {
      return state.hasVisibleArtifact;
    },
    get formattedHtml() {
      return state.formattedHtml;
    },
    get semanticActivity() {
      return state.semanticActivity;
    },
    get streamError() {
      return state.streamError;
    },
  };
}
