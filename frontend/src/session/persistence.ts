import { readCsrfCookie } from '../util/api/csrfCookie.ts';
/* session/persistence.ts — extracted from legacy entry.
 * Session save pipeline (requestSave/doSave) + unload keepalive wiring.
 * Zero-behavior-change lift. app-local list/stats surfaces
 * (renderRecents, the recents reconciler) resolve via window.* at call time.
 * a save no longer awaits a full 200-row list refresh — it
 * patches its own row and asks for a throttled reconcile. See
 * session/recentsReconcile.ts.
 */
import { dispatchSession, kbStore, sessionStore } from '../store/index.ts';
import { isIncognitoOn } from '../app/lifecycle/incognitoState.ts';
import { buildSessionPostMessages, type SessionPostMessage } from './sessionMessagePayload.ts';
import { saveState, deletedSessionGuard } from './saveState.ts';
import { generateId } from '../util/ids.ts';
import { pushChatIdToURL } from './store.ts';
import { serverCache } from './serverCache.ts';
import { flushRecentsReconcile, scheduleRecentsReconcile } from './recents.ts';
import { patchSessionRow, type SavedSession } from './recentsReconcile.ts';
import {
  buildDeltaPayload,
  commitSynced,
  createFingerprintCache,
  seedSynced,
  stateFingerprint,
  type MessageLike,
} from './saveDelta.ts';
import { generateSessionTitle } from '../chat/sessionTitle.ts';
import { markCmdKIndexDirty } from '../cmdk/cmdK.ts';
import { toggleShareBtn } from '../share/share.ts';
import { getCurrentUser } from '../auth/sessionIdentity.ts';
import { showToast } from '../ui/toast.js';
import { apiFetch } from '../util/api/index.ts';
import { detailCache } from './detailCache.ts';
import { appMode } from '../config/providers.ts';
import { t } from '../i18n/index.ts';
import { renderRecents } from './recentsView';
import { reportSwallow } from '../util/reportSwallow.ts';

/** The full POST /api/sessions body captured from the store. */
export interface SessionPostPayload {
  id: string;
  topic: string;
  title: string;
  pinned: boolean;
  domain: string;
  projectId: string | null;
  assistantId: string | null;
  mode: string;
  messages: SessionPostMessage[];
  kbNodes: unknown[];
  mistakes: unknown[];
  currentNode: number;
  totalQ: number;
  phase: string;
  teachingStage: string;
  currentExampleIdx: number;
  practiceAttempts: number;
  practicePhase: string;
  teachingPlan: unknown;
  boundariesHistory: unknown[];
  mistakeFilter: string;
  branchedFrom: unknown;
  updatedAt: number;
  [key: string]: unknown;
}

type SessionTeachingProgress = Pick<
  SessionPostPayload,
  'teachingStage' | 'currentExampleIdx' | 'practiceAttempts' | 'practicePhase' | 'teachingPlan'
>;

type SessionSidebarState = Pick<
  SessionPostPayload,
  'boundariesHistory' | 'mistakeFilter' | 'branchedFrom'
>;

function captureTeachingProgress(): SessionTeachingProgress {
  return {
    teachingStage: (sessionStore.getState().teachingStage as string) || 'motivate',
    currentExampleIdx: (sessionStore.getState().currentExampleIdx as number) || 0,
    practiceAttempts: (sessionStore.getState().practiceAttempts as number) || 0,
    practicePhase: (sessionStore.getState().practicePhase as string) || 'foundation',
    teachingPlan: sessionStore.getState().teachingPlan || null,
  };
}

function captureSessionSidebarState(): SessionSidebarState {
  return {
    boundariesHistory: (kbStore.getState().boundariesHistory as unknown[]) || [],
    mistakeFilter: (kbStore.getState().mistakeFilter as string) || 'all',
    branchedFrom: sessionStore.getState().branchedFrom || null,
  };
}

