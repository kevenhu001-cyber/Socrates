/* chat/liveTurn.ts — extracted from legacy entry.
 * Live-turn registries: retry owner, search-retry wiring.
 * Zero-behavior-change lift; state lives in turn/state.ts.
 */
import { transcriptHost } from '../ui/transcriptHost.ts';
import { streamRetryViewport, turnState } from './turn/state.ts';
import type { ActiveChatController } from './turn/state.ts';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';

/** Detail carried by the document-level `tool-retry` event. */
export interface ToolRetryDetail {
  query?: string;
  [key: string]: unknown;
}

/* one live turn may be retried, and only its own
   streaming closure knows how (it holds the prompt, the retry budget, and the
   viewport to re-anchor). React's status line and the legacy timeout block
   therefore both route through this registry instead of each owning a click
   handler. The newest stream claims it; finish()/abort() release it. */
export function claimLiveRetry(owner: ActiveChatController | null, run: () => void): void {
  turnState.liveRetryOwner = owner ? { owner, run } : null;
}

export function retryLiveTurn(messageId?: string | null): boolean {
  const owner = turnState.liveRetryOwner;
  if (!owner) return false;
  // Streaming controllers expose identity through their public accessor.
  // Restored/legacy owners can still supply a clientId field.
  const ownerId =
    typeof owner.owner.getClientId === 'function'
      ? owner.owner.getClientId()
      : owner.owner.clientId;
  if (messageId && String(ownerId || '') !== String(messageId)) return false;
  try {
    owner.run();
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: chat/liveTurn.ts');
    /* the retry handler threw — the turn is unchanged */
  }
  return true;
}

/** Preserve the visible error-row offset before React's Retry button takes focus. */
export function captureLiveRetryViewport(messageId: string): void {
  if (!messageId || typeof document === 'undefined') return;
  const list = transcriptHost();
  if (list) streamRetryViewport.captureViewport(list, messageId);
}

const recoveredRetries = new Map<string, () => void>();

/** Register the one-shot action for a server-restored interrupted response. */
export function registerRecoveredTurnRetry(messageId: string, action: () => void): void {
  recoveredRetries.delete(messageId);
  recoveredRetries.set(messageId, action);
  while (recoveredRetries.size > 16) {
    const oldest = recoveredRetries.keys().next().value;
    if (oldest === undefined) break;
    recoveredRetries.delete(oldest);
  }
}

/** Run a restored response's recovery action from its React-owned status row. */
export function retryRecoveredTurn(messageId: string): boolean {
  const action = recoveredRetries.get(messageId);
  if (!action) return false;
  recoveredRetries.delete(messageId);
  try {
    action();
  } catch (error) {
    reportEmptyCatch(error, 'chat/liveTurn.retryRecoveredTurn');
  }
  return true;
}

/* Retry on a failed search row re-issues the query
   through the streaming closure that owns the prompt (`onSearchRetry`). */
export function claimLiveSearchRetry(
  handler: ((query: string, detail?: unknown) => void) | null,
): void {
  turnState.liveSearchRetry = typeof handler === 'function' ? handler : null;
}

/* One-shot wiring guard: the document-level tool-retry listener must only
   be registered once. */
export function installLiveTurnRetryListener(): void {
  if (typeof document !== 'undefined' && !turnState.toolRetryWired) {
    turnState.toolRetryWired = true;
    document.addEventListener('tool-retry', (ev: Event) => {
      const detail = ((ev as CustomEvent<ToolRetryDetail>).detail || {}) as ToolRetryDetail;
      /* share.js / history replay install their own handler for the same event. */
      const handler = turnState.liveSearchRetry;
      if (typeof handler !== 'function') return;
      /* pass the whole detail so repair prompts
         (viz-failure "Fix with AI") reach the handler alongside the
         legacy `query` field. */
      try {
        handler(detail.query || '', detail);
      } catch (error) {
        reportEmptyCatch(error, 'empty catch: chat/liveTurn.ts');
        /* a failed retry is just a missed click */
      }
    });
  }
}
