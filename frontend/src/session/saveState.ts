/* session/saveState.ts — centralized mutable save/load coordination state.
 * extracted from legacy entry module-level vars to enable safe persistence
 * extraction. Single mutable object shared by app entry and new modules.
 * Zero-behavior-change: same initial values.
 */
import { createDeletedSessionGuard, type DeletedSessionGuard } from './store.ts';

import type { SessionPostPayload } from './persistence.ts';

/* tombstone set for deleted session ids. Shared by
   persistence (the writer refuses to POST tombstoned ids) and deletion
   (actuallyDeleteSession sets, refresh clears). Centralized here so
   extracted modules share one instance. */
export const deletedSessionGuard: DeletedSessionGuard = createDeletedSessionGuard();

export function rememberDeletedSession(id: string | null | undefined): void {
  deletedSessionGuard.remember(id);
}
export function forgetDeletedSession(id: string | null | undefined): void {
  deletedSessionGuard.forget(id);
}

export interface SaveState {
  saveInFlight: Promise<unknown> | null;
  /** Latest captured snapshot per conversation, in first-enqueued order.
   * A different session can never overwrite an unsent save. */
  pendingSnapshots: Map<string, SessionPostPayload>;
  /** Invalidates write callbacks when the authenticated account changes. */
  ownerRevision: number;
  loadingSession: boolean;
  loadSessionId: string | null;
  /* Abort handle for the in-flight detail fetch; loadSession() aborts the
     previous one before starting the next so a fast switch does not leave
     two multi-megabyte JSON parses racing. */
  loadAbortCtl: AbortController | null;
}

export const saveState: SaveState = {
  saveInFlight: null,
  pendingSnapshots: new Map(),
  ownerRevision: 0,
  loadingSession: false,
  loadSessionId: null,
  loadAbortCtl: null,
};

/** Prevent deferred or late writes from a previous account. */
export function clearSessionSaveQueue(): void {
  saveState.ownerRevision += 1;
  saveState.pendingSnapshots.clear();
  saveState.saveInFlight = null;
}
