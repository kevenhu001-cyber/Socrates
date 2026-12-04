/* app/lifecycle/index.ts — application lifecycle entrypoint.
 * Incognito, auth expiry and sign-out live here; reset, user-scoped cleanup,
 * and Chat/Tutor transitions are delegated to focused modules below.
 * Render/list surfaces still owned by the legacy shell resolve via window.*.
 */
import { shellHost } from '../../ui/shellHosts.ts';
import { resetDomains } from '../../store/index.ts';
import { turnState } from '../../chat/turn/state.ts';
import { saveState } from '../../session/saveState.ts';
import { apiFetch } from '../../util/api/index.ts';
import { requestClerkSignOut } from '../../auth/clerkSession.ts';
import { showGate, showAuthSignin } from '../../auth/index.ts';
import { showToast } from '../../ui/toast.js';
import { startNewComposerSession } from '../../react/composer-input/lifecycle.ts';
import { publishReactChatRuntime } from '../../ui/chatRuntimePublisher';
import { resetShareToken } from '../../share/share.ts';
import { saveCurrentSession } from '../../session/persistence.ts';
import { publishSidebarChrome } from '../../state/profile.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { isIncognitoOn, setIncognitoOn } from './incognitoState.ts';
import { resetApp } from './reset.ts';
import { clearPerUserClientState } from './clientState.ts';
import { clearUserMemories, getUserMemories } from './userMemory.ts';
import { translateLifecycleText as _t } from './translate.ts';
import { toggleAppMode } from './mode.ts';

export { resetApp, clearPerUserClientState, clearUserMemories, getUserMemories, toggleAppMode };

