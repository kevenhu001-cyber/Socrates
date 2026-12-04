/* session/loader.ts — extracted from legacy entry.
 * Session loading (loadSession/loadExamSession) + transients + current-id.
 * Zero-behavior-change lift. app-local list surfaces
 * (renderRecents, the recents reconciler) resolve via window.* at call time.
 * loadSession no longer waits on the save pipeline — the
 * save queue posts a self-contained snapshot (see session/saveState.ts).
 */
import { shellHost } from '../ui/shellHosts.ts';
import { afterSessionPaint } from './afterSessionPaint.ts';
import {
  dispatchExam,
  dispatchPatches,
  dispatchSession,
  dispatchUi,
  kbStore,
  sessionStore,
  type KbSnapshot,
  type SessionSnapshot,
} from '../store/index.ts';
import { saveState } from './saveState.ts';
import { serverCache } from './serverCache.ts';
import { archiveSessionMistakes } from '../tutor/mistakeArchive.ts';
import { turnState } from '../chat/turn/state.ts';
import { detachActiveTurn } from '../chat/turn/cancelActiveTurn.ts';
import { apiFetch } from '../util/api/index.ts';
import { refreshCachedProjects } from '../projects/projectCache.ts';
import {
  appMode,
  ensureSessionShape,
  setAppMode,
  syncAppModeUI,
  syncSidebarForMode,
  type AppMode,
} from '../config/providers.ts';
import { pushChatIdToURL, pushExamIdToURL } from './store.ts';
import { resetTranscriptHost, transcriptHost } from '../ui/transcriptHost.ts';
import { buildTeachingPlanFromKB, syncCurrentNodeFromTeachingPlan } from '../chat/teachingPlan.ts';
import { stateView } from '../tutor/diagnosticFlow.ts';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { showToast } from '../ui/toast.js';
import { detailCache, type CacheEntry } from './detailCache.ts';
import {
  restoreSessionMessage,
  restoreLocalAssistantFallback,
  restoreInterruptedResponse,
  mirrorSessionHistory,
  type PersistedMessage,
} from './historyRestore.ts';
import { reattachPendingTurn } from './pendingTurnRestore.ts';
import {
  beginHistoryPaging,
  cancelOlderHistoryRequest,
  endHistoryPaging,
} from './historyPaging.ts';
import { normalizeDetailPage, olderRowCount, sessionDetailPath } from './historyPagingState.ts';
import { flushDeferredSessionSave, seedSyncedMessages } from './persistence.ts';
import { toggleShareBtn } from '../share/share.ts';
import { activateMainView } from '../sidebar/mainViewController.ts';
import { setActiveDestination } from '../sidebar/navigation.store';
import {
  clearComposer,
  getComposerExtensionToken,
  getComposerMarkdown,
} from '../composer/controller.ts';
import { attachments } from '../attachments/index.ts';
import { closeSidebarOnMobile } from '../sidebar/sidebar.service.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import type { ExamQuestion } from '../exam/types.ts';
import { clearActiveTemplate } from '../chat/templateSlash.ts';
import { renderRecents } from './recentsView';
import { t } from '../i18n/index.ts';
import { preloadMessageItem } from '../react/message-list/messageItemLoader';
import { hasPendingSessionLoadIntent } from './loadIntent';

export { reattachPendingTurn };

/** GET /api/sessions/:id, as far as loading and restoring reads it. */
export interface LoadedSession {
  id: string;
  topic?: string;
  title?: string | null;
  domain?: string | null;
  mode?: AppMode;
  kind?: string;
  phase?: string;
  projectId?: string | null;
  assistantId?: string | null;
  kbNodes?: KbSnapshot['kbNodes'];
  mistakes?: KbSnapshot['mistakes'];
  messages?: PersistedMessage[];
  examData?: ExamDataShape | null;
  teachingPlan?: SessionSnapshot['teachingPlan'];
  teachingStage?: string;
  currentExampleIdx?: number;
  practiceAttempts?: number;
  practicePhase?: string;
  currentNode?: number;
  totalQ?: number;
  branchedFrom?: SessionSnapshot['branchedFrom'];
  boundariesHistory?: KbSnapshot['boundariesHistory'];
  mistakeFilter?: string;
  [key: string]: unknown;
}

