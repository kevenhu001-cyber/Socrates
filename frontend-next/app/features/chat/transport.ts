/* Dependency-neutral transport for the Socrates chat protocol.
 *
 * This module is the boundary between the new React SPA and the existing
 * `/api/v2/chat/stream` SSE endpoint plus its durable-turn replay endpoint.
 * It deliberately has no React, router, DOM-storage, i18n or app-store
 * dependency, so it can be unit-tested with a fake `fetch` and reused by an
 * assistant-ui adapter without pulling the legacy Vite entry graph along.
 *
 * What it preserves from `frontend/src/chat`:
 *   - the exact POST body accepted by `routes/chat/prepare/wire.ts`
 *     (`messages`, `temperature`, `max_tokens`, `mode`, `response_speed`,
 *     `providerId`, `sessionId`, `ragSessionId`, `assistantId`,
 *     `reasoning_effort`, `extra_body`, `learningMode`, `learningFocus`,
 *     `clientTimeZone`, plus `turnId` / `clientTurn`);
 *   - the named SSE events (`tool_use`, `tool_result`, `tool_progress`,
 *     `tool_call_delta`, `execution_start`, `turn_activity`, `turn_event`,
 *     `turn_summary`, `turn_bound`, `preference_fallback`, `error`) and the
 *     OpenAI-compatible `choices[0].delta` text/reasoning frames;
 *   - inline ` thinking` routing, formatted-HTML/widget answers, visible
 *     artifact detection, one retry for transient pre-output failures, and
 *     the "do not replay after visible output" rule;
 *   - durable-turn recovery through `GET /api/v2/chat-turns/:id` and
 *     `GET /api/v2/chat-turns/:id/events?after=` when the live socket drops
 *     after `turn_bound`;
 *   - explicit Stop through `POST /api/v2/chat-turns/:id/interrupt`.
 *
 * Frame boundaries are shared with the existing web and Android clients.
 */

import { consumeSseBuffer } from '@socrates/core/sse';

/** Minimal fetch signature; callers can inject an authenticated wrapper. */
export type ChatFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type ChatStreamStatus = 'completed' | 'cancelled' | 'failed';

/** One wire-format message. Extra provider fields stay preserved. */
export interface ChatRequestMessage {
  role: string;
  content: unknown;
  [key: string]: unknown;
}

/** Server-created durable turn metadata. */
export interface ChatClientTurn {
  id?: string;
  input?: unknown;
  assistantClientId?: string;
  [key: string]: unknown;
}

/**
 * The POST body sent to `/chat/stream`.
 *
 * `turnId` / `clientTurn` are normally managed by this transport, but keeping
 * them on the request type lets a caller rebind an existing turn explicitly.
 * The index signature preserves forward-compatible server fields instead of
 * silently dropping them.
 */
export interface ChatStreamRequest {
  messages: ChatRequestMessage[];
  temperature?: number;
  max_tokens?: number;
  mode?: 'chat' | 'tutor';
  response_speed?: 'standard' | 'fast';
  providerId?: string;
  sessionId?: string;
  projectId?: string;
  ragSessionId?: string;
  assistantId?: string;
  reasoning_effort?: 'none' | 'low' | 'medium' | 'high';
  extra_body?: Record<string, unknown>;
  learningMode?: string;
  learningFocus?: string;
  clientTimeZone?: string;
  turnId?: string;
  clientTurn?: ChatClientTurn;
  [key: string]: unknown;
}

/** Public projection of the server's structured SSE error frame. */
export interface ChatStreamErrorDetails {
  message: string;
  status?: number;
  code?: string;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
}

export interface ChatTransportErrorInit {
  status?: number;
  code?: string | null;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
  body?: unknown;
  reason?: unknown;
}

/**
 * Error shape shared by HTTP failures, read failures and `event: error`
 * frames. It mirrors the server's machine-readable contract so callers can
 * distinguish quota/auth failures from transient transport failures.
 */
export class ChatTransportError extends Error {
  readonly isChatTransportError = true;
  status?: number;
  code: string | null = null;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
  body?: unknown;
  reason?: unknown;

  constructor(message: string, init: ChatTransportErrorInit = {}) {
    super(message || 'stream request failed');
    this.name = 'ChatTransportError';
    if (init.status != null) this.status = init.status;
    if (init.code !== undefined) this.code = init.code;
    if (init.retryable !== undefined) this.retryable = init.retryable;
    if (init.upstreamStatus != null) this.upstreamStatus = init.upstreamStatus;
    if (init.retryAfterMs != null) this.retryAfterMs = init.retryAfterMs;
    if (init.body !== undefined) this.body = init.body;
    if (init.reason !== undefined) this.reason = init.reason;
  }

  toDetails(): ChatStreamErrorDetails {
    const details: ChatStreamErrorDetails = { message: this.message };
    if (typeof this.status === 'number' && this.status >= 100 && this.status <= 599) {
      details.status = this.status;
    }
    if (this.code) details.code = this.code;
    if (typeof this.retryable === 'boolean') details.retryable = this.retryable;
    if (typeof this.upstreamStatus === 'number') details.upstreamStatus = this.upstreamStatus;
    if (typeof this.retryAfterMs === 'number') details.retryAfterMs = this.retryAfterMs;
    return details;
  }
}

export interface ChatRetryNotice {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  reason: string;
  error: ChatStreamErrorDetails;
}

/**
 * Callbacks an adapter/UI may consume. `onDelta` receives both the chunk and
 * the complete visible text so a streaming message can be replaced without
 * maintaining a second buffer. `onReasoning` follows the same convention.
 */
export interface ChatStreamHandlers {
  onDelta?: (delta: string, fullText: string) => void;
  onReasoning?: (delta: string, fullReasoning: string) => void;
  /** Server `tool_use`: an array of `{ id, name, input }` calls. */
  onToolUse?: (payload: unknown) => void;
  /** Server `tool_result`: one result object `{ id, name, ok, status, ... }`. */
  onToolResult?: (payload: unknown) => void;
  onToolProgress?: (payload: unknown) => void;
  onToolCallDelta?: (payload: unknown) => void;
  onExecutionStart?: (payload: unknown) => void;
  onToolApproval?: (payload: unknown) => void;
  onTurnActivity?: (payload: unknown) => void;
  onTurnEvent?: (payload: unknown) => void;
  onTurnSummary?: (payload: { summary: string }) => void;
  onTurnBound?: (turnId: string) => void;
  onPreferenceFallback?: (payload: unknown) => void;
  onRetry?: (notice: ChatRetryNotice) => void;
  onError?: (message: string, details: ChatStreamErrorDetails) => void;
}

export interface ChatConnectionOptions {
  /** Defaults to `/api/v2`; pass `''` for same-origin `/api` paths. */
  baseUrl?: string;
  fetch?: ChatFetch;
  headers?:
    Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  credentials?: RequestCredentials;
  signal?: AbortSignal | null;
  sleep?: (delayMs: number, signal?: AbortSignal | null) => Promise<void>;
}

export interface ChatStreamOptions extends ChatConnectionOptions, ChatStreamHandlers {
  /** Rebind this durable turn instead of creating one from `clientTurn`. */
  turnId?: string;
  clientTurn?: ChatClientTurn;
  /** Stable idempotency key for the first POST. A new id is minted on retry. */
  clientTurnId?: string;
  /** Whole-turn retry budget after a transient failure. Default 1. */
  maxRetries?: number;
  retryDelayMs?: number;
  /** Reattach to the bound durable turn when the live socket drops. Default true. */
  resumeOnConnectionLoss?: boolean;
  maxResumePolls?: number;
  resumePollMs?: number;
}

export interface ChatResumeOptions extends ChatConnectionOptions, ChatStreamHandlers {
  /**
   * Resume after this durable event sequence (exclusive). Default 0.
   * When non-zero, also pass `currentText` / `currentReasoning` so the result
   * keeps the prefix that was already rendered before the cursor.
   */
  after?: number;
  /** Visible text already rendered; replay avoids duplicating this prefix. */
  currentText?: string;
  /** Reasoning already rendered; replay avoids duplicating this prefix. */
  currentReasoning?: string;
  maxPolls?: number;
  pollDelayMs?: number;
}

