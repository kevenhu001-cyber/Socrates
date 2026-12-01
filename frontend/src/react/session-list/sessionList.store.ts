import { useBridge, useBridgeSelector } from '../../store/index.ts';
import { sessionListState, setCurrentSessionId } from '../../session/sessionListState';
import type { SessionItem, SessionListSnapshot } from '../../session/sessionListState';

export { setCurrentSessionId };

export function getSessionListSnapshot(): SessionListSnapshot {
  return sessionListState.getSnapshot();
}

export function subscribeToSessionList(listener: () => void): () => void {
  return sessionListState.subscribe(listener);
}

export function useSessionListSnapshot(): SessionListSnapshot {
  return useBridge(sessionListState);
}

export function useSessions(): ReadonlyArray<SessionItem> {
  return useBridgeSelector(sessionListState, (snapshot) => snapshot.sessions);
}

export function useCurrentSessionId(): string | null {
  return useBridgeSelector(sessionListState, (snapshot) => snapshot.currentSessionId);
}

/* Canonical relative-time formatter lives in session/recentsModel.ts so the
   sidebar list and the mistake book share one output contract. */
export { formatRelativeTime } from '../../session/recentsModel';

export function useSessionListSearchQuery(): string {
  return useBridgeSelector(sessionListState, (snapshot) => snapshot.searchQuery);
}