/** The POST /api/sessions response fields the save pipeline reads. */
interface SaveResponse {
  id?: string;
  [key: string]: unknown;
}

function _t(key: string, fallback?: string): string {
  try {
    if (typeof window !== 'undefined' && typeof window.t === 'function') {
      const v = window.t(key);
      if (v && v !== key) return v;
    }
    const val = t(key);
    if (val && val !== key) return val;
  } catch {
    /* empty-catch: intentional — translation is best-effort */
  }
  return fallback ?? key;
}
/* keep the Recents list in step with the server after a
   save without re-reading all 200 rows. */
function _applySavedRow(
  saved: SavedSession | null | undefined,
  payload: SessionPostPayload,
  sentId: string,
): void {
  if (!saved?.id) return;
  try {
    serverCache.sessions = patchSessionRow(serverCache.sessions, saved, payload, sentId);
  } catch {
    /* empty-catch: intentional — the reconcile will fix the row */
  }
}
function _renderRecents(): void {
  try {
    renderRecents();
  } catch {
    /* empty-catch: intentional — rendering is best-effort */
  }
}

function commitAcknowledgedSave(
  response: SaveResponse | null | undefined,
  capturedSessionId: string,
  originalSessionId: string,
  sentMessages: SessionPostMessage[],
): void {
  /* Only acknowledged rows advance the watermark; any earlier failure
     leaves them eligible for the next save attempt. */
  commitSynced(_syncedFor(capturedSessionId), sentMessages, _fingerprints);
  if (response?.id && response.id !== originalSessionId) {
    _rekeySynced(capturedSessionId, response.id);
  }

  /* Fold exactly the acknowledged delta into both old and adopted ids. */
  const cachedId = response?.id || capturedSessionId;
  detailCache.foldSave(cachedId, response, sentMessages as MessageLike[]);
  if (response?.id && response.id !== capturedSessionId) {
    detailCache.foldSave(capturedSessionId, response, sentMessages as MessageLike[]);
  }

  if (response?.id && response.id !== originalSessionId) {
    const pending = saveState.pendingSnapshots.get(originalSessionId);
    if (pending) {
      saveState.pendingSnapshots.delete(originalSessionId);
      saveState.pendingSnapshots.set(response.id, { ...pending, id: response.id });
    }
  }
}

function publishAcknowledgedSave(
  response: SaveResponse | null | undefined,
  payload: SessionPostPayload,
  capturedSessionId: string,
  originalSessionId: string,
): void {
  _applySavedRow(response as SavedSession, payload, originalSessionId);
  if (deletedSessionGuard.has(capturedSessionId)) flushRecentsReconcile();
  else scheduleRecentsReconcile();

  /* A late response belongs to the captured session, so it may only adopt
     the server id while that session is still active. */
  if (
    sessionStore.getState().currentSessionId === capturedSessionId &&
    response?.id &&
    response.id !== originalSessionId
  ) {
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: response.id });
    pushChatIdToURL(response.id);
  }

  /* Clear server streaming markers after the durable save. */
  const targetSid = response?.id || capturedSessionId;
  if (targetSid) {
    apiFetch('/api/sessions/' + encodeURIComponent(targetSid), {
      method: 'PATCH',
      body: { streamingText: null, streamingReasoning: null },
    }).catch(function () {
      /* empty-catch: intentional — clearing the partial marker is best-effort */
    });
  }
  _renderRecents();
}

function _appMode(): string {
  return appMode;
}

/* a streamed answer's completion used to run the
   whole save (capture + per-row normalize + delta fingerprint + ~1 MB
   stringify + title kick-off) inside the same task that published the
   settled turn, so the final frame could not paint until the save was done:
   the answer visibly froze for a beat at the end of every turn. The finish
   path now asks for the save right AFTER the settled frame paints.

   Only an already-identified session defers; a brand-new chat saves
   synchronously because its first save mints the session id and must stay
   in lock-step with any other save in the same tick (), and its
   payload is tiny anyway. Every path that would otherwise lose the parked
   save flushes it first: a session switch (beginSessionLoad), the new-chat
   reset (saveSessionBeforeReset), and page teardown (the unload beacon). */