export interface ExamDataShape {
  questions?: ExamQuestion[];
  topic?: string;
  count?: number;
  lang?: string;
  difficulty?: string;
  types?: string[];
  answers?: Record<string, unknown>;
  submitted?: boolean;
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
  } catch (e) {
    reportSwallow(e, 'session/loader._t');
  }
  return fallback != null ? fallback : key;
}
function _appMode(): string {
  return appMode;
}
function _renderRecents(): void {
  try {
    renderRecents();
  } catch (e) {
    reportSwallow(e, 'session/loader._renderRecents');
  }
}
function _clearActiveTemplate(): void {
  try {
    clearActiveTemplate();
  } catch (e) {
    reportSwallow(e, 'session/loader._clearActiveTemplate');
  }
}

function restoredExamQuestions(session: LoadedSession): ExamQuestion[] {
  const questions =
    session.examData && Array.isArray(session.examData.questions) ? session.examData.questions : [];
  return questions.map((question, index) => ({ ...question, _idx: index }));
}

function buildRestoredExamState(session: LoadedSession, questions: ExamQuestion[]) {
  const exam = session.examData;
  return {
    examCancel: false,
    examReadOnly: false,
    examTopic: (exam && exam.topic) || session.topic || '',
    examCount: (exam && exam.count) || questions.length,
    examLang: (exam && exam.lang) || 'English',
    examDifficulty: (exam && exam.difficulty) || 'intermediate',
    examTypes: exam && Array.isArray(exam.types) ? exam.types : [],
    examQuestions: questions,
    examAnswers: ((exam && exam.answers) || {}) as Record<string, string | number | undefined>,
    examSubmitted: !!(exam && exam.submitted),
    examViewMode: 'questions' as const,
    examStatusMessage: '',
    examStatusDetail: '',
  };
}

function restoreExamState(session: LoadedSession, questions: ExamQuestion[]): void {
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: session.id });
  dispatchUi({ type: 'ui/set', key: '_examInView', value: true });
  dispatchExam({ type: 'exam/patch', patch: buildRestoredExamState(session, questions) });
  try {
    pushExamIdToURL(session.id);
  } catch (error) {
    reportSwallow(error, 'session/loader.loadSession.examUrl');
  }
}

export async function loadExamSession(
  session: LoadedSession,
  beforeCommit: () => boolean = () => true,
): Promise<void> {
  const { mountExamView } = await import('../react/exam/mount.tsx');
  if (!beforeCommit()) return;
  mountExamView();
  activateMainView('examView', document);
  setActiveDestination(null);
  const questions = restoredExamQuestions(session);
  restoreExamState(session, questions);
  toggleShareBtn();
  _renderRecents();
  const scroller = shellHost('scrollContainer') || shellHost('msgScroll');
  if (scroller) scroller.scrollTop = 0;
}
/* F2c — clear every cross-round transient so a previous session's
   web-search cache, call metadata, composer draft, plan fields, or
   pending-chat payload cannot leak into the next one. Called from
   loadSession() (server-driven switch) and startSession() (user
   clicks Begin with a new topic). */
export function resetSessionTransients(): void {
  dispatchPatches({
    search: {
      searchContext: null,
      searchResults: [],
      searchContextAt: 0,
      searchContextCount: 0,
      searchContextQuery: null,
      searchContextError: null,
    },
    call: { lastCallSource: null, lastCallError: null },
    session: { sessionTitle: null },
  });
  try {
    clearComposer('chat');
  } catch (e) {
    reportSwallow(e, 'session/loader.resetSessionTransients');
  }
  try {
    if (turnState.pendingChatContent !== undefined) turnState.pendingChatContent = null;
  } catch (e) {
    reportSwallow(e, 'session/loader.resetSessionTransients~3');
  }
  try {
    if (turnState.pendingAttachments !== undefined) turnState.pendingAttachments = null;
  } catch (e) {
    reportSwallow(e, 'session/loader.resetSessionTransients~4');
  }
  /* F2a-ext — clear the active template so a slash-command template
     (/quiz, /summarize, etc.) from the previous session doesn't
     inject its systemPrompt into the new session's LLM call via
     injectTemplateSystemPrompt (app entrypoint:3910). The template is a
     user-level tool, not a session-scoped state; resetting it on
     session switch prevents the #1 cross-session context leak. */
  try {
    _clearActiveTemplate();
  } catch (e) {
    reportSwallow(e, 'session/loader.resetSessionTransients~5');
  }
}

export function setCurrentSessionId(id: string | null, silent?: boolean): void {
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: id });
  if (!silent) publishReactChatRuntime({ type: 'state-synced', reason: 'session-id-changed' });
}