export interface ChatStreamResult {
  status: ChatStreamStatus;
  text: string;
  reasoning: string;
  html: string | null;
  widgets: unknown[];
  semanticActivity: boolean;
  hasToolOutput: boolean;
  turnId: string | null;
  lastSequence: number;
  summary: string | null;
  usage: unknown;
  toolCalls: unknown[];
  error: ChatTransportError | null;
}

export interface ChatStreamController {
  readonly result: Promise<ChatStreamResult>;
  readonly turnId: string | null;
  /** Abort the local stream only. */
  abort(reason?: unknown): void;
  /** Abort locally and best-effort interrupt the bound server turn. */
  stop(): void;
}

interface ConnectionConfig {
  baseUrl: string;
  fetchImpl: ChatFetch | null;
  headers: ChatConnectionOptions['headers'];
  credentials: RequestCredentials;
  sleep: (delayMs: number, signal?: AbortSignal | null) => Promise<void>;
  signal: AbortSignal | null;
}

interface TransportConfig extends ConnectionConfig {
  maxRetries: number;
  retryDelayMs: number;
  resumeOnConnectionLoss: boolean;
  maxResumePolls: number;
  resumePollMs: number;
}

interface RecoveryConfig extends ConnectionConfig {
  handlers: ChatStreamHandlers;
  maxPolls: number;
  pollDelayMs: number;
}

interface StreamContext {
  request: ChatStreamRequest;
  options: ChatStreamOptions;
  config: TransportConfig;
  signal: AbortSignal;
  requestedTurnId: string | null;
  clientTurn: ChatClientTurn;
  turn: { current: string | null };
}

interface StreamReadStats {
  gotAnyData: boolean;
  bytesReceived: number;
}

type AttemptOutcome =
  | { kind: 'success'; result: ChatStreamResult; state: StreamState }
  | { kind: 'cancelled'; result: ChatStreamResult; state: StreamState }
  | { kind: 'retry'; error: ChatTransportError; state: StreamState }
  | { kind: 'failure'; error: ChatTransportError; state: StreamState };

interface InlineThinkScanner {
  push(delta: unknown): void;
  flushVisibleTail(): void;
  finish(): boolean;
  readonly isOpen: boolean;
  readonly hasPendingThought: boolean;
}

