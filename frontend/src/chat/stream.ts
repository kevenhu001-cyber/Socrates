/* ── Streaming chat LLM call ──
   SSE consumer for /api/chat/stream and the built-in Beagle proxy.
   Per-attempt request and stream handling lives in streamAttempt.js;
   this module owns provider validation, retry policy, and turn cleanup.
   Bubble rendering and turn-controller setup live in the lazy
   streamingTurn.js module; message submission stays in sendPipeline.js.
   Reads the active provider from the typed window bridge. Retry budget and
   offline status are imported from their module owner. */

import { dispatchCall } from '../store/index.ts';
import { turnState } from './turn/state.ts';
import { getActiveProvider } from '../config/providerConfig.service.ts';
import { offlineGuard, STREAM_MAX_ATTEMPTS } from './offline.ts';
import {
  AI_MAX_ATTEMPTS,
  isUserAbort,
  waitForAIRetry,
  type AIRequestOptions,
} from './retryPolicy.ts';
import { abandonServerTurn, newClientTurnId } from './turn/client.ts';
import { reportSwallow } from '../util/reportSwallow.ts';

/** Resolved value of a completed stream call. */
export interface StreamResult {
  text: string;
  content?: string;
  semanticActivity?: boolean;
  html?: string | null;
  widgets?: unknown[];
  cancelled?: boolean;
}

/** Outcome of one attempt, produced by streamAttempt.js. */
export type StreamAttemptOutcome =
  | { kind: 'success'; result: StreamResult }
  | { kind: 'failure' }
  | { kind: 'cancelled'; result: StreamResult | null }
  | { kind: 'retry'; error: Error };

/** Options threaded through the streaming call. Tool-callback handlers ride
 * along as extra keys because the frame processor invokes them by name. */
export interface StreamCallOptions extends AIRequestOptions {
  maxAttempts?: number;
  sessionId?: string | null;
  clientTurn?: { id: string };
  onTurnBound?: (turnId: string) => void;
  turnId?: string;
  [key: string]: unknown;
}

/** `null` is allowed: exam generation calls without a delta sink. */
export type StreamDeltaHandler = ((text: string, full: string) => void) | null;
export type StreamThinkingHandler = ((text: string) => void) | null;

function setLastCallError(value: string | null): void {
  dispatchCall({ type: 'call/set', key: 'lastCallError', value });
}

function bindAbortSignal(
  parent: AbortSignal | null | undefined,
  child: { abort(reason?: unknown): void },
): (() => void) | null {
  if (!parent) return null;
  const onAbort = (): void => {
    try {
      child.abort(parent.reason || 'aborted');
    } catch (error) {
      reportSwallow(error, 'chat/stream.bindAbortSignal');
    }
  };
  if (parent.aborted) onAbort();
  else parent.addEventListener('abort', onAbort, { once: true });
  return () => {
    try {
      parent.removeEventListener('abort', onAbort);
    } catch (error) {
      reportSwallow(error, 'chat/stream.bindAbortSignal#2');
    }
  };
}

function maxStreamAttempts(opts?: StreamCallOptions | null): number {
  const configured =
    opts && typeof opts.maxAttempts === 'number' ? opts.maxAttempts : STREAM_MAX_ATTEMPTS;
  return typeof configured === 'number' && configured > 0 ? configured : AI_MAX_ATTEMPTS;
}

/* Drop the global abort handle only while it is still the one this call
   installed. A superseded stream unwinds after the next turn has put its
   own handle in place; an older cleanup must not erase the live handle. */
function clearActiveChatAbort(handle: unknown): void {
  if (handle && turnState.activeChatAbort === handle) turnState.activeChatAbort = null;
}

function createRetryHooks(
  turnController: AbortController,
  retryOptions: AIRequestOptions,
): {
  waitForRetry(attempt: number, error: unknown): Promise<boolean>;
  retryWasCancelled(): boolean;
} {
  async function waitForRetry(attempt: number, error: unknown): Promise<boolean> {
    try {
      return await waitForAIRetry(attempt, error, {
        ...retryOptions,
        signal: turnController.signal,
      });
    } catch (error_) {
      if (isUserAbort(error_, turnController.signal) || isUserAbort(error_, retryOptions.signal)) {
        return false;
      }
      throw error_;
    }
  }
  return {
    waitForRetry,
    retryWasCancelled: () =>
      turnController.signal.aborted && isUserAbort(null, turnController.signal),
  };
}

/**
 * Whether a retry must re-attach to the turn the server already owns instead of
 * minting a second one.
 *
 * A pure transport break (no HTTP status) says nothing about the server-side
 * turn: it is still running and will persist its answer. Interrupting it and
 * generating a second reply throws away a paid run and can leave two answers in
 * one session. An answer from our own server (any HTTP status, including a
 * provider 5xx frame) is a decision: re-generate.
 */
export function shouldRebindServerTurn(input: {
  boundTurnId: string | null | undefined;
  requestedTurnId?: string | null;
  error: unknown;
}): boolean {
  if (!input.boundTurnId) return false;
  if (typeof input.requestedTurnId === 'string' && input.requestedTurnId) return false;
  const status = (input.error as { status?: unknown } | null | undefined)?.status;
  return typeof status !== 'number';
}

