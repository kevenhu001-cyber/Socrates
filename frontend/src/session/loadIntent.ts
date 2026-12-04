import { saveState } from './saveState';

let revision = 0;

/** A page choice or fresh chat supersedes a pending restore, even while its
 * lazy runtime is still importing. Do not cancel completed session maintenance. */
export function cancelSessionLoadIntent(): void {
  ++revision;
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