interface DeferredFinishSave {
  sessionId: string;
  ownerRevision: number;
  cancel: () => void;
}

let _deferredFinishSave: DeferredFinishSave | null = null;

/** Run a save parked by saveCurrentSessionAfterPaint now.
 *  saveCurrentSession captures one self-consistent snapshot of whatever
 *  session is current (and keeps its own load/delete/incognito guards), so
 *  even if the id moved meanwhile (server id adoption) nothing is mixed. */
export function flushDeferredSessionSave(): void {
  const pending = _deferredFinishSave;
  if (!pending) return;
  _deferredFinishSave = null;
  pending.cancel();
  if (
    pending.sessionId === sessionStore.getState().currentSessionId &&
    pending.ownerRevision === saveState.ownerRevision
  )
    saveCurrentSession();
}

/** Save the current session once the next frame has painted. */
export function saveCurrentSessionAfterPaint(): void {
  const sessionId = sessionStore.getState().currentSessionId as string | null;
  const canDefer =
    Boolean(sessionId) &&
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function' &&
    typeof document !== 'undefined' &&
    document.visibilityState !== 'hidden';
  if (!canDefer || !sessionId) {
    saveCurrentSession();
    return;
  }
  if (_deferredFinishSave) {
    if (_deferredFinishSave.sessionId === sessionId) return;
    flushDeferredSessionSave();
  }
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /* rAF is throttled in background tabs; the fallback keeps the save bounded. */
  const fallback = setTimeout(flushDeferredSessionSave, 250);
  frame = window.requestAnimationFrame(() => {
    frame = 0;
    timer = setTimeout(flushDeferredSessionSave, 0);
  });
  _deferredFinishSave = {
    sessionId,
    ownerRevision: saveState.ownerRevision,
    cancel: () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
      clearTimeout(fallback);
    },
  };
}

/** Capture exactly once, while the session still owns its messages. */
function captureForSave(): SessionPostPayload | null {
  const session = sessionStore.getState();
  if (isIncognitoOn() || !session.topic || !getCurrentUser() || saveState.loadingSession)
    return null;
  if (deletedSessionGuard.has(session.currentSessionId)) return null;
  const payload = captureSessionPayload();
  // Mint the ID before another capture can occur, even with a different
  // conversation's POST in flight.
  if (!session.currentSessionId) {
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: payload.id });
    toggleShareBtn();
  }
  generateSessionTitle();
  payload.title = sessionStore.getState().sessionTitle || payload.title;
  archiveMistakesFor(payload);
  markCmdKIndexDirty();
  return payload;
}

function enqueueCurrentSave(): boolean {
  const payload = captureForSave();
  if (!payload) return false;
  saveState.pendingSnapshots.set(payload.id, payload);
  return true;
}

export function saveCurrentSession(): Promise<unknown> | null {
  if (!enqueueCurrentSave()) return null;
  return startNextSave();
}

/** Capture before resetting the transcript; defer only the network work.
 * Store the capture immediately so an older timer cannot overwrite a
 * newer save and pagehide can see all pending conversations. */
export function saveSessionBeforeReset(): Promise<unknown> | null {
  flushDeferredSessionSave();
  if (!enqueueCurrentSave()) return null;
  if (saveState.saveInFlight) return saveState.saveInFlight;
  const ownerRevision = saveState.ownerRevision;
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(ownerRevision === saveState.ownerRevision ? startNextSave() : null);
    }, 0);
  });
}

/** Destructive session operations and sign-out must wait for every
 * queued POST, not just the promise that happened to be in flight. */
export async function drainSessionSaves(): Promise<void> {
  flushDeferredSessionSave();
  for (let pending = startNextSave(); pending; pending = startNextSave()) {
    await pending;
  }
}