function prepareNextAttempt(
  opts: StreamCallOptions | null | undefined,
  activeTurn: { current: string | null },
  error: unknown,
): void {
  const requestedTurnId = opts && typeof opts.turnId === 'string' ? opts.turnId : null;
  if (
    opts &&
    typeof opts === 'object' &&
    shouldRebindServerTurn({ boundTurnId: activeTurn.current, requestedTurnId, error })
  ) {
    (opts as { turnId?: string }).turnId = activeTurn.current as string;
    activeTurn.current = null;
    return;
  }
  /* Retire a replaced server turn while preserving an explicit same-turn rebind. */
  if (!requestedTurnId) abandonServerTurn(activeTurn.current);
  if (
    opts &&
    typeof opts === 'object' &&
    opts.clientTurn &&
    typeof (opts.clientTurn as { id?: unknown }).id === 'string'
  ) {
    (opts.clientTurn as { id: string }).id = newClientTurnId();
  }
  activeTurn.current = null;
}

async function executeStreamAttempts(args: {
  messages: unknown;
  maxTokens: number | undefined;
  onDelta: StreamDeltaHandler;
  onThinking: StreamThinkingHandler;
  opts?: StreamCallOptions | null;
  maxAttempts: number;
  turnController: AbortController;
  retryHooks: ReturnType<typeof createRetryHooks>;
  onAbortHandle(handle: (reason?: unknown) => void): void;
}): Promise<StreamResult | null> {
  const activeTurn = {
    current: args.opts && typeof args.opts.turnId === 'string' ? args.opts.turnId : null,
  };
  let lastError: Error | null = null;
  const activeAbortHandle = (reason?: unknown): void =>
    args.turnController.abort(reason || 'user-stop');
  turnState.activeChatAbort = activeAbortHandle;
  args.onAbortHandle(activeAbortHandle);
  const { runStreamAttempt } = await import('./streamAttempt.ts');
  if (args.turnController.signal.aborted) return { text: '', cancelled: true };

  for (let attempt = 1; attempt <= args.maxAttempts; attempt += 1) {
    /* streamAttempt.js is still untyped; the outcome union is declared here
       and the module can adopt it wholesale when it converts. */
    const outcome = (await runStreamAttempt({
      messages: args.messages as import('./api/requestBody.ts').ChatRequestMessage[],
      maxTokens: args.maxTokens,
      onDelta: args.onDelta,
      onThinking: args.onThinking,
      opts: args.opts,
      attempt,
      lastError,
      turnController: args.turnController,
      turnSignal: args.turnController.signal,
      activeTurn,
      bindAttemptSignal: (controller: { abort(reason?: unknown): void }) =>
        bindAbortSignal(args.turnController.signal, controller),
      onAbortHandle: args.onAbortHandle,
      waitForRetry: args.retryHooks.waitForRetry,
      retryWasCancelled: args.retryHooks.retryWasCancelled,
      setLastCallError,
    })) as StreamAttemptOutcome;

    if (outcome.kind === 'success' || outcome.kind === 'cancelled') return outcome.result;
    if (outcome.kind === 'retry') {
      lastError = outcome.error;
      prepareNextAttempt(args.opts, activeTurn, outcome.error);
      continue;
    }
    return null;
  }
  /* Keep an error visible when every retryable attempt was exhausted. */
  setLastCallError(lastError?.message || 'Stream failed after all retries');
  return null;
}

/* Streaming variant. Calls /api/chat/stream (our backend SSE proxy).
   onDelta(text, full) is called for every text chunk the upstream produces.
   Resolves to {text, html, widgets, cancelled} on success, or null on failure.
   There is no client-side response deadline: reasoning may take as long as
   needed, while transient transport failures use the shared retry policy. */
export async function callAPIStream(
  messages: unknown,
  maxTokens: number | undefined,
  onDelta: StreamDeltaHandler = null,
  onThinking: StreamThinkingHandler = null,
  opts?: StreamCallOptions | null,
): Promise<StreamResult | null> {
  const maxAttempts = maxStreamAttempts(opts);
  const retryOptions: AIRequestOptions = {
    ...(opts || {}),
    source: 'chat',
    maxRetries: maxAttempts - 1,
  };

  if (!getActiveProvider()) {
    setLastCallError('no provider');
    return null;
  }
  setLastCallError(null);

  const turnController = new AbortController();
  const unbindExternal = bindAbortSignal(retryOptions.signal ?? null, turnController);
  const retryHooks = createRetryHooks(turnController, retryOptions);
  let activeAbortHandle: ((reason?: unknown) => void) | null = null;

  try {
    /* Fail fast when the OS already knows the network is unavailable. */
    if (offlineGuard()) {
      setLastCallError('offline: you appear to be offline');
      return null;
    }

    // Bind cancellation before loading the execution graph so Stop/session
    // changes during a cold import cannot send a stale request.
    return await executeStreamAttempts({
      messages,
      maxTokens,
      onDelta,
      onThinking,
      opts,
      maxAttempts,
      turnController,
      retryHooks,
      onAbortHandle: (handle) => {
        activeAbortHandle = handle;
      },
    });
  } finally {
    if (unbindExternal) unbindExternal();
    clearActiveChatAbort(activeAbortHandle);
  }
}