function syncRestoredTutorPlan(): void {
  const nodes = kbStore.getState().kbNodes;
  if (_appMode() === 'chat' || !nodes || !nodes.length) return;
  dispatchSession({
    type: 'session/set',
    key: 'teachingPlan',
    value: buildTeachingPlanFromKB(stateView()),
  });
  const planSync = syncCurrentNodeFromTeachingPlan(stateView());
  if (planSync) {
    dispatchPatches({
      session: { teachingPlan: planSync.teachingPlan },
      kb: { currentNode: planSync.currentNode },
    });
  }
}

/* A cache-hit paints immediately; this background fetch refreshes it and
   starts a normal load only when the server's session has changed. */
function revalidateCachedSession(
  id: string,
  session: LoadedSession,
  cachedDetail: CacheEntry | null,
  abortController: AbortController,
): void {
  if (!cachedDetail || session.kind === 'exam' || detailCache.isFresh(cachedDetail)) return;
  const paintedSignature = cachedDetail.sig;
  const paintedRevision = sessionStore.getState().revision;
  Promise.resolve()
    .then(function () {
      return apiFetch<LoadedSession>(sessionDetailPath(id), { signal: abortController.signal });
    })
    .then(function (fresh) {
      if (!fresh || abortController.signal.aborted || saveState.loadSessionId !== id) return;
      normalizeDetailPage(fresh);
      const current = sessionStore.getState();
      // Local writes invalidate the cache; never repopulate it with an older
      // response racing a send, save, edit, or newly selected conversation.
      if (
        current.currentSessionId !== id ||
        current.revision !== paintedRevision ||
        hasPendingSessionLoadIntent() ||
        turnState.turnUi.inProgress ||
        turnState.activeChatCtl ||
        saveState.saveDirty ||
        saveState.saveInFlight
      )
        return;
      detailCache.store(id, fresh);
      if (detailCache.lookup(id)?.response !== fresh) {
        // Oversized snapshots cannot be cached. Evict the stale entry
        // instead of recursively reopening it to revalidate again.
        detailCache.invalidate(id);
        return;
      }
      const list = transcriptHost();
      const readingEarlier = list && list.scrollHeight - list.clientHeight - list.scrollTop > 8;
      if (
        detailCache.signature(fresh) !== paintedSignature &&
        document.documentElement.dataset.mainView === 'chatView' &&
        !readingEarlier &&
        !getComposerMarkdown('chat') &&
        !getComposerExtensionToken('chat') &&
        attachments.length === 0
      ) {
        // The fresh response is already cached. A second network request
        // would prolong the transition and could reset a newly entered draft.
        void loadSession(id);
      }
    })
    .catch(function () {
      /* empty-catch: intentional — a failed revalidate keeps the painted copy */
    });
}

/* Keep stale-load races inert, preserve the previous transcript for transient
   failures, and clear only genuinely missing sessions from the visible view. */
function evictMissingSession(id: string): void {
  /* Malformed aliases may still resolve through recents reconciliation. */
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '');
  try {
    if (!isUuid) return;
    const index = serverCache.sessions.findIndex((session) => session.id === id);
    if (index >= 0) serverCache.sessions.splice(index, 1);
  } catch (error) {
    reportSwallow(error, 'session/loader.handleSessionLoadFailure.removeMissing');
  }
}

function shouldResetMissingSessionView(id: string): boolean {
  const currentId = sessionStore.getState().currentSessionId;
  const isUrlMatch =
    typeof location !== 'undefined' &&
    location.search.indexOf('chat=' + encodeURIComponent(id)) >= 0;
  return currentId === id || !currentId || isUrlMatch;
}