interface StreamState {
  full: string;
  reasoning: string;
  html: string | null;
  widgets: unknown[];
  receivedDone: boolean;
  finalEvent: string | null;
  semanticActivity: boolean;
  hasToolOutput: boolean;
  hasVisibleArtifact: boolean;
  artifactCalls: Set<string>;
  streamError: ChatTransportError | null;
  summary: string | null;
  usage: unknown;
  toolCalls: unknown[];
  turnId: string | null;
  lastSequence: number;
  replayContentLength: number;
  replayReasoningLength: number;
  /** False when resuming mid-log: incoming deltas are all new. */
  replayFromStart: boolean;
  seenToolUseIds: Set<string>;
  seenToolResultIds: Set<string>;
  handlers: ChatStreamHandlers;
  thinkScanner: InlineThinkScanner;
  processFrame(frame: string, mode: 'live' | 'resume'): void;
  finish(): void;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Public entry points
 * ────────────────────────────────────────────────────────────────────────── */

export function streamChat(
  request: ChatStreamRequest,
  options: ChatStreamOptions = {},
): Promise<ChatStreamResult> {
  return runStream(request, options);
}

/**
 * Start a stream and return the handles a React adapter needs: the promise,
 * the bound turn id (once `turn_bound` arrives) and Stop.
 */
export function createChatStream(
  request: ChatStreamRequest,
  options: ChatStreamOptions = {},
): ChatStreamController {
  const controller = new AbortController();
  const external = options.signal ?? null;
  let turnId = options.turnId ?? (typeof request.turnId === 'string' ? request.turnId : null);

  const abort = (reason: unknown = 'user-stop'): void => {
    try {
      controller.abort(reason);
    } catch {
      /* empty-catch: intentional — an already-aborted controller is a no-op */
    }
  };

  const onExternalAbort = (): void => abort(external?.reason || 'user-stop');
  if (external) {
    if (external.aborted) onExternalAbort();
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }

  const result = runStream(request, {
    ...options,
    signal: controller.signal,
    onTurnBound: (boundTurnId) => {
      turnId = boundTurnId;
      safeCall(options.onTurnBound, boundTurnId);
    },
  }).finally(() => {
    if (external) external.removeEventListener('abort', onExternalAbort);
  });

  const stop = (): void => {
    const boundTurnId = turnId;
    abort('user-stop');
    if (boundTurnId) {
      void interruptChatTurn(boundTurnId, options).catch(() => {
        /* empty-catch: intentional — Stop never waits on the server */
      });
    }
  };

  return {
    result,
    get turnId() {
      return turnId;
    },
    abort,
    stop,
  };
}

/**
 * Reattach to a durable turn after a reload or a lost socket. The result
 * starts from the given `after` sequence and replays the durable event log.
 */
export async function resumeChatTurn(
  turnId: string,
  options: ChatResumeOptions = {},
): Promise<ChatStreamResult> {
  const config = resolveRecoveryConfig(options);
  const state = createStreamState(options, turnId);
  if (typeof options.currentText === 'string') state.full = options.currentText;
  if (typeof options.currentReasoning === 'string') state.reasoning = options.currentReasoning;

  const after = Math.max(0, options.after ?? 0);
  state.lastSequence = after;
  if (after > 0) state.replayFromStart = false;
  safeCall(options.onTurnBound, turnId);

  const result = await recoverTurn(turnId, config, state);
  if (result.status === 'failed' && result.error) emitError(options, result.error);
  return result;
}

/** Stop a bound server turn. Best-effort callers should catch, as Stop does. */
export async function interruptChatTurn(
  turnId: string,
  options: ChatConnectionOptions = {},
): Promise<void> {
  if (!turnId) return;
  const config = resolveConnection(options);
  const response = await request(
    config,
    apiPath(config.baseUrl, `/chat-turns/${encodeURIComponent(turnId)}/interrupt`),
    {
      method: 'POST',
      body: '{}',
      json: true,
      cache: 'no-store',
    },
  );
  if (!response.ok) throw await errorFromResponse(response);
  try {
    await response.text();
  } catch {
    /* empty-catch: intentional — the interrupt already succeeded */
  }
}

/** Alias used by UI adapters that name the operation after the button. */
export const stopChatTurn = interruptChatTurn;

export function newClientTurnId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    /* empty-catch: intentional — fall through to the timestamp id */
  }
  return `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const chatTransport = {
  streamChat,
  createChatStream,
  resumeChatTurn,
  interruptChatTurn,
  stopChatTurn,
  newClientTurnId,
};

export default chatTransport;

/* ──────────────────────────────────────────────────────────────────────────
 * Stream execution
 * ────────────────────────────────────────────────────────────────────────── */

async function runStream(
  request: ChatStreamRequest,
  options: ChatStreamOptions,
): Promise<ChatStreamResult> {
  const config = resolveTransportConfig(options);
  const linked = linkSignal(options.signal ?? null);
  const requestedTurnId =
    options.turnId ?? (typeof request.turnId === 'string' ? request.turnId : null);
  const clientTurn: ChatClientTurn = {
    ...(request.clientTurn ?? {}),
    ...(options.clientTurn ?? {}),
  };
  const requestedClientTurnId =
    options.clientTurnId ?? options.clientTurn?.id ?? request.clientTurn?.id;
  if (!clientTurn.id) clientTurn.id = requestedClientTurnId || newClientTurnId();

  const context: StreamContext = {
    request,
    options,
    config,
    signal: linked.controller.signal,
    requestedTurnId,
    clientTurn,
    turn: { current: requestedTurnId },
  };

  try {
    const result = await executeAttempts(context);
    if (result.status === 'failed' && result.error) emitError(options, result.error);
    return result;
  } finally {
    linked.detach();
  }
}

async function executeAttempts(context: StreamContext): Promise<ChatStreamResult> {
  const maxAttempts = context.config.maxRetries + 1;
  let last: AttemptOutcome | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (context.signal.aborted) {
      return cancelledResult(createStreamState(context.options), context.turn.current);
    }

    const outcome = await runAttempt(context);
    if (outcome.kind === 'success' || outcome.kind === 'cancelled') return outcome.result;

    last = outcome;
    if (outcome.kind === 'failure') {
      return failureResult(outcome.state, context.turn.current, outcome.error);
    }

    if (
      attempt >= maxAttempts ||
      !isRetryable(outcome.error, outcome.state.semanticActivity, context.signal)
    ) {
      return failureResult(outcome.state, context.turn.current, outcome.error);
    }

    /* The server's retry-after wins over the local backoff (capped so a
       hostile header cannot park the turn indefinitely); otherwise the
       delay doubles per attempt, also capped. */
    const serverDelay = outcome.error.retryAfterMs;
    const backoff = Math.min(context.config.retryDelayMs * 2 ** (attempt - 1), 30_000);
    const delayMs = serverDelay != null && Number.isFinite(serverDelay) && serverDelay >= 0
      ? Math.min(serverDelay, 60_000)
      : backoff;
    safeCall(context.options.onRetry, {
      attempt,
      maxAttempts,
      delayMs,
      reason: retryReason(outcome.error),
      error: outcome.error.toDetails(),
    });
    prepareNextAttempt(context, outcome.error);

    try {
      await context.config.sleep(delayMs, context.signal);
    } catch (error) {
      if (isCancellation(error, context.signal)) {
        return cancelledResult(outcome.state, context.turn.current);
      }
      throw error;
    }
  }

  const error =
    last?.kind === 'retry'
      ? last.error
      : new ChatTransportError('Stream failed after all retries', { code: 'STREAM_FAILED' });
  return failureResult(
    last?.state ?? createStreamState(context.options),
    context.turn.current,
    error,
  );
}

async function runAttempt(context: StreamContext): Promise<AttemptOutcome> {
  const state = createStreamState(createAttemptHandlers(context));
  const attemptController = new AbortController();
  const unlink = linkSignal(context.signal, attemptController);
  let outcome: AttemptOutcome | null = null;

  try {
    const response = await request(
      context.config,
      apiPath(context.config.baseUrl, '/chat/stream'),
      {
        method: 'POST',
        body: JSON.stringify(buildRequestBody(context)),
        json: true,
        signal: attemptController.signal,
        cache: 'no-store',
      },
    );
    if (!response.ok) throw await errorFromResponse(response);
    outcome = await readStreamResponse(response, state, context);
    return outcome;
  } catch (error) {
    outcome = await handleRequestError(normalizeError(error, context.signal), state, context);
    return outcome;
  } finally {
    if (outcome?.kind === 'retry') {
      try {
        attemptController.abort('retry');
      } catch {
        /* empty-catch: intentional — retry cleanup must not mask the retry */
      }
    }
    unlink.detach();
  }
}

function createAttemptHandlers(context: StreamContext): ChatStreamHandlers {
  return {
    ...context.options,
    onTurnBound: (turnId) => {
      context.turn.current = turnId;
      safeCall(context.options.onTurnBound, turnId);
    },
  };
}

function buildRequestBody(context: StreamContext): Record<string, unknown> {
  const body: Record<string, unknown> = { ...context.request };

  /* Match the shape the legacy composer always sent; the server accepts
     omitted values, but keeping the defaults explicit avoids a silent
     temperature change (the server fallback is 0.3, the composer used 0.7). */
  if (body.temperature === undefined) body.temperature = 0.7;
  if (body.mode === undefined) body.mode = 'chat';
  if (body.response_speed === undefined) body.response_speed = 'standard';

  if (context.requestedTurnId) {
    body.turnId = context.requestedTurnId;
    delete body.clientTurn;
    return body;
  }

  if (context.turn.current) {
    body.turnId = context.turn.current;
    delete body.clientTurn;
    return body;
  }

  delete body.turnId;
  body.clientTurn = { ...context.clientTurn };
  return body;
}

async function readStreamResponse(
  response: Response,
  state: StreamState,
  context: StreamContext,
): Promise<AttemptOutcome> {
  const body = response.body;
  if (!body || typeof body.getReader !== 'function') {
    return retryableOutcome(
      new ChatTransportError('no stream body', { code: 'NO_STREAM_BODY' }),
      state,
      context,
    );
  }

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  const stats: StreamReadStats = { gotAnyData: false, bytesReceived: 0 };
  let buffer = '';
  let readError: unknown = null;

  try {
    while (!state.receivedDone) {
      const step = await reader.read();
      if (step.done) break;
      stats.bytesReceived += step.value.byteLength;
      stats.gotAnyData = stats.gotAnyData || step.value.byteLength > 0;
      buffer += decoder.decode(step.value, { stream: true });
      buffer = consumeSseBuffer(buffer, (frame) => state.processFrame(frame, 'live'));
    }
    buffer += decoder.decode();
    /* A server may close without its final SSE delimiter. */
    if (buffer && buffer.includes('data:')) state.processFrame(buffer, 'live');
  } catch (error) {
    readError = error;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* empty-catch: intentional — a released reader is already unusable */
    }
  }

  cancelResponseBody(body);

  if (readError) return handleReadError(normalizeError(readError, context.signal), state, context);

  state.finish();

  const turnId = state.turnId || context.turn.current;
  if (state.streamError) {
    if (isClaimConflict(state.streamError)) {
      return claimConflictOutcome(context, state, state.streamError);
    }
    return finishLiveResponse(state, context, stats);
  }

  if (!state.receivedDone && turnId && context.config.resumeOnConnectionLoss) {
    const recovered = await tryResume(context, state);
    if (recovered) return outcomeFromResult(recovered, state);
    if (context.signal.aborted) return cancelledOutcome(state, context);
    return failureOutcome(
      state,
      new ChatTransportError('The stream ended before the turn completed.', {
        code: 'STREAM_INTERRUPTED',
      }),
    );
  }

  return finishLiveResponse(state, context, stats);
}

async function handleRequestError(
  error: ChatTransportError,
  state: StreamState,
  context: StreamContext,
): Promise<AttemptOutcome> {
  if (isCancellation(error, context.signal)) return cancelledOutcome(state, context);
  if (isClaimConflict(error)) return claimConflictOutcome(context, state, error);
  return retryableOutcome(error, state, context);
}

async function handleReadError(
  error: ChatTransportError,
  state: StreamState,
  context: StreamContext,
): Promise<AttemptOutcome> {
  if (isCancellation(error, context.signal)) return cancelledOutcome(state, context);
  if (isClaimConflict(error)) return claimConflictOutcome(context, state, error);

  const turnId = state.turnId || context.turn.current;
  if (turnId && context.config.resumeOnConnectionLoss) {
    const recovered = await tryResume(context, state);
    if (recovered) return outcomeFromResult(recovered, state);
  }

  if (!state.semanticActivity) return retryableOutcome(error, state, context);
  return failureOutcome(state, error);
}

function finishLiveResponse(
  state: StreamState,
  context: StreamContext,
  stats: StreamReadStats,
): AttemptOutcome {
  if (state.streamError) {
    return retryableOutcome(state.streamError, state, context);
  }

  if (!hasAnswer(state)) {
    if (state.semanticActivity) {
      return failureOutcome(
        state,
        new ChatTransportError('The model did not return a visible answer.', {
          code: 'NO_ANSWER',
        }),
      );
    }
    const message = stats.gotAnyData
      ? 'empty stream (server returned no content)'
      : `empty stream (${stats.bytesReceived} bytes received)`;
    return retryableOutcome(
      new ChatTransportError(message, { code: 'EMPTY_STREAM' }),
      state,
      context,
    );
  }

  return successOutcome(state, context);
}

async function claimConflictOutcome(
  context: StreamContext,
  state: StreamState,
  error: ChatTransportError,
): Promise<AttemptOutcome> {
  const errorTurnId = turnIdFromError(error);
  if (!state.turnId && errorTurnId) state.turnId = errorTurnId;
  if (!context.turn.current && errorTurnId) context.turn.current = errorTurnId;

  const recovered = await tryResume(context, state);
  if (recovered && recovered.status !== 'failed') return outcomeFromResult(recovered, state);
  return failureOutcome(state, turnConflictError(error));
}

function turnIdFromError(error: ChatTransportError): string | null {
  const direct = (error as ChatTransportError & { turnId?: unknown }).turnId;
  if (typeof direct === 'string' && direct) return direct;
  const record = isRecord(error.body) ? error.body : {};
  if (typeof record.turnId === 'string' && record.turnId) return record.turnId;
  return null;
}

function turnConflictError(source: ChatTransportError): ChatTransportError {
  return new ChatTransportError('Turn execution conflict. Please retry to create a new turn.', {
    status: 409,
    code: 'TURN_CONFLICT',
    body: source.body,
  });
}

function retryableOutcome(
  error: ChatTransportError,
  state: StreamState,
  context: StreamContext,
): AttemptOutcome {
  if (isRetryable(error, state.semanticActivity, context.signal)) {
    return { kind: 'retry', error, state };
  }
  return { kind: 'failure', error, state };
}

function successOutcome(state: StreamState, context: StreamContext): AttemptOutcome {
  const result = resultFromState(state, 'completed', null, state.turnId ?? context.turn.current);
  return { kind: 'success', result, state };
}

function cancelledOutcome(state: StreamState, context: StreamContext): AttemptOutcome {
  const result = cancelledResult(state, state.turnId ?? context.turn.current);
  return { kind: 'cancelled', result, state };
}

function failureOutcome(
  state: StreamState,
  error: ChatTransportError,
): AttemptOutcome {
  return { kind: 'failure', error, state };
}

function outcomeFromResult(result: ChatStreamResult, state: StreamState): AttemptOutcome {
  if (result.status === 'completed') return { kind: 'success', result, state };
  if (result.status === 'cancelled') return { kind: 'cancelled', result, state };
  return {
    kind: 'failure',
    error: result.error ?? new ChatTransportError('Turn failed', { code: 'TURN_FAILED' }),
    state,
  };
}

function prepareNextAttempt(context: StreamContext, error: ChatTransportError): void {
  if (context.requestedTurnId) return;

  /* A transport break (no HTTP status) says nothing about the server turn:
     it is still running and will persist its answer. Rebind it instead of
     opening a second paid generation. Any real HTTP status is a decision, so
     retire the old turn before minting a new client turn id. */
  if (context.turn.current && isTransportBreak(error)) return;

  const abandoned = context.turn.current;
  context.turn.current = null;
  context.clientTurn.id = newClientTurnId();
  if (abandoned) {
    void interruptChatTurn(abandoned, context.options).catch(() => {
      /* empty-catch: intentional — abandoning a replaced turn is best effort */
    });
  }
}

function isTransportBreak(error: ChatTransportError): boolean {
  return error.status == null || error.status === 0;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Durable-turn recovery
 * ────────────────────────────────────────────────────────────────────────── */

interface ChatTurnSnapshot {
  id?: string;
  status?: string;
  fullText?: string | null;
  fullReasoning?: string | null;
  error?: string | null;
  toolCalls?: unknown[];
  usage?: unknown;
  [key: string]: unknown;
}

interface ChatTurnEventFrame {
  turnId?: string;
  sequence?: number;
  event?: string;
  data?: unknown;
}

interface TurnSnapshotPayload {
  turn: ChatTurnSnapshot;
  events: ChatTurnEventFrame[];
}

async function tryResume(
  context: StreamContext,
  state: StreamState,
): Promise<ChatStreamResult | null> {
  const turnId = state.turnId || context.turn.current;
  if (!turnId || !context.config.resumeOnConnectionLoss) return null;

  const config: RecoveryConfig = {
    baseUrl: context.config.baseUrl,
    fetchImpl: context.config.fetchImpl,
    headers: context.config.headers,
    credentials: context.config.credentials,
    signal: context.signal,
    sleep: context.config.sleep,
    handlers: context.options,
    maxPolls: context.config.maxResumePolls,
    pollDelayMs: context.config.resumePollMs,
  };
  return recoverTurn(turnId, config, state);
}

async function recoverTurn(
  turnId: string,
  config: RecoveryConfig,
  state: StreamState,
): Promise<ChatStreamResult> {
  state.turnId = turnId;
  let lastError: ChatTransportError | null = null;

  for (let poll = 0; poll < config.maxPolls; poll += 1) {
    if (config.signal?.aborted) return cancelledResult(state, turnId);

    try {
      const snapshot = await getTurnSnapshot(turnId, config);
      if (applyTurnSnapshot(snapshot, state)) return terminalResult(state, turnId);
    } catch (error) {
      const failure = normalizeError(error, config.signal);
      if (isCancellation(failure, config.signal)) return cancelledResult(state, turnId);
      lastError = failure;
      if (!isRetryable(failure, false, config.signal)) {
        return failureResult(state, turnId, failure);
      }
    }

    try {
      const terminal = await subscribeRecovery(turnId, config, state);
      if (terminal) return terminalResult(state, turnId);
    } catch (error) {
      const failure = normalizeError(error, config.signal);
      if (isCancellation(failure, config.signal)) return cancelledResult(state, turnId);
      lastError = failure;
      if (!isRetryable(failure, false, config.signal)) {
        return failureResult(state, turnId, failure);
      }
    }

    if (config.signal?.aborted) return cancelledResult(state, turnId);

    try {
      await config.sleep(config.pollDelayMs, config.signal);
    } catch (error) {
      if (isCancellation(error, config.signal)) return cancelledResult(state, turnId);
      throw error;
    }
  }

  return failureResult(
    state,
    turnId,
    state.streamError ??
      lastError ??
      new ChatTransportError('Turn recovery timed out before the server finished.', {
        code: 'RESUME_TIMEOUT',
      }),
  );
}

async function getTurnSnapshot(
  turnId: string,
  config: RecoveryConfig,
): Promise<TurnSnapshotPayload> {
  const response = await request(
    config,
    apiPath(config.baseUrl, `/chat-turns/${encodeURIComponent(turnId)}`),
    { method: 'GET', cache: 'no-store' },
  );
  if (!response.ok) throw await errorFromResponse(response);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ChatTransportError('Invalid chat turn response', {
      code: 'INVALID_TURN_RESPONSE',
    });
  }
  if (!isRecord(payload) || !isRecord(payload.turn)) {
    throw new ChatTransportError('Invalid chat turn response', {
      code: 'INVALID_TURN_RESPONSE',
    });
  }
  const events = Array.isArray(payload.events)
    ? (payload.events.filter(isRecord) as ChatTurnEventFrame[])
    : [];
  return { turn: payload.turn as ChatTurnSnapshot, events };
}

async function subscribeRecovery(
  turnId: string,
  config: RecoveryConfig,
  state: StreamState,
): Promise<boolean> {
  const after = Math.max(0, state.lastSequence);
  const response = await request(
    config,
    apiPath(
      config.baseUrl,
      `/chat-turns/${encodeURIComponent(turnId)}/events?after=${encodeURIComponent(String(after))}`,
    ),
    { method: 'GET', cache: 'no-store' },
  );
  if (!response.ok) throw await errorFromResponse(response);

  const body = response.body;
  if (!body || typeof body.getReader !== 'function') return false;

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (!state.receivedDone) {
      const step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      buffer = consumeSseBuffer(buffer, (frame) => state.processFrame(frame, 'resume'));
    }
    buffer += decoder.decode();
    if (!state.receivedDone && buffer && buffer.includes('data:')) {
      state.processFrame(buffer, 'resume');
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* empty-catch: intentional — a released reader is already unusable */
    }
  }

  cancelResponseBody(body);
  return state.receivedDone;
}

function applyTurnSnapshot(snapshot: TurnSnapshotPayload, state: StreamState): boolean {
  const turn = snapshot.turn;

  for (const event of snapshot.events) applyDurableFrame(event, state);

  const fullText = typeof turn.fullText === 'string' ? turn.fullText : '';
  if (fullText.length > state.full.length) {
    appendVisibleDirect(state, fullText.slice(state.full.length));
  }

  const fullReasoning = typeof turn.fullReasoning === 'string' ? turn.fullReasoning : '';
  if (fullReasoning.length > state.reasoning.length) {
    appendReasoningDirect(state, fullReasoning.slice(state.reasoning.length));
  }

  if (Array.isArray(turn.toolCalls)) {
    state.toolCalls = turn.toolCalls;
    applySnapshotToolCalls(state, turn.toolCalls);
  }
  if (turn.usage !== undefined) state.usage = turn.usage;

  const status = typeof turn.status === 'string' ? turn.status : '';
  if (status === 'completed') {
    state.receivedDone = true;
    state.finalEvent = 'turn_done';
    return true;
  }
  if (status === 'failed') {
    state.receivedDone = true;
    state.finalEvent = 'turn_failed';
    state.streamError ??= new ChatTransportError(
      typeof turn.error === 'string' && turn.error ? turn.error : 'Turn failed',
      { code: 'TURN_FAILED' },
    );
    return true;
  }
  if (status === 'interrupted') {
    state.receivedDone = true;
    state.finalEvent = 'turn_interrupted';
    return true;
  }
  return false;
}

function applySnapshotToolCalls(state: StreamState, calls: unknown[]): void {
  const unseenUses: unknown[] = [];

  for (const call of calls) {
    if (!isRecord(call)) continue;
    const id = typeof call.id === 'string' ? call.id : '';
    const name = typeof call.name === 'string' ? call.name : '';
    if (id && name && !state.seenToolUseIds.has(id)) {
      state.seenToolUseIds.add(id);
      unseenUses.push({ id, name, input: call.input ?? call.args });
    }
  }

  if (unseenUses.length) {
    state.semanticActivity = true;
    noteArtifactToolUse(state, unseenUses);
    safeCall(state.handlers.onToolUse, unseenUses);
  }

  for (const call of calls) {
    if (!isRecord(call)) continue;
    const id = typeof call.id === 'string' ? call.id : '';
    if (id && state.seenToolResultIds.has(id)) continue;
    if (id) state.seenToolResultIds.add(id);

    const result = { ...call, ok: !call.isError };
    state.semanticActivity = true;
    if (result.ok) {
      state.hasToolOutput = true;
      noteArtifactToolResult(state, result);
    }
    safeCall(state.handlers.onToolResult, result);
  }
}

function applyDurableFrame(frame: ChatTurnEventFrame, state: StreamState): void {
  const sequence = typeof frame.sequence === 'number' ? frame.sequence : null;
  if (sequence !== null) {
    if (!Number.isInteger(sequence) || sequence <= state.lastSequence) return;
    state.lastSequence = sequence;
  }

  const event = typeof frame.event === 'string' ? frame.event : '';
  const data = isRecord(frame.data) ? frame.data : {};

  switch (event) {
    case 'content':
      if (typeof data.delta === 'string') applyReplayText(state, data.delta);
      break;
    case 'reasoning':
      if (typeof data.delta === 'string') applyReplayReasoning(state, data.delta);
      break;
    case 'tool_use':
      applyDurableToolUse(state, data);
      break;
    case 'tool_result':
      applyToolResult(state, data);
      break;
    case 'execution_start':
      safeCall(state.handlers.onExecutionStart, data);
      break;
    case 'turn_event':
      safeCall(state.handlers.onTurnEvent, data);
      break;
    case 'turn_summary':
      if (typeof data.summary === 'string') {
        state.summary = data.summary;
        safeCall(state.handlers.onTurnSummary, { summary: data.summary });
      }
      break;
    case 'error':
      state.streamError = errorFromPayload(data);
      break;
    case 'turn_done':
      state.receivedDone = true;
      state.finalEvent = 'turn_done';
      break;
    case 'turn_failed':
      state.receivedDone = true;
      state.finalEvent = 'turn_failed';
      state.streamError ??= errorFromPayload({
        error: typeof data.error === 'string' ? data.error : 'Turn failed',
        ...data,
      });
      break;
    case 'turn_interrupted':
      state.receivedDone = true;
      state.finalEvent = 'turn_interrupted';
      break;
    default:
      break;
  }
}

function terminalResult(state: StreamState, turnId: string): ChatStreamResult {
  state.finish();

  if (state.finalEvent === 'turn_interrupted') return cancelledResult(state, turnId);
  if (state.finalEvent === 'turn_failed') {
    return failureResult(
      state,
      turnId,
      state.streamError ?? new ChatTransportError('Turn failed', { code: 'TURN_FAILED' }),
    );
  }
  if (state.streamError) return failureResult(state, turnId, state.streamError);
  return resultFromState(state, 'completed', null, turnId);
}

/* ──────────────────────────────────────────────────────────────────────────
 * SSE frame processing
 * ────────────────────────────────────────────────────────────────────────── */

interface ParsedSseFrame {
  eventName: string | null;
  dataParts: string[];
}

function parseSseFrame(frame: string): ParsedSseFrame {
  const dataParts: string[] = [];
  let eventName: string | null = null;

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataParts.push(line.slice(5).trim());
    else if (line.startsWith('event:')) {
      const event = line.slice(6).trim();
      if (event) eventName = event;
    }
  }

  return { eventName, dataParts };
}

function createStreamState(
  handlers: ChatStreamHandlers,
  turnId: string | null = null,
): StreamState {
  const state: StreamState = {
    full: '',
    reasoning: '',
    html: null,
    widgets: [],
    receivedDone: false,
    finalEvent: null,
    semanticActivity: false,
    hasToolOutput: false,
    hasVisibleArtifact: false,
    artifactCalls: new Set<string>(),
    streamError: null,
    summary: null,
    usage: null,
    toolCalls: [],
    turnId,
    lastSequence: 0,
    replayContentLength: 0,
    replayReasoningLength: 0,
    replayFromStart: true,
    seenToolUseIds: new Set<string>(),
    seenToolResultIds: new Set<string>(),
    handlers,
    thinkScanner: null as unknown as InlineThinkScanner,
    processFrame(frame: string, mode: 'live' | 'resume') {
      if (state.receivedDone) return;
      const parsed = parseSseFrame(frame);
      if (!parsed.dataParts.length) return;
      const payload = parsed.dataParts.join('\n');
      if (mode === 'resume') processResumeFrame(state, parsed.eventName, payload);
      else processLiveFrame(state, parsed.eventName, payload);
    },
    finish() {
      if (state.thinkScanner.finish()) state.semanticActivity = true;
    },
  };

  state.thinkScanner = createInlineThinkScanner({
    onVisibleText(text) {
      appendVisibleDirect(state, text);
    },
    onThinking(text) {
      appendReasoningDirect(state, text);
    },
  });

  return state;
}

const LIVE_CALLBACKS: Record<string, keyof ChatStreamHandlers> = {
  tool_use: 'onToolUse',
  tool_result: 'onToolResult',
  tool_progress: 'onToolProgress',
  tool_call_delta: 'onToolCallDelta',
  execution_start: 'onExecutionStart',
  tool_approval: 'onToolApproval',
  turn_activity: 'onTurnActivity',
  turn_summary: 'onTurnSummary',
};

const VISIBLE_ARTIFACT_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
]);

function processLiveFrame(state: StreamState, eventName: string | null, payload: string): void {
  if (eventName === 'turn_bound') {
    handleTurnBound(state, payload);
    return;
  }
  if (eventName === 'preference_fallback') {
    safeCall(state.handlers.onPreferenceFallback, parseJson(payload));
    return;
  }
  if (eventName === 'error') {
    state.streamError = errorFromPayload(parseJson(payload));
    return;
  }
  if (eventName === 'turn_event') {
    const parsed = parseJson(payload);
    if (isTurnEventFrame(parsed)) applyDurableFrame(parsed, state);
    else safeCall(state.handlers.onTurnEvent, parsed);
    return;
  }

  const callbackName = eventName ? LIVE_CALLBACKS[eventName] : undefined;
  if (callbackName) {
    processCallbackEvent(state, eventName as string, callbackName, payload);
    return;
  }

  if (!eventName) processDataPayload(state, payload);
}

function processResumeFrame(state: StreamState, eventName: string | null, payload: string): void {
  if (eventName === 'turn_event') {
    const parsed = parseJson(payload);
    if (isTurnEventFrame(parsed)) applyDurableFrame(parsed, state);
    else safeCall(state.handlers.onTurnEvent, parsed);
    return;
  }
  if (eventName === 'error') {
    state.streamError = errorFromPayload(parseJson(payload));
    return;
  }
  if (!eventName && payload === '[DONE]') {
    /* Older replay variants may only send the terminal alias. */
    state.receivedDone = true;
    state.finalEvent = 'done';
  }
  /* The events endpoint also emits plain aliases for content/reasoning/tool
     frames. The `turn_event` envelope is authoritative and already applied,
     so consuming the aliases here would double every delta. */
}

function processCallbackEvent(
  state: StreamState,
  eventName: string,
  callbackName: keyof ChatStreamHandlers,
  payloadText: string,
): void {
  const payload = parseJson(payloadText);

  if (eventName === 'turn_summary') {
    if (isRecord(payload) && typeof payload.summary === 'string') {
      state.semanticActivity = true;
      state.summary = payload.summary;
      safeCall(state.handlers.onTurnSummary, { summary: payload.summary });
    }
    return;
  }

  if (eventName !== 'turn_activity') state.semanticActivity = true;

  if (eventName === 'tool_use') applyLiveToolUse(state, payload);
  else if (eventName === 'tool_result') applyToolResult(state, payload);

  const callback = state.handlers[callbackName];
  if (typeof callback === 'function') safeCall(callback as (value: unknown) => void, payload);
}

function processDataPayload(state: StreamState, payloadText: string): void {
  if (payloadText === '[DONE]') {
    state.receivedDone = true;
    state.finalEvent = 'done';
    return;
  }
  if (!payloadText || payloadText === '__FORMATTED__') return;

  const payload = parseJson(payloadText);
  if (payload === undefined) {
    recordTruncatedStreamError(state, payloadText);
    return;
  }

  if (isRecord(payload)) {
    if (payload.usage !== undefined) state.usage = payload.usage;

    if (state.html === null && typeof payload.html === 'string') {
      state.html = payload.html;
      state.widgets = Array.isArray(payload.widgets) ? payload.widgets : [];
      state.semanticActivity = true;
      return;
    }

    if (payload.error) {
      state.streamError = errorFromPayload(payload);
      return;
    }
  }

  const delta = firstChoiceDelta(payload);
  if (delta) {
    const reasoning = reasoningText(delta);
    if (reasoning) appendReasoningDirect(state, reasoning);
    const content = delta.content;
    if (typeof content === 'string' && content.length) state.thinkScanner.push(content);
    return;
  }

  if (isRecord(payload)) {
    if (typeof payload.reasoning === 'string') appendReasoningDirect(state, payload.reasoning);
    if (typeof payload.delta === 'string' && payload.delta.length) {
      state.thinkScanner.push(payload.delta);
    }
  }
}

function handleTurnBound(state: StreamState, payloadText: string): void {
  const payload = parseJson(payloadText);
  if (!isRecord(payload) || typeof payload.turnId !== 'string' || !payload.turnId) return;
  state.turnId = payload.turnId;
  safeCall(state.handlers.onTurnBound, payload.turnId);
}

function appendVisibleDirect(state: StreamState, text: string): void {
  if (!text) return;
  state.semanticActivity = true;
  state.full += text;
  safeCall(state.handlers.onDelta, text, state.full);
}

function appendReasoningDirect(state: StreamState, text: string): void {
  if (!text) return;
  state.semanticActivity = true;
  state.reasoning += text;
  safeCall(state.handlers.onReasoning, text, state.reasoning);
}

function applyReplayText(state: StreamState, delta: string): void {
  if (!delta) return;
  if (!state.replayFromStart) {
    appendVisibleDirect(state, delta);
    return;
  }
  const start = state.replayContentLength;
  state.replayContentLength += delta.length;
  const alreadyVisible = Math.max(0, state.full.length - start);
  const missing = delta.slice(alreadyVisible);
  if (missing) appendVisibleDirect(state, missing);
}

function applyReplayReasoning(state: StreamState, delta: string): void {
  if (!delta) return;
  if (!state.replayFromStart) {
    appendReasoningDirect(state, delta);
    return;
  }
  const start = state.replayReasoningLength;
  state.replayReasoningLength += delta.length;
  const alreadyVisible = Math.max(0, state.reasoning.length - start);
  const missing = delta.slice(alreadyVisible);
  if (missing) appendReasoningDirect(state, missing);
}

function applyLiveToolUse(state: StreamState, payload: unknown): void {
  /* A tool call ends the current prose segment; release any text held only
     because it might have been the start of a split  thinking tag. */
  state.thinkScanner.flushVisibleTail();
  const calls = toolCallsFromPayload(payload);
  for (const call of calls) {
    if (!isRecord(call)) continue;
    const id = typeof call.id === 'string' ? call.id : '';
    if (id) state.seenToolUseIds.add(id);
    upsertToolCall(state, call);
  }
  noteArtifactToolUse(state, payload);
  safeCall(state.handlers.onToolUse, payload);
}

function applyDurableToolUse(state: StreamState, data: Record<string, unknown>): void {
  const calls = toolCallsFromPayload(data);
  if (!calls.length) return;

  const unseen: unknown[] = [];
  for (const call of calls) {
    if (!isRecord(call)) continue;
    const id = typeof call.id === 'string' ? call.id : '';
    if (id && state.seenToolUseIds.has(id)) continue;
    if (id) state.seenToolUseIds.add(id);
    upsertToolCall(state, call);
    unseen.push(call);
  }
  if (!unseen.length) return;

  state.semanticActivity = true;
  noteArtifactToolUse(state, unseen);
  safeCall(state.handlers.onToolUse, unseen);
}

function applyToolResult(state: StreamState, payload: unknown): void {
  const result = isRecord(payload) ? payload : null;
  const id = result && typeof result.id === 'string' ? result.id : '';
  if (id && state.seenToolResultIds.has(id)) return;
  if (id) state.seenToolResultIds.add(id);
  if (result) upsertToolCall(state, result);

  state.semanticActivity = true;
  if (isSuccessfulToolResult(payload)) {
    state.hasToolOutput = true;
    noteArtifactToolResult(state, payload);
  }
  safeCall(state.handlers.onToolResult, payload);
}

function upsertToolCall(state: StreamState, call: Record<string, unknown>): void {
  const id = typeof call.id === 'string' ? call.id : '';
  if (!id) return;
  const index = state.toolCalls.findIndex(
    (item) => isRecord(item) && typeof item.id === 'string' && item.id === id,
  );
  if (index === -1) {
    state.toolCalls.push(call);
    return;
  }
  state.toolCalls[index] = {
    ...(isRecord(state.toolCalls[index]) ? state.toolCalls[index] : {}),
    ...call,
  };
}

function toolCallsFromPayload(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.calls)) return payload.calls;
  if (Array.isArray(payload.value)) return payload.value;
  return typeof payload.id === 'string' ? [payload] : [];
}

function noteArtifactToolUse(state: StreamState, payload: unknown): void {
  const calls = toolCallsFromPayload(payload);
  for (const call of calls) {
    if (!isRecord(call)) continue;
    const id = typeof call.id === 'string' ? call.id : '';
    const name = typeof call.name === 'string' ? call.name : '';
    if (!id || !name || !VISIBLE_ARTIFACT_TOOLS.has(name)) continue;
    if (state.artifactCalls.size >= 64) state.artifactCalls.clear();
    state.artifactCalls.add(id);
  }
}

function noteArtifactToolResult(state: StreamState, payload: unknown): void {
  if (!isRecord(payload)) return;
  const id = typeof payload.id === 'string' ? payload.id : '';
  if (!id || !state.artifactCalls.has(id)) return;
  if (payload.ok === false) return;
  if (['failed', 'error', 'stopped', 'cancelled'].includes(String(payload.status))) return;
  state.hasVisibleArtifact = true;
}

function isSuccessfulToolResult(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  return (
    typeof payload.id === 'string' &&
    payload.ok !== false &&
    !['failed', 'error', 'stopped', 'cancelled'].includes(String(payload.status))
  );
}

function firstChoiceDelta(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload) || !Array.isArray(payload.choices)) return null;
  const choice = payload.choices[0];
  if (!isRecord(choice) || !isRecord(choice.delta)) return null;
  return choice.delta;
}

function reasoningText(delta: Record<string, unknown> | null): string {
  const value = delta?.reasoning_content ?? delta?.reasoning ?? delta?.thinking;
  if (typeof value === 'string') return value;
  if (isRecord(value) && typeof value.text === 'string') return value.text;
  return '';
}

function recordTruncatedStreamError(state: StreamState, payload: string): void {
  const hasErrorField = payload.includes('"error"') || payload.includes("'error'");
  if (hasErrorField && /error|fail|unavailable/i.test(payload)) {
    state.streamError = new ChatTransportError(payload.slice(0, 200), { code: 'STREAM_ERROR' });
  }
}

function hasAnswer(state: StreamState): boolean {
  return state.full.trim().length > 0 || state.html !== null || state.hasVisibleArtifact;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Inline  thinking routing (same algorithm as chat/inlineThinkScanner.ts)
 * ────────────────────────────────────────────────────────────────────────── */

const OPEN_TAG = ' thinking';
const CLOSE_TAG = '</think>';

function pendingOpenTagLength(text: string): number {
  for (let length = Math.min(text.length, OPEN_TAG.length - 1); length > 0; length -= 1) {
    if (text.slice(-length) === OPEN_TAG.slice(0, length)) return length;
  }
  return 0;
}

function createInlineThinkScanner({
  onVisibleText,
  onThinking,
}: {
  onVisibleText(text: string): void;
  onThinking?(text: string): void;
}): InlineThinkScanner {
  let thinkOpen = false;
  let thinkTail = '';
  let thinkBuffer = '';

  function emitVisible(text: string): void {
    if (!text) return;
    try {
      onVisibleText(text);
    } catch {
      /* empty-catch: intentional — a consumer callback must not break the transport */
    }
  }

  function emitThinking(text: string): void {
    if (!text || typeof onThinking !== 'function') return;
    try {
      onThinking(text);
    } catch {
      /* empty-catch: intentional — a consumer callback must not break the transport */
    }
  }

  function flushVisibleTail(): void {
    if (thinkOpen || !thinkTail.length) return;
    const keepLength = pendingOpenTagLength(thinkTail);
    const visibleLength = thinkTail.length - keepLength;
    if (visibleLength <= 0) return;
    emitVisible(thinkTail.slice(0, visibleLength));
    thinkTail = thinkTail.slice(visibleLength);
  }

  function push(delta: unknown): void {
    if (typeof delta !== 'string' || !delta.length) return;
    let pending = delta;
    while (true) {
      const probe = thinkTail + pending;
      if (!thinkOpen) {
        const openIndex = probe.indexOf(OPEN_TAG);
        if (openIndex === -1) {
          const visibleLength = probe.length - pendingOpenTagLength(probe);
          emitVisible(probe.slice(0, visibleLength));
          thinkTail = probe.slice(visibleLength);
          return;
        }

        emitVisible(probe.slice(0, openIndex));
        thinkTail = '';
        thinkOpen = true;
        thinkBuffer = '';
        pending = probe.slice(openIndex + OPEN_TAG.length);
        continue;
      }

      const closeIndex = probe.indexOf(CLOSE_TAG);
      if (closeIndex === -1) {
        const flushIndex = Math.max(0, probe.length - 7);
        thinkBuffer += probe.slice(0, flushIndex);
        thinkTail = probe.slice(flushIndex);
        if (typeof onThinking === 'function' && thinkBuffer.length > 0) {
          emitThinking(thinkBuffer);
          thinkBuffer = '';
        }
        return;
      }

      thinkBuffer += probe.slice(0, closeIndex);
      emitThinking(thinkBuffer);
      thinkBuffer = '';
      thinkOpen = false;
      thinkTail = '';
      pending = probe.slice(closeIndex + CLOSE_TAG.length);
    }
  }

  function finish(): boolean {
    if (thinkOpen && typeof onThinking === 'function') {
      const remaining = thinkBuffer + thinkTail;
      emitThinking(remaining);
      thinkBuffer = '';
      thinkTail = '';
      thinkOpen = false;
      return remaining.length > 0;
    }
    if (!thinkOpen && thinkTail.length > 0) {
      flushVisibleTail();
      thinkTail = '';
    }
    return false;
  }

  return {
    push,
    flushVisibleTail,
    finish,
    get isOpen() {
      return thinkOpen;
    },
    get hasPendingThought() {
      return thinkBuffer.length > 0;
    },
  };
}

/* ──────────────────────────────────────────────────────────────────────────
 * Results and errors
 * ────────────────────────────────────────────────────────────────────────── */

function resultFromState(
  state: StreamState,
  status: ChatStreamStatus,
  error: ChatTransportError | null,
  turnId: string | null,
): ChatStreamResult {
  return {
    status,
    text: state.full,
    reasoning: state.reasoning,
    html: state.html,
    widgets: state.widgets,
    semanticActivity: state.semanticActivity,
    hasToolOutput: state.hasToolOutput,
    turnId,
    lastSequence: state.lastSequence,
    summary: state.summary,
    usage: state.usage,
    toolCalls: state.toolCalls,
    error,
  };
}

function cancelledResult(state: StreamState, turnId: string | null): ChatStreamResult {
  state.finish();
  return resultFromState(state, 'cancelled', null, turnId);
}

function failureResult(
  state: StreamState,
  turnId: string | null,
  error: ChatTransportError,
): ChatStreamResult {
  state.finish();
  return resultFromState(state, 'failed', error, turnId);
}

function emitError(handlers: ChatStreamHandlers, error: ChatTransportError): void {
  safeCall(handlers.onError, error.message, error.toDetails());
}

function errorFromPayload(payload: unknown): ChatTransportError {
  const record = isRecord(payload) ? payload : {};
  let message: string;

  if (typeof record.error === 'string') message = record.error;
  else if (isRecord(record.error) && typeof record.error.message === 'string') {
    message = record.error.message;
  } else if (typeof record.message === 'string') message = record.message;
  else if (typeof payload === 'string') message = payload;
  else {
    try {
      message = JSON.stringify(payload) ?? '';
    } catch {
      message = 'stream request failed';
    }
  }

  return new ChatTransportError(message || 'stream request failed', {
    status: numberOrUndefined(record.status),
    code: typeof record.code === 'string' ? record.code : undefined,
    retryable: typeof record.retryable === 'boolean' ? record.retryable : undefined,
    upstreamStatus: numberOrUndefined(record.upstreamStatus),
    retryAfterMs: numberOrUndefined(record.retryAfterMs),
    body: isRecord(payload) ? payload : undefined,
  });
}

async function errorFromResponse(response: Response): Promise<ChatTransportError> {
  let text = '';
  let body: unknown = null;

  try {
    text = await response.text();
  } catch {
    /* empty-catch: intentional — the status line is still a useful error */
  }
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  const record = isRecord(body) ? body : {};
  const nestedError = isRecord(record.error) ? record.error : null;
  const raw = record.message ?? record.detail ?? record.error ?? text;
  const message =
    typeof raw === 'string' && raw
      ? raw
      : nestedError && typeof nestedError.message === 'string'
        ? nestedError.message
        : response.statusText || `HTTP ${response.status}`;
  const code =
    typeof record.code === 'string'
      ? record.code
      : nestedError && typeof nestedError.code === 'string'
        ? nestedError.code
        : null;

  return new ChatTransportError(message.slice(0, 200), {
    status: response.status,
    code,
    retryable: typeof record.retryable === 'boolean' ? record.retryable : undefined,
    upstreamStatus: numberOrUndefined(record.upstreamStatus),
    retryAfterMs: numberOrUndefined(record.retryAfterMs),
    body: body ?? undefined,
  });
}

function normalizeError(error: unknown, signal?: AbortSignal | null): ChatTransportError {
  if (error instanceof ChatTransportError) return error;
  if (signal?.aborted) return abortedError(signal.reason);

  const record = isRecord(error) ? error : {};
  const body = isRecord(record.body) ? record.body : undefined;
  const status = numberOrUndefined(record.status) ?? numberOrUndefined(record.statusCode);
  const rawMessage = record.message ?? body?.message ?? error;
  const message =
    typeof rawMessage === 'string' && rawMessage ? rawMessage : 'model request failed';

  if (record.name === 'AbortError') {
    return new ChatTransportError(message || 'request was interrupted', {
      status: 0,
      code: 'ABORTED',
      reason: signal?.reason,
      body,
    });
  }

  return new ChatTransportError(message, {
    status: status ?? 0,
    code: typeof record.code === 'string' ? record.code : undefined,
    retryable:
      typeof record.retryable === 'boolean'
        ? record.retryable
        : typeof body?.retryable === 'boolean'
          ? body.retryable
          : undefined,
    body,
  });
}

function abortedError(reason?: unknown): ChatTransportError {
  return new ChatTransportError('request was interrupted', {
    status: 0,
    code: 'ABORTED',
    reason,
  });
}

const NON_RETRYABLE_CODE =
  /MONTHLY_LIMIT|QUOTA|INVALID[_ -]?API[_ -]?KEY|AUTH|UNAUTHORIZED|FORBIDDEN|INVALID[_ -]?REQUEST|MODEL_MODE_UNSUPPORTED|CONTENT[_ -]?POLICY|BAD[_ -]?REQUEST/;

const NON_RETRYABLE_MESSAGE =
  /monthly limit|quota exhausted|invalid api key|authentication failed|unauthorized|forbidden|invalid request|content policy/;

const RETRYABLE_STATUS = new Set([408, 425, 429]);

function isRetryable(
  error: ChatTransportError,
  semanticActivity: boolean,
  signal?: AbortSignal | null,
): boolean {
  if (semanticActivity || isCancellation(error, signal)) return false;
  if (error.retryable === false) return false;

  const code = String(error.code ?? '').toUpperCase();
  if (NON_RETRYABLE_CODE.test(code)) return false;

  if (typeof error.status === 'number' && error.status > 0) {
    if (RETRYABLE_STATUS.has(error.status)) return true;
    if (error.status >= 500 && error.status <= 599) return true;
    return false;
  }

  if (NON_RETRYABLE_MESSAGE.test(error.message.toLowerCase())) return false;
  return true;
}

function isCancellation(error: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  const record = isRecord(error) ? error : {};
  return record.code === 'ABORTED' && record.name === 'AbortError';
}

function isClaimConflict(error: ChatTransportError): boolean {
  const body = isRecord(error.body) ? error.body : {};
  const status = error.status ?? numberOrUndefined(body.status);
  const code = String(error.code ?? body.code ?? '').toUpperCase();
  const message = String(error.message ?? body.message ?? body.error ?? '').toLowerCase();
  return (
    status === 409 ||
    code === 'CONFLICT' ||
    message.includes('already been claimed') ||
    message.includes('already bound')
  );
}

function retryReason(error: ChatTransportError): string {
  const status = error.status && error.status > 0 ? `${error.status} ` : '';
  return `${status}${error.message}`.replace(/\s+/g, ' ').trim().slice(0, 240);
}

/* ──────────────────────────────────────────────────────────────────────────
 * HTTP, signals and small utilities
 * ────────────────────────────────────────────────────────────────────────── */

interface RequestOptions {
  method: 'GET' | 'POST';
  body?: string;
  json?: boolean;
  signal?: AbortSignal | null;
  cache?: RequestCache;
}

async function request(
  config: ConnectionConfig,
  url: string,
  options: RequestOptions,
): Promise<Response> {
  const fetchImpl = config.fetchImpl;
  if (!fetchImpl) {
    throw new ChatTransportError('fetch is not available in this environment', {
      code: 'NO_FETCH',
    });
  }

  const headers = await resolveHeaders(config.headers, Boolean(options.json));
  return fetchImpl(url, {
    method: options.method,
    headers,
    body: options.body,
    credentials: config.credentials,
    cache: options.cache,
    signal: options.signal ?? config.signal ?? undefined,
  });
}

async function resolveHeaders(
  source: ChatConnectionOptions['headers'],
  withJson: boolean,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (typeof source === 'function') Object.assign(headers, await source());
  else if (source) Object.assign(headers, source);

  if (withJson && !hasHeader(headers, 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const target = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === target);
}

function resolveConnection(options: ChatConnectionOptions): ConnectionConfig {
  return {
    baseUrl: trimBaseUrl(options.baseUrl ?? '/api/v2'),
    fetchImpl:
      options.fetch ??
      (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null),
    headers: options.headers,
    credentials: options.credentials ?? 'include',
    sleep: options.sleep ?? sleepForRetry,
    signal: options.signal ?? null,
  };
}

function resolveTransportConfig(options: ChatStreamOptions): TransportConfig {
  const connection = resolveConnection(options);
  return {
    ...connection,
    maxRetries: Math.max(0, options.maxRetries ?? 1),
    retryDelayMs: Math.max(0, options.retryDelayMs ?? 5000),
    resumeOnConnectionLoss: options.resumeOnConnectionLoss !== false,
    maxResumePolls: Math.max(1, options.maxResumePolls ?? 120),
    resumePollMs: Math.max(0, options.resumePollMs ?? 800),
  };
}

function resolveRecoveryConfig(options: ChatResumeOptions): RecoveryConfig {
  const connection = resolveConnection(options);
  return {
    ...connection,
    handlers: options,
    maxPolls: Math.max(1, options.maxPolls ?? 120),
    pollDelayMs: Math.max(0, options.pollDelayMs ?? 800),
  };
}

function trimBaseUrl(value: string): string {
  return value.replace(/\/+$/, '');
}

function apiPath(baseUrl: string, path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${suffix}`;
}