function archiveMistakesFor(payload: SessionPostPayload): void {
  void import('../tutor/mistakeArchive.ts')
    .then(({ archiveSessionMistakes }) =>
      archiveSessionMistakes(payload.id, payload.title || payload.topic || '', payload.mistakes),
    )
    .catch((error) => reportSwallow(error, 'session/persistence.archiveMistakes'));
}

/* Snapshot the active session into a POST payload without touching state. */
function captureSessionPayload(): SessionPostPayload {
  const now = Date.now();
  /* P1.1 — read from the authoritative session message list, NOT
     from the live DOM. The DOM may still hold a half-rendered
     streaming bubble (text content only, no KaTeX), and reading
     partial innerHTML was a known source of "messages got mangled"
     reports on reload. We render once at finish() time and store
     both rawText and html.

     EXCLUDE messages whose `type` is "streaming"
     (the in-progress placeholder that addStreamingMessage pushes into
     the session message list). If we save while a stream is in flight, the
     placeholder gets committed to the messages table with an empty /
     partial rawText. The server now upserts by clientId (sessions.js
     onConflictDoUpdate, NOTE-P01-05: this replaced the old insert-only
     path), so a later finish() save CAN overwrite the placeholder, but
     persisting half-rendered content is still wrong: a reload between
     the streaming save and the finish() save would surface a truncated
     reply, and it churns needless writes. Filtering streaming
     placeholders here is the root fix; they are only persisted after
     finish() flips type to "assistant". */
  const messages = buildSessionPostMessages(sessionStore.getState().messages);
  const sessionId = (sessionStore.getState().currentSessionId as string) || generateId();
  const payload: SessionPostPayload = {
    id: sessionId,
    topic: sessionStore.getState().topic as string,
    title: (sessionStore.getState().sessionTitle || sessionStore.getState().topic) as string,
    pinned: !!serverCache.sessions.find((row) => row.id === sessionId)?.pinned,
    domain: (sessionStore.getState().domain || sessionStore.getState().topic) as string,
    projectId: (sessionStore.getState().currentProjectId as string) || null,
    assistantId: sessionStorage.getItem('socrates-active-assistant') || null,
    mode: _appMode(),
    messages: messages,
    kbNodes: kbStore.getState().kbNodes as unknown[],
    mistakes: (kbStore.getState().mistakes as unknown[]) || [],
    currentNode: kbStore.getState().currentNode as number,
    totalQ: sessionStore.getState().totalQ as number,
    phase: sessionStore.getState().phase as string,
    /* Task 2.4 — persist the teaching-stage state machine so a
       reloaded session resumes at the right stage. The backend
       sessions.js uses .passthrough() so these extra fields are
       accepted without schema changes. */
    ...captureTeachingProgress(),
    /* v3.0 design — knowledge boundary history (snapshots) and
       mistake filter are also persisted so the sidebar state
       survives reloads. */
    ...captureSessionSidebarState(),
    /* P1.1 — persist branchedFrom metadata so a reloaded session
       shows "Branched from ..." in the sidebar. */
    updatedAt: now,
  };
  return payload;
}

/** The last submitted signature suppresses content-identical saves.
 * Failures clear it, and the account revision scopes it to its owner. */
const _lastPosted: { id: string | null; sig: string | null; ownerRevision: number } = {
  id: null,
  sig: null,
  ownerRevision: -1,
};
interface SessionSaveAttempt {
  sessionId: string;
  failure?: { error: unknown };
}

const saveAttempts = new WeakMap<Promise<unknown>, SessionSaveAttempt>();

/* reduce each save to the rows the server is not
 * already known to hold. The pure delta/fingerprint logic lives in
 * session/saveDelta.ts so it can be unit-tested without the DOM globals
 * this module installs at import time; see that file for why deletions
 * do not travel through the save payload.

 * The watermark is per session: clientId -> fingerprint of the last body
 * the server ACKNOWLEDGED. It advances only inside the POST's success
 * path (commitSynced), so a failed save re-sends the same rows next time
 * instead of dropping them. */