function clearMissingSessionUrl(): void {
  try {
    if (/[?&]chat=/i.test(location.search)) {
      const url = new URL(location.href);
      url.searchParams.delete('chat');
      // Build the target from the parsed parts rather than `url.href`, so the
      // replacement can only ever drop the `chat` param and never rewrite the
      // origin/path. `url.search` already carries its leading `?`.
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
  } catch (error) {
    reportSwallow(error, 'session/loader.handleSessionLoadFailure.clearUrl');
  }
}

function resetMissingSessionView(): void {
  try {
    endHistoryPaging();
    resetTranscriptHost();
    dispatchPatches({
      session: { currentSessionId: null, topic: '', phase: 'topic' },
      kb: { kbNodes: [] },
    });
    dispatchSession({ type: 'session/replace-messages', payload: [] });
    publishReactChatRuntime({ type: 'state-synced', reason: 'session-not-found' });
    activateMainView('topicSetup', document);
  } catch (error) {
    reportSwallow(error, 'session/loader.handleSessionLoadFailure.resetView');
  }
}

function handleMissingSession(id: string): void {
  showToast(_t('session.notFound'));
  evictMissingSession(id);
  if (!shouldResetMissingSessionView(id)) return;
  clearMissingSessionUrl();
  resetMissingSessionView();
}

function handleSessionLoadFailure(
  id: string,
  error: unknown,
  abortController: AbortController,
  historyRebuildStarted: boolean,
  previousMessages: SessionSnapshot['messages'] | null,
): void {
  if (abortController.signal.aborted || saveState.loadSessionId !== id) return;
  if (historyRebuildStarted && previousMessages) {
    try {
      dispatchSession({ type: 'session/replace-messages', payload: previousMessages });
      publishReactChatRuntime({ type: 'state-synced', reason: 'session-load-failed' });
    } catch (e) {
      reportSwallow(e, 'session/loader.handleSessionLoadFailure.restore');
    }
  }

  const status =
    error && typeof (error as { status?: unknown }).status === 'number'
      ? (error as { status: number }).status
      : 0;
  if (status === 404) {
    handleMissingSession(id);
    return;
  }
  console.warn(
    '[loadSession] transient error loading session',
    id,
    'status=' + status,
    (error as { message?: string } | null)?.message,
  );
  showToast(
    _t('session.loadFailed').replace(
      '{msg}',
      (error as { message?: string } | null)?.message || 'temporary error',
    ),
  );
}

interface SessionLoadRecovery {
  previousMessages: SessionSnapshot['messages'] | null;
  historyRebuildStarted: boolean;
}

function beginSessionLoad(id: string): AbortController {
  /* A just-finished turn may have parked its save for the next paint; post
     it while its session is still current, before the load drops queued saves. */
  flushDeferredSessionSave();
  saveState.loadingSession = true;
  saveState.saveDirty = false;
  /* A save for the session being left may still be in flight. Keep its
     captured payload so drainSaveQueue can post it after this load starts. */

  detachActiveTurn('session-switch');

  if (saveState.loadAbortCtl) {
    try {
      saveState.loadAbortCtl.abort();
    } catch (error) {
      reportSwallow(error, 'session/loader.loadSession~3');
    }
  }
  const controller = new AbortController();
  saveState.loadAbortCtl = controller;
  saveState.loadSessionId = id;
  cancelOlderHistoryRequest();
  return controller;
}

async function fetchSessionSnapshot(
  id: string,
  controller: AbortController,
  cachedDetail: CacheEntry | null,
): Promise<LoadedSession | null> {
  if (cachedDetail) return cachedDetail.response as LoadedSession;

  const inflight = detailCache.getInflight(id);
  let session = inflight
    ? ((await inflight) as LoadedSession)
    : await apiFetch<LoadedSession>(sessionDetailPath(id), { signal: controller.signal });
  if (!session) {
    session = await apiFetch<LoadedSession>(sessionDetailPath(id), { signal: controller.signal });
  }
  if (controller.signal.aborted || saveState.loadSessionId !== id) return null;
  normalizeDetailPage(session);
  detailCache.store(id, session);
  return session;
}

function buildSessionFields(session: LoadedSession): Partial<Omit<SessionSnapshot, 'revision'>> {
  return {
    topic: session.topic ?? '',
    domain: session.domain ?? null,
    totalQ: session.totalQ || 0,
    phase: session.phase || 'chat',
    currentProjectId: session.projectId || null,
    sessionTitle: session.title || null,
    substantiveCount: 0,
    stuckCount: 0,
    diagIndex: 0,
    diagAnswers: [],
    diagQuestions: [],
    explaining: false,
    teachingStage: session.teachingStage || 'motivate',
    currentExampleIdx: session.currentExampleIdx || 0,
    practiceAttempts: session.practiceAttempts || 0,
    practicePhase: session.practicePhase || 'foundation',
    teachingPlan: session.teachingPlan || null,
    branchedFrom: session.branchedFrom || null,
  };
}

function restoreAssistantSelection(session: LoadedSession): void {
  try {
    if (session.assistantId)
      sessionStorage.setItem('socrates-active-assistant', session.assistantId);
    else sessionStorage.removeItem('socrates-active-assistant');
  } catch (error) {
    reportSwallow(error, 'session/loader.loadSession~4', 'expected');
  }
}

function refreshLoadedSessionProject(session: LoadedSession): void {
  if (session.projectId) {
    void refreshCachedProjects(() => apiFetch('/api/projects')).catch(() => null);
  }
}

function hydrateSessionFields(session: LoadedSession): void {
  /* Clear previous-session transients before restoring this session's title. */
  resetSessionTransients();
  dispatchPatches({
    session: buildSessionFields(session),
    kb: {
      kbNodes: session.kbNodes || [],
      currentNode: session.currentNode || 0,
      mistakes: session.mistakes || [],
      boundariesHistory: Array.isArray(session.boundariesHistory) ? session.boundariesHistory : [],
      mistakeFilter: session.mistakeFilter || 'all',
    },
  });
  /* RN-14: mirror this session's mistakes for the cross-session book. */
  archiveSessionMistakes(session.id, session.title || session.topic || '', session.mistakes);
  restoreAssistantSelection(session);
  refreshLoadedSessionProject(session);
  toggleShareBtn();
  if (session.mode === 'chat' || session.mode === 'tutor') setAppMode(session.mode);
  syncAppModeUI();
  syncSidebarForMode();
}

function restoreLoadedChat(
  session: LoadedSession,
  controller: AbortController,
  recovery: SessionLoadRecovery,
): void {
  activateMainView('chatView', document);
  setActiveDestination(null);
  recovery.previousMessages = sessionStore.getState().messages.slice();
  recovery.historyRebuildStarted = true;
  resetTranscriptHost();

  const restoredMessages = (session.messages || []).map(restoreSessionMessage);
  /* R7 phase 2 — open the paging walk before the rows publish, so the list's
     first render already knows whether older pages exist. */
  beginHistoryPaging(session.id, session);
  dispatchSession({ type: 'session/replace-messages', payload: restoredMessages });
  seedSyncedMessages(session.id, restoredMessages);
  restoreLocalAssistantFallback(session, olderRowCount(session));
  const restorePartialFallback = (): void => {
    try {
      restoreInterruptedResponse(session);
    } catch (error) {
      reportSwallow(error, 'session/loader.restorePartialFallback');
    }
  };

  /* Set the id only after replacing messages so saves cannot pair a new id
     with the previous transcript during the session switch. */
  setCurrentSessionId(session.id, true);
  pushChatIdToURL(session.id);
  toggleShareBtn();
  try {
    void reattachPendingTurn(session.id, restorePartialFallback);
  } catch (error) {
    reportSwallow(error, 'session/loader.loadSession~6');
  }

  _renderRecents();
  syncRestoredTutorPlan();
  publishReactChatRuntime({ type: 'state-synced', reason: 'session-loaded' });

  const stillCurrent = () =>
    !controller.signal.aborted && sessionStore.getState().currentSessionId === session.id;
  afterSessionPaint(controller.signal, stillCurrent, () => {
    mirrorSessionHistory(session, stillCurrent, controller.signal);
  });
}

export async function loadSession(id: string): Promise<void> {
  /* Phone recents live in the overlay drawer: picking one has to reveal the
     conversation it just loaded. No-op on desktop and when already closed. */
  try {
    closeSidebarOnMobile();
  } catch (error) {
    reportSwallow(error, 'session/loader.closeSidebarOnMobile');
  }

  const controller = beginSessionLoad(id);
  const cachedDetail = detailCache.lookup(id);
  const recovery: SessionLoadRecovery = { previousMessages: null, historyRebuildStarted: false };
  try {
    const session = await fetchSessionSnapshot(id, controller, cachedDetail);
    if (!session) return;
    ensureSessionShape(session);
    session.messages = Array.isArray(session.messages) ? session.messages : [];
    const isCurrent = () =>
      !controller.signal.aborted &&
      saveState.loadAbortCtl === controller &&
      saveState.loadSessionId === id;
    if (!isCurrent()) return;

    if (session.kind === 'exam' && session.examData) {
      await loadExamSession(session, () => {
        if (!isCurrent()) return false;
        hydrateSessionFields(session);
        endHistoryPaging();
        return true;
      });
      return;
    }

    // Restore the whole conversation only once both data and its renderer
    // are ready. A newer click can supersede this await as well as the fetch.
    await preloadMessageItem();
    if (!isCurrent()) return;
    hydrateSessionFields(session);
    restoreLoadedChat(session, controller, recovery);
    revalidateCachedSession(id, session, cachedDetail, controller);
  } catch (error) {
    handleSessionLoadFailure(
      id,
      error,
      controller,
      recovery.historyRebuildStarted,
      recovery.previousMessages,
    );
  } finally {
    if (saveState.loadAbortCtl === controller) saveState.loadingSession = false;
  }
}
/* ============================================================
   CLIENT-SIDE CONVERSATION MEMORY
   K 区段(LOCAL_MEMORY_MAX / _memKey / loadLocalMemory /
   appendLocalMemory / clearLocalMemory) 已抽到 src/storage/localMemory.ts。
   Session history restore reads and writes the mirror in historyRestore.ts。
   ============================================================ */