interface LinkedSignal {
  controller: AbortController;
  detach(): void;
}

function linkSignal(parent: AbortSignal | null | undefined, child?: AbortController): LinkedSignal {
  const controller = child ?? new AbortController();
  if (!parent) return { controller, detach() {} };
  if (parent.aborted) {
    try {
      controller.abort(parent.reason);
    } catch {
      /* empty-catch: intentional — an already-aborted controller is a no-op */
    }
    return { controller, detach() {} };
  }

  const onAbort = (): void => {
    try {
      controller.abort(parent.reason);
    } catch {
      /* empty-catch: intentional — an already-aborted controller is a no-op */
    }
  };
  parent.addEventListener('abort', onAbort, { once: true });
  return {
    controller,
    detach() {
      try {
        parent.removeEventListener('abort', onAbort);
      } catch {
        /* empty-catch: intentional — listener cleanup must not throw */
      }
    },
  };
}

function sleepForRetry(delayMs: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortedError(signal.reason));

  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      timer = null;
      signal?.removeEventListener('abort', onAbort);
    };
    const onTimer = (): void => {
      cleanup();
      resolve();
    };
    const onAbort = (): void => {
      cleanup();
      reject(abortedError(signal?.reason));
    };

    timer = setTimeout(onTimer, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function cancelResponseBody(body: ReadableStream<Uint8Array>): void {
  try {
    if (body.cancel) {
      body.cancel().catch(() => {
        /* empty-catch: intentional — the body is already detached */
      });
    }
  } catch {
    /* empty-catch: intentional — the body is already detached */
  }
}

function safeCall<TArgs extends unknown[]>(
  callback: ((...args: TArgs) => void) | undefined,
  ...args: TArgs
): void {
  if (typeof callback !== 'function') return;
  try {
    callback(...args);
  } catch {
    /* empty-catch: intentional — UI callbacks never break the transport */
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function numberOrUndefined(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function isTurnEventFrame(value: unknown): value is ChatTurnEventFrame {
  return isRecord(value) && typeof value.sequence === 'number' && typeof value.event === 'string';
}
