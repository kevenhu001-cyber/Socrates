/**
 * Who is signed in, and whether the post-login grace window is still open.
 *
 * These accessors used to live in `app/lifecycle/index.ts`. Sixteen modules that
 * only need to read the signed-in user had to import that entrypoint, and the
 * entrypoint imports auth, session, store and chat, so each of them joined one
 * 134-module import cycle. Identity is auth state, so it lives here instead: the
 * only dependencies are a contract type and the error reporter, which is what
 * makes this module safe to import from anywhere.
 */
import type { User } from '@socrates/contracts';
import { reportSwallow } from '../util/reportSwallow.ts';

export type UserRecord =
  | (Partial<User> & {
      subscriptionEnd?: string | null;
      verifiedAt?: string | null;
      createdAt?: string | null;
      customInstructions?: unknown;
    })
  | null
  | undefined;

interface CurrentUserWindow extends Window {
  CURRENT_USER?: UserRecord;
}

let _currentUser: UserRecord = null;

export function getCurrentUser(): UserRecord {
  if (_currentUser !== null && _currentUser !== undefined) return _currentUser;
  if (typeof window !== 'undefined') {
    const win = window as CurrentUserWindow;
    return win.CURRENT_USER ?? null;
  }
  return null;
}

/* Cross-module CURRENT_USER — single source is window.CURRENT_USER (mirrored
   below); no module-local copy so readers never drift. */
try {
  if (typeof window !== 'undefined') {
    const win = window as CurrentUserWindow;
    if (win.CURRENT_USER === undefined) win.CURRENT_USER = null;
  }
} catch (e) {
  reportSwallow(e, 'auth/sessionIdentity.mirror');
}

export function setCurrentUser(user: UserRecord) {
  _currentUser = user;
  try {
    if (typeof window !== 'undefined') {
      (window as CurrentUserWindow).CURRENT_USER = user;
    }
  } catch (e) {
    reportSwallow(e, 'auth/sessionIdentity.setCurrentUser');
  }
}

/* Post-auth grace window: an unauthorized response just after sign-in is a
   session-cookie race, not an expiry. */
let _lastAuthSuccessAt = 0;
const AUTH_GRACE_MS = 3000;

export function markAuthSuccess() {
  _lastAuthSuccessAt = Date.now();
}

export function isInAuthGraceWindow() {
  return Date.now() - _lastAuthSuccessAt < AUTH_GRACE_MS;
}