const _syncedBySession = new Map<string, Map<string, string>>();
let syncedOwner = -1;
const _SYNCED_SESSION_CAP = 8;
const _fingerprints = createFingerprintCache();

function _syncedFor(sessionId: string | null | undefined): Map<string, string> {
  if (syncedOwner !== saveState.ownerRevision) {
    _syncedBySession.clear();
    syncedOwner = saveState.ownerRevision;
  }
  const key = sessionId ?? '';
  let got = _syncedBySession.get(key);
  if (!got) {
    got = new Map<string, string>();
    _syncedBySession.set(key, got);
    /* Bounded: an active user cycles through a handful of sessions, and
       every entry here holds one string per message. */
    while (_syncedBySession.size > _SYNCED_SESSION_CAP) {
      const oldest = _syncedBySession.keys().next().value;
      if (oldest === undefined || oldest === key) break;
      _syncedBySession.delete(oldest);
    }
  }
  return got;
}

/* Seed the watermark from a freshly loaded session so the first save
   after a switch is a delta rather than a full re-upload. Without this
   the delta would only ever help mid-conversation. Called by
   session/loader.ts right after the messages land in state. */
export function seedSyncedMessages(sessionId: string | null | undefined, messages: unknown): void {
  if (!sessionId) return;
  seedSynced(_syncedFor(sessionId), messages, _fingerprints);
}

/* R7 phase 2 — an older history page arrives straight from the server, so
   its rows are already held there. Add them to the watermark without
   clearing it (seedSyncedMessages replaces the whole map), or the next save
   would re-upload every page the reader scrolled through. */
export function markMessagesSynced(sessionId: string | null | undefined, messages: unknown): void {
  if (!sessionId) return;
  commitSynced(_syncedFor(sessionId), messages, _fingerprints);
}

/* Keep the watermark when a brand-new session is adopted under a
   server-minted UUID, so the next save is still a delta. */
function _rekeySynced(fromId: string | null | undefined, toId: string | null | undefined): void {
  if (!fromId || !toId || fromId === toId) return;
  const got = _syncedBySession.get(fromId);
  if (!got) return;
  _syncedBySession.set(toId, got);
  _syncedBySession.delete(fromId);
}

function payloadSignature(payload: SessionPostPayload): string {
  const msgs = Array.isArray(payload.messages) ? payload.messages : [];
  let parts = '';
  for (const msg of msgs) {
    /* this used to be
     *   clientId + ':' + html.length + ':' + rawText.length
     * i.e. a LENGTH-ONLY comparison. A message rewritten to a different
     * text of the same length produced an identical signature, so the
     * "skip an identical re-save" short-circuit below silently dropped
     * the edit. Reuse the same memoised content fingerprint the delta
     * uses, so an unchanged message still costs one pointer compare. */
    parts += _fingerprints.of(msg || {}) + ';';
  }
  // All fields except the volatile timestamp and separately fingerprinted
  // message rows must participate, including metadata-only tutor edits.
  return parts + stateFingerprint({ ...payload, messages: undefined, updatedAt: undefined });
}

/** A single writer, coalescing only within one conversation. */
function startNextSave(): Promise<unknown> | null {
  if (saveState.saveInFlight) return saveState.saveInFlight;
  for (const [id, snapshot] of saveState.pendingSnapshots) {
    saveState.pendingSnapshots.delete(id);
    if (deletedSessionGuard.has(id)) continue;
    const sig = payloadSignature(snapshot);
    if (
      _lastPosted.ownerRevision === saveState.ownerRevision &&
      _lastPosted.id === id &&
      _lastPosted.sig === sig
    )
      continue;
    return postSession(snapshot, sig);
  }
  return null;
}

