import { saveState } from './saveState';
import { showSessionLoadFeedback } from './sessionLoadFeedback';

let revision = 0;
let pendingIntent: AbortController | null = null;

/** A page choice or fresh chat supersedes a pending restore, even while its
 * lazy runtime is still importing. Do not cancel completed session maintenance. */
export function cancelSessionLoadIntent(): void {
  ++revision;
  pendingIntent?.abort();
  pendingIntent = null;
  if (!saveState.loadingSession) return;
  saveState.loadAbortCtl?.abort();
  saveState.loadingSession = false;
  saveState.loadSessionId = null;
}

export function beginSessionLoadIntent(): () => boolean {
  cancelSessionLoadIntent();
  const current = revision;
  return () => current === revision;
}

/** Own the visible feedback from the click, including a cold runtime import,
 * network fetch and renderer preparation. A replaced intent cannot finish
 * the newer one's indicator. */
export async function runSessionLoadIntent(
  work: (isCurrent: () => boolean) => Promise<void>,
): Promise<void> {
  const isCurrent = beginSessionLoadIntent();
  const controller = new AbortController();
  pendingIntent = controller;
  const finish = showSessionLoadFeedback(controller.signal);
  try {
    await work(isCurrent);
  } finally {
    finish();
    if (pendingIntent === controller) pendingIntent = null;
  }
}

export function hasPendingSessionLoadIntent(): boolean {
  return pendingIntent !== null || saveState.loadingSession;
}