export type UserRecord =
  | (Partial<import('@socrates/contracts').User> & {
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

/* Incognito state is shared with the session-save and research guards. */

/* Cross-module CURRENT_USER — single source is window.CURRENT_USER (mirrored
   below); no module-local copy so readers never drift. */
try {
  if (typeof window !== 'undefined') {
    const win = window as CurrentUserWindow;
    if (win.CURRENT_USER === undefined) win.CURRENT_USER = null;
  }
} catch (e) {
  reportSwallow(e, 'app/lifecycle.currentUserMirror');
}

/* Post-auth grace window (see isInAuthGraceWindow). */
let _lastAuthSuccessAt = 0;
const AUTH_GRACE_MS = 3000;

/* Explicit "new chat" entry points (sidebar compose button, nav item,
   mobile top bar, ⌘⇧O). The current conversation is persisted to Recents
   automatically, so asking "start a new session?" there is pure friction:
   switch immediately. The confirm is kept only where work would be lost —
   a reply that is still streaming, or an exam in progress. */
export function startNewChat() {
  return startNewComposerSession(resetApp);
}

export function syncIncognitoBtn() {
  const on = isIncognitoOn();
  try {
    document.body.setAttribute('data-incognito', on ? 'true' : 'false');
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.syncIncognitoBtn');
  }
}

let _incognitoToggleInFlight = false;

export async function toggleIncognito() {
  if (_incognitoToggleInFlight) return;
  _incognitoToggleInFlight = true;
  try {
    const leaving = isIncognitoOn();
    /* Leaving incognito resets while the flag is still on so the temporary
       chat is discarded; entering resets first so any prior real session is
       saved before the flag flips. Abort if reset confirmation was cancelled. */
    const didReset = await resetApp();
    if (!didReset) return;
    setIncognitoOn(!leaving);
    syncIncognitoBtn();
    if (typeof showToast === 'function') {
      showToast(_t(leaving ? 'incognito.off' : 'incognito.on'));
    }
  } finally {
    _incognitoToggleInFlight = false;
  }
}

export function setCurrentUser(user: UserRecord) {
  _currentUser = user;
  try {
    if (typeof window !== 'undefined') {
      (window as CurrentUserWindow).CURRENT_USER = user;
    }
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.setCurrentUser');
  }
}

export function markAuthSuccess() {
  _lastAuthSuccessAt = Date.now();
}

export function isInAuthGraceWindow() {
  return Date.now() - _lastAuthSuccessAt < AUTH_GRACE_MS;
}

export function handleAuthExpired(cause: unknown) {
  console.log('[auth] handleAuthExpired called, cause=' + (cause ? String(cause) : 'apiFetch-401'));
  try {
    /* same per-user cache wipe as signOut().
       A 401 may fire mid-session while the user is still on the
       screen; without clearing cached user memories / geo info, the
       signin-gate UI would briefly show the previous user's
       memories in any subsequent system-context preview, and
       turnState.pendingChatContent could replay a draft image after the
       user signs back in. */
    try {
      clearUserMemories();
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.handleAuthExpired.clearMemories');
    }
    try {
      turnState.pendingChatContent = null;
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.handleAuthExpired.clearPendingChat');
    }
    /* same comprehensive wipe as signOut(). A
       401 may fire mid-session; without clearing serverCache.sessions /
       providerConfig / _cmdKIndex, the sign-in gate's flash of
       stale sidebar or provider selection could briefly show the
       previous user's sessions before the next signin's fetch
       resolves. */
    clearPerUserClientState();
    clearCurrentUserMirror();
    /* reset state so React components
       reading from state don't see the previous user's data after
       the gate shows. Without this, state.session, sessionBridge.getSnapshot().messages,
       sessionBridge.getSnapshot().topic etc. remain dirty until the next session load,
       and any React subscription that fires between the gate and
       the next user's first fetch could briefly render stale data. */
    resetDomains();
    turnState.chatStreaming = false;
    turnState.chatStopMode = false;
    publishReactChatRuntime({ type: 'state-synced', reason: 'auth-expired' });
    /* Abort any active SSE chat stream so in-flight requests don't
        complete after the user has been sent to the auth gate and
        trigger further state mutations. */
    try {
      if (turnState.activeChatCtl) {
        turnState.activeChatCtl.abort();
        turnState.activeChatCtl = null;
      }
      if (turnState.activeChatAbort) {
        turnState.activeChatAbort('session-expired');
        turnState.activeChatAbort = null;
      }
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.handleAuthExpired.abortActive');
    }
    /* Show the gate; the existing showGate() handles UI swap. */
    if (typeof showGate === 'function') {
      showGate();
    }
    if (typeof showAuthSignin === 'function') {
      showAuthSignin();
    }
    /* Inject a one-line hint above the sign-in form. We look for
       an existing auth banner element; if absent, we create a
       transient notice. */
    setTimeout(function () {
      let banner = shellHost('authExpiredBanner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'authExpiredBanner';
        banner.className = 'auth-expired-banner';
        banner.textContent = _t('auth.sessionExpired');
        const gate = shellHost('authGate');
        if (gate) {
          gate.insertBefore(banner, gate.firstChild);
        }
      }
    }, 0);
  } catch (e) {
    /* handleAuthExpired failed */ reportSwallow(e, 'app/lifecycle.handleAuthExpired.outer');
  }
}

function clearLocalCookies(host: string): void {
  document.cookie.split(';').forEach(function (c) {
    const eq = c.indexOf('='),
      name = eq > -1 ? c.substring(0, eq).trim() : c.trim();
    if (!name) return;
    document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + host;
  });
}

function clearCurrentUserMirror(): void {
  _currentUser = null;
  try {
    if (typeof window !== 'undefined') {
      (window as CurrentUserWindow).CURRENT_USER = null;
    }
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.clearCurrentUserMirror');
  }
}

export async function signOut() {
  requestClerkSignOut();
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.signOut.apiLogout');
  }
  /* Clear browser cookies on the current domain. The server already
   * cleared both the host-only and .topodrive.top variants of `sid`
   * and `csrf`, but belt-and-braces: also expire the host-only copy
   * locally so a re-login on the same subdomain doesn't see a
   * stale value. We use the bare hostname (no leading dot) for the
   * host-only match and skip the parent-domain variant — the
   * server's Set-Cookie with Domain=.topodrive.top will already
   * overwrite it on the next login. */
  clearLocalCookies(location.hostname);
  /* Re-fetch the CSRF token cookie so subsequent auth POSTs succeed. */
  try {
    await fetch('/api/v2/auth/csrf-token', { credentials: 'include' });
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.signOut.csrfRefresh');
  }
  /* drain any in-flight save first, so the
     subsequent saveCurrentSession doesn't cascade into a stale
     saveState.saveDirty chain. */
  if (saveState.saveInFlight) {
    try {
      await saveState.saveInFlight;
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.signOut.drainInFlight1');
    }
  }
  /* save the current session BEFORE clearing
     any caches or state. Previously (Bug 1&2), clearPerUserClientState
     + CURRENT_USER=null + resetState ran before resetApp's internal
     saveCurrentSession(), causing doSave() to bail because CURRENT_USER
     was null and sessionBridge.getSnapshot().topic was empty — the active session was
     silently lost on every sign-out. */
  saveCurrentSession();
  if (saveState.saveInFlight) {
    try {
      await saveState.saveInFlight;
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.signOut.drainInFlight2');
    }
  }
  /* wipe every per-user cache so the next user on
      this browser starts from a clean slate. Clears cached user memories /
      geo info / turnState.pendingChatContent (in-memory) AND the full module-
      level set (serverCache.sessions, providerConfig, _cmdKIndex, …)
      plus localStorage entries that survive sign-out. */
  clearPerUserClientState();
  clearCurrentUserMirror();
  /* Reset state. */
  resetDomains();
  /* Abort any active chat stream — resetApp() isn't called from
     signOut (to avoid its "Start a new session?" confirm dialog), so
     we inline the essential stream teardown here. */
  if (turnState.activeChatAbort) {
    try {
      turnState.activeChatAbort('signout');
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.signOut.abortActive');
    }
  }
  if (turnState.activeChatCtl) {
    try {
      turnState.activeChatCtl.abort();
    } catch (e) {
      reportSwallow(e, 'app/lifecycle.signOut.abortTurnState');
    }
  }
  turnState.activeChatCtl = null;
  turnState.activeChatAbort = null;
  turnState.chatStreaming = false;
  turnState.chatStopMode = false;
  resetShareToken();
  try {
    turnState.pendingChatContent = null;
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.signOut.clearPendingChat');
  }
  try {
    turnState.pendingAttachments = null;
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.signOut.clearPendingAttachments');
  }
  try {
    localStorage.removeItem('socrates-recents-filter');
  } catch (e) {
    reportSwallow(e, 'app/lifecycle.signOut.clearRecentsFilter', 'expected');
  }
  showGate();
  publishSidebarChrome();
}