function postSession(payload: SessionPostPayload, sig: string): Promise<unknown> {
  const sessionId = payload.id;
  const ownerRevision = saveState.ownerRevision;
  const stillOwned = () => ownerRevision === saveState.ownerRevision;
  _lastPosted.ownerRevision = ownerRevision;
  _lastPosted.id = sessionId;
  _lastPosted.sig = sig;
  /* this used to be `detailCache.invalidate(sessionId)`.
     Dropping the entry on every save meant the session most likely to be
     revisited — the one the user just chatted in — was the one that could
     never hit the cache, which is the opposite of what SWR is for. The row
     delta is not known until the POST is built below, and the acknowledgement
     lands in the success handler, so the fold happens there. Until then the
     stale copy is not served: loadSession() reconciles a hit against a live
     fetch and re-paints on a signature mismatch, so the worst case is one
     extra round-trip, not a wrong transcript. */
  /* snapshot the session ID at capture time so the
     POST callback can detect whether a session switch happened while
     the request was in-flight. If the active session changed, the
     POST response (server-adopted id) must NOT overwrite the new
     session's URL / state. */
  const capturedSessionId = sessionId;
  /* send only the rows the server is not already
     known to hold. The watermark advances only in the success handler
     below, for exactly the rows that were acknowledged. */
  const body = buildDeltaPayload(payload, _syncedFor(capturedSessionId), _fingerprints);
  const sentMessages = body.messages as SessionPostMessage[];
  const attempt: SessionSaveAttempt = { sessionId };
  const pendingSave = apiFetch<SaveResponse>('/api/sessions', { method: 'POST', body: body })
    .then(function (response) {
      if (!stillOwned()) return;
      commitAcknowledgedSave(response, capturedSessionId, sessionId, sentMessages);
      publishAcknowledgedSave(response, payload, capturedSessionId, sessionId);
    })
    .catch(function (e) {
      if (!stillOwned()) return;
      if (_lastPosted.id === sessionId && _lastPosted.sig === sig) {
        _lastPosted.id = null;
        _lastPosted.sig = null;
      }
      attempt.failure = { error: e };
      /* F1a — surface the save failure so the user knows their
       conversation isn't being persisted. Without this the recent
       list can silently lose new entries (Bug1). The default 1800ms
       timeout is too short for an error toast, so this uses the
       shared toast's longer-lived error variant. */
      const err = e as { message?: string; requestId?: string } | null;
      showToast(
        _t('sessions.save_failed', 'Save failed') +
          ': ' +
          (err?.message || '') +
          (err?.requestId ? ' (ref ' + err.requestId + ')' : ''),
        { variant: 'error', duration: 5000 },
      );
    })
    .then(function () {
      if (stillOwned() && saveState.saveInFlight === pendingSave) {
        saveState.saveInFlight = null;
        startNextSave();
      }
    });
  saveAttempts.set(pendingSave, attempt);
  saveState.saveInFlight = pendingSave;
  return saveState.saveInFlight;
}

/**
 * Guarantee an active non-incognito session exists on the server before
 * opening /api/chat/stream?sessionId=..., retrying once on transient save error.
 */
