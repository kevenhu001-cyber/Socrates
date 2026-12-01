/* session/serverCache.ts — centralized server session list cache.
 * extracted from legacy entry module-level vars to enable safe loader/recents
 * extraction. Single mutable container shared by app entry and new modules.
 * Preserves the window.SERVER_SESSIONS getter/setter contract (capSessions
 * on set) and the read-only window.SERVER_SESSIONS_FETCH_FAILED getter.
 * Zero-behavior-change.
 */
import { capSessions, type SessionRow } from './store.ts';

export interface ServerCache {
  sessions: SessionRow[];
  fetchFailed: boolean;
}

export const serverCache: ServerCache = {
  sessions: [],
  fetchFailed: false,
};

try {
  Object.defineProperty(window, 'SERVER_SESSIONS', {
    configurable: true,
    get: function () {
      return serverCache.sessions;
    },
    set: function (v) {
      serverCache.sessions = capSessions(v);
    },
  });
  Object.defineProperty(window, 'SERVER_SESSIONS_FETCH_FAILED', {
    configurable: true,
    get: function () {
      return serverCache.fetchFailed;
    },
  });
} catch {
  /* empty-catch: intentional — property redefinition can fail in tests */
}