export async function ensureSessionSavedBeforeStream(
  sessionId = sessionStore.getState().currentSessionId,
  isCancelled: () => boolean = () => false,
): Promise<{ ok: boolean; error?: unknown }> {
  if (isIncognitoOn() || !getCurrentUser()) return { ok: true };
  if (!sessionId || !sessionStore.getState().topic) return { ok: true };
  const ownerRevision = saveState.ownerRevision;
  const stillCurrent = () =>
    ownerRevision === saveState.ownerRevision &&
    !isCancelled() &&
    !saveState.loadingSession &&
    sessionStore.getState().currentSessionId === sessionId &&
    !deletedSessionGuard.has(sessionId);
  let retried = false;
  if (stillCurrent()) saveCurrentSession();
  while (stillCurrent()) {
    const activeSave = saveState.saveInFlight || saveCurrentSession();
    if (!activeSave)
      return {
        ok:
          stillCurrent() &&
          _lastPosted.ownerRevision === saveState.ownerRevision &&
          _lastPosted.id === sessionId,
      };
    const attempt = saveAttempts.get(activeSave);
    await activeSave;
    if (!stillCurrent()) break;
    // The single writer can be finishing a different conversation. Its
    // acknowledgement says nothing about the session that will be streamed.
    if (attempt?.sessionId !== sessionId) continue;
    if (!attempt.failure) {
      if (
        saveState.pendingSnapshots.has(sessionId) ||
        (saveState.saveInFlight &&
          saveAttempts.get(saveState.saveInFlight)?.sessionId === sessionId)
      )
        continue;
      return { ok: true };
    }
    if (retried) return { ok: false, error: attempt.failure.error };
    retried = true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { ok: false };
}

/* page lifecycle handlers that prevent loss of
 * the latest AI response when the user refreshes or closes the tab
 * before the async saveCurrentSession() POST completes.
 *
 * beforeunload: Shows a "Leave site?" confirmation dialog if a save
 *   is still in-flight, giving it time to complete. The user can
 *   choose to stay (letting the save finish) or leave anyway.
 *
 * pagehide: Fires after beforeunload, right before the page is torn
 *   down. Uses fetch(keepalive:true) as a last-chance save attempt
 *   so the server receives the session data even if the page unloads. */
export function installUnloadSave(): void {
  /* read CSRF token synchronously from the cookie
     (available during page teardown). Same pattern as getCsrfToken in
     util/api/index.ts but inlined to avoid an import dependency. */
  function _beaconCsrf(): string | null {
    return readCsrfCookie(document.cookie);
  }
  function _beaconSave(): void {
    /* a finished turn parked for the next paint is
       saved now; its POST then counts as in flight for the beacon below. */
    flushDeferredSessionSave();
    if (!getCurrentUser() || isIncognitoOn()) return;
    // Do not discard a queued conversation just because another one is
    // currently visible. Delta it against that conversation's watermark.
    const pending = [...saveState.pendingSnapshots.values()];
    for (const snapshot of pending) {
      if (deletedSessionGuard.has(snapshot.id)) continue;
      _beaconPost(
        buildDeltaPayload(snapshot, _syncedFor(snapshot.id), _fingerprints) as SessionPostPayload,
      );
    }
    // Same-session in-flight POST has already been handed to the network.
    // If the visible session has a more recent edit, capture it only when
    // it owns the store and no replacement load is underway.
    const currentId = sessionStore.getState().currentSessionId;
    if (
      !saveState.saveInFlight ||
      !currentId ||
      saveState.loadingSession ||
      deletedSessionGuard.has(currentId) ||
      pending.some((snapshot) => snapshot.id === currentId)
    )
      return;
    const snapshot = captureSessionPayload();
    if (!snapshot.messages.length) return;
    _beaconPost(
      buildDeltaPayload(snapshot, _syncedFor(snapshot.id), _fingerprints) as SessionPostPayload,
    );
  }
  /* Raw keepalive fetch — apiFetch uses AbortController + JSON parsing which
     is incompatible with keepalive during pagehide. */
  function _beaconPost(payload: SessionPostPayload): void {
    const csrf = _beaconCsrf();
    try {
      fetch('/api/v2/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        },
        body: JSON.stringify(payload),
        credentials: 'include',
        keepalive: true,
      }).catch(function () {
        /* empty-catch: intentional — the page is going away */
      });
    } catch {
      /* empty-catch: intentional — the page is going away */
    }
  }
  /* beforeunload — show confirmation if a save is in-flight. */
  window.addEventListener('beforeunload', function (e) {
    flushDeferredSessionSave();
    if (saveState.saveInFlight || saveState.pendingSnapshots.size) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  /* pagehide — last-chance keepalive fetch (fires before the page is
     torn down). Also fire on visibilitychange as a secondary guard. */
  window.addEventListener('pagehide', _beaconSave);
  window.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') _beaconSave();
  });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  installUnloadSave();
}
