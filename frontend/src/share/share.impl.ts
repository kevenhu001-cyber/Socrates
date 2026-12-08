/* legacy/share.ts
 * Share modal: create, copy, revoke share links for sessions. Also includes
 * read-only session loading from share tokens.
 * extracted from legacy entry (post-Wave-2): toggleShareBtn L10076, openShareModal
 * L10107, loadSharedSession L10201, etc.
 *
 * Touches via window.*:
 *   state, CURRENT_USER, apiFetch, esc, formatMsg, t, showToast
 *
 * React subscribes to the typed state in `state/shareState.ts`; this module
 * remains the owner of share actions and API requests.
 */

import { shellHost } from '../ui/shellHosts.ts';
import { apiFetch, apiFetchRaw } from '../util/api/index.ts';
import { dispatchPatches, dispatchSession, sessionStore } from '../store/index.ts';
import { showToast } from '../ui/toast.js';
import { activateMainView } from '../sidebar/mainViewController.ts';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher.ts';
import { registerSharedViewCleanup } from '../ui/transcriptHost.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import { emptyShare, publishShareState, type ShareVisibility } from '../state/shareState.ts';
import type { MessageEntry } from '../chat/turn/messageActions.ts';
import { readTopbarState, setTopbarState } from '../react/topbar/topbarStore.ts';
import { hideGate } from '../auth/index.ts';
import { dispatchExam, dispatchUi } from '../store/index.ts';
import type { ExamQuestion } from '../exam/types.ts';
import { renderRecents } from '../session/recentsView.ts';
import { t } from '../i18n/index.ts';

interface SharedMessage extends MessageEntry {
  role: string;
  content?: unknown;
  reasoningContent?: unknown;
}
interface SharedExamData {
  questions?: ExamQuestion[];
  answers?: Record<string, string | number | undefined>;
  submitted?: boolean;
  topic?: string;
}
interface SharedSession {
  id: string;
  topic?: string;
  title?: string;
  domain?: string;
  kind?: string;
  messages: SharedMessage[];
  examData?: SharedExamData;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSharedSession(value: unknown): SharedSession | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const messages = Array.isArray(value.messages)
    ? value.messages.flatMap((message): SharedMessage[] => {
        if (!isRecord(message) || typeof message.role !== 'string') return [];
        return [
          {
            id: typeof message.id === 'string' ? message.id : undefined,
            role: message.role,
            rawText: typeof message.rawText === 'string' ? message.rawText : undefined,
            content: message.content,
            html: typeof message.html === 'string' ? message.html : undefined,
            reasoningContent: message.reasoningContent,
            toolCalls: Array.isArray(message.toolCalls)
              ? (message.toolCalls as SharedMessage['toolCalls'])
              : [],
          },
        ];
      })
    : [];
  const rawExam = isRecord(value.examData) ? value.examData : null;
  const examData = rawExam
    ? {
        questions: Array.isArray(rawExam.questions)
          ? rawExam.questions.flatMap((question): ExamQuestion[] => {
              if (
                !isRecord(question) ||
                typeof question.q !== 'string' ||
                typeof question.type !== 'string'
              )
                return [];
              const type =
                question.type === 'multiple-choice' ||
                question.type === 'fill-blank' ||
                question.type === 'short-answer' ||
                question.type === 'error'
                  ? question.type
                  : 'error';
              const parsed: ExamQuestion = { q: question.q, type };
              if (typeof question.explanation === 'string')
                parsed.explanation = question.explanation;
              if (typeof question.answer === 'string' || typeof question.answer === 'number')
                parsed.answer = question.answer;
              if (Array.isArray(question.answers))
                parsed.answers = question.answers.filter(
                  (answer): answer is string => typeof answer === 'string',
                );
              if (Array.isArray(question.opts))
                parsed.opts = question.opts.flatMap((option) => {
                  if (!isRecord(option)) return [];
                  const text =
                    typeof option.text === 'string' || option.text === null ? option.text : null;
                  return [
                    { letter: typeof option.letter === 'string' ? option.letter : undefined, text },
                  ];
                });
              return [parsed];
            })
          : [],
        answers: isRecord(rawExam.answers)
          ? Object.fromEntries(
              Object.entries(rawExam.answers).filter(
                (entry): entry is [string, string | number] =>
                  typeof entry[1] === 'string' || typeof entry[1] === 'number',
              ),
            )
          : undefined,
        submitted: typeof rawExam.submitted === 'boolean' ? rawExam.submitted : undefined,
        topic: typeof rawExam.topic === 'string' ? rawExam.topic : undefined,
      }
    : undefined;
  return {
    id: value.id,
    topic: typeof value.topic === 'string' ? value.topic : undefined,
    title: typeof value.title === 'string' ? value.title : undefined,
    domain: typeof value.domain === 'string' ? value.domain : undefined,
    kind: typeof value.kind === 'string' ? value.kind : undefined,
    messages,
    examData,
  };
}

let share = emptyShare;
let opening = 0;
let pendingWrite: Promise<void> | null = null;
let sharedShellRestore: (() => void) | null = null;

function updateShare(patch: Partial<typeof share>) {
  share = { ...share, ...patch };
  publishShareState(share);
}

function shareEndpoint(id: string) {
  return '/api/sessions/' + encodeURIComponent(id) + '/share';
}

interface ShareRecord {
  token: string | null;
  visibility: 'private' | 'public' | 'unlisted';
}

function confirmedLink(record: ShareRecord) {
  if (!record?.token || !['private', 'public', 'unlisted'].includes(record.visibility))
    throw new Error(t('share.loadFailed'));
  const access: ShareVisibility = record.visibility === 'private' ? 'private' : 'public';
  return {
    shareToken: record.token,
    shareUrl: location.origin + '/?share=' + encodeURIComponent(record.token),
    visibility: access,
    linkVisibility: access,
  };
}

function hideAuthGate() {
  try {
    hideGate();
  } catch (error) {
    reportSwallow(error, 'legacy/share.impl.ts:hideGate');
  }
}

async function openShareModal(sessionId = sessionStore.getState().currentSessionId) {
  if (!sessionId) {
    showToast(t('share.startChatFirst'));
    return;
  }
  const instance = ++opening;
  updateShare({ ...emptyShare, sessionId, open: true, phase: 'loading' });
  try {
    // A reopen must read the result of an explicitly submitted replacement or revocation.
    if (pendingWrite) await pendingWrite;
    if (instance !== opening) return;
    const response = await apiFetchRaw(shareEndpoint(sessionId), { cache: 'no-store' });
    const record: ShareRecord = await response.json();
    if (instance !== opening) return;
    updateShare({ ...(record.token === null ? {} : confirmedLink(record)), phase: 'idle' });
  } catch {
    if (instance === opening) updateShare({ phase: 'loadError', error: t('share.loadFailed') });
  }
}

function closeShareModal() {
  ++opening;
  updateShare(emptyShare);
}

function selectShareVis(vis: string) {
  if (share.phase === 'idle' && (vis === 'private' || vis === 'public')) {
    updateShare({ visibility: vis, error: '' });
  }
}

async function writeShare(operation: 'creating' | 'revoking') {
  const { sessionId, visibility } = share;
  if (!share.open || share.phase !== 'idle' || !sessionId) return;
  const instance = opening;
  updateShare({ phase: operation, error: '', status: '' });
  try {
    if (operation === 'revoking') {
      await apiFetch(shareEndpoint(sessionId), { method: 'DELETE' });
      if (instance === opening)
        updateShare({
          shareUrl: '', shareToken: null, linkVisibility: null, phase: 'idle', status: t('share.revoked'),
        });
    } else {
      const record = await apiFetch<ShareRecord>(shareEndpoint(sessionId), {
        method: 'POST', body: { visibility },
      });
      if (instance === opening) updateShare({ ...confirmedLink(record), phase: 'idle' });
    }
  } catch (error) {
    if (instance === opening) {
      const failure = operation === 'revoking' ? 'share.failedRevoke' : 'share.failedCreate';
      updateShare({
        phase: 'loadError',
        error: t(failure).replace('{msg}', error instanceof Error ? error.message : t('share.errorUnknown')),
      });
    }
  }
}

function createShareLink() {
  if (share.phase !== 'idle') return;
  pendingWrite = writeShare('creating');
}

function revokeShareLink() {
  if (!share.shareToken || share.phase !== 'idle') return;
  pendingWrite = writeShare('revoking');
}

function resetShareToken() {
  if (share.open) closeShareModal();
}

function _renderSharedMessageList() {
  publishReactChatRuntime({ type: 'state-synced', reason: 'shared-session-loaded' });
  import('../react/message-list/MessageList.tsx')
    .then(({ mountSharedMessageList }) => {
      mountSharedMessageList();
    })
    .catch((err) => reportSwallow(err, 'share._renderSharedMessageList'));
}
function displayReadOnlyBanner(banner: HTMLElement | null): void {
  if (!banner) return;
  shellHost('chatPage')?.prepend(banner);
  banner.classList.remove('hidden');
  const label = banner.querySelector("[data-i18n-key='share.readOnlyBanner']");
  if (label) {
    const text = t('share.readOnlyBanner');
    if (text && text !== 'share.readOnlyBanner') label.textContent = text;
  }
}

function createSharedViewRestorer(
  banner: HTMLElement | null,
  bannerParent: HTMLElement | null,
  bannerNextSibling: Node | null,
  saved: {
    inputBar: HTMLElement | null;
    inputBarWasHidden: boolean;
    sharedViewWas: boolean;
    composer: HTMLElement | null;
    composerAriaDisabled: string | null;
    recentsPane: HTMLElement | null;
    recentsWereHidden: boolean;
  },
): () => void {
  return () => {
    if (banner) {
      banner.classList.add('hidden');
      if (bannerParent)
        bannerParent.insertBefore(
          banner,
          bannerNextSibling?.parentNode === bannerParent ? bannerNextSibling : null,
        );
    }
    saved.inputBar?.classList.toggle('hidden', saved.inputBarWasHidden);
    setTopbarState({ sharedView: saved.sharedViewWas });
    if (saved.composer) {
      if (saved.composerAriaDisabled === null) saved.composer.removeAttribute('aria-disabled');
      else saved.composer.setAttribute('aria-disabled', saved.composerAriaDisabled);
    }
    saved.recentsPane?.classList.toggle('hidden', saved.recentsWereHidden);
    sharedShellRestore = null;
  };
}

function captureSharedViewShell(
  inputBar: HTMLElement | null,
  composer: HTMLElement | null,
  recentsPane: HTMLElement | null,
) {
  return {
    inputBar,
    inputBarWasHidden: Boolean(inputBar?.classList.contains('hidden')),
    sharedViewWas: readTopbarState().sharedView,
    composer,
    composerAriaDisabled: composer?.getAttribute('aria-disabled') ?? null,
    recentsPane,
    recentsWereHidden: Boolean(recentsPane?.classList.contains('hidden')),
  };
}

function applySharedViewOverrides(
  inputBar: HTMLElement | null,
  composer: HTMLElement | null,
  recentsPane: HTMLElement | null,
) {
  inputBar?.classList.add('hidden');
  setTopbarState({ sharedView: true });
  composer?.setAttribute('aria-disabled', 'true');
  recentsPane?.classList.add('hidden');
}

function _switchToSharedChatView() {
  restoreSharedViewShell();
  const banner = shellHost('sharedBanner');
  const bannerParent = banner?.parentElement || null;
  const bannerNextSibling = banner?.nextSibling || null;
  const inputBar = shellHost('chatInputBar');
  const composer = shellHost('composerRoot');
  const recentsPane = shellHost('recentsPane');

  const saved = captureSharedViewShell(inputBar, composer, recentsPane);
  activateMainView('chatView', document);
  displayReadOnlyBanner(banner);
  applySharedViewOverrides(inputBar, composer, recentsPane);

  sharedShellRestore = createSharedViewRestorer(banner, bannerParent, bannerNextSibling, saved);
  hideAuthGate();
}

function restoreSharedViewShell(): void {
  sharedShellRestore?.();
}

registerSharedViewCleanup(restoreSharedViewShell);

function restoreSharedMessage(message: SharedMessage) {
  const rawText =
    typeof message.rawText === 'string'
      ? message.rawText
      : typeof message.content === 'string'
        ? message.content
        : '';
  return {
    clientId: message.id || 'shared-' + Math.random().toString(36).slice(2, 10),
    role: message.role || 'user',
    /* rawText is the markdown the inline tool rows are spliced into, so
       keep it distinct from the rendered `content` snapshot. */
    rawText: rawText,
    html: '',
    type: message.role || 'user',
    reasoningContent: message.reasoningContent || null,
    toolCalls: Array.isArray(message.toolCalls) ? message.toolCalls : [],
    restoredFromHistory: true,
  };
}

function installSharedSessionState(session: SharedSession) {
  dispatchPatches({
    session: {
      topic: session.topic || '',
      currentSessionId: session.id,
      sessionTitle: session.title || null,
      domain: session.domain || null,
    },
  });
  dispatchSession({
    type: 'session/replace-messages',
    payload: (session.messages || []).map(restoreSharedMessage),
  });
}

function showSharedChatSession() {
  _switchToSharedChatView();
  _renderSharedMessageList();
  document.documentElement.dataset.bootState = 'app';
  renderRecents();
}

function recoverFailedSharedSessionLoad() {
  console.log('[share] load failed');
  document.documentElement.dataset.bootState = 'app';
  try {
    hideGate();
  } catch (error) {
    reportSwallow(error, 'legacy/share.impl.ts:371');
  }
  showToast('Shared session not found or has expired.');
}

async function loadSharedSession(token: string | number | boolean) {
  if (!token) return;
  try {
    const response = await apiFetch<unknown>('/api/shares/' + encodeURIComponent(token), {
      _authEndpoint: true,
    });
    const session = parseSharedSession(response);
    if (!session) throw new Error('Invalid response');
    installSharedSessionState(session);
    if (session.kind === 'exam' && session.examData) {
      /* Awaited so a render failure lands in the catch below (toast + gate
         teardown) instead of escaping as an unhandled rejection. */
      await loadSharedExamSession(session);
      return;
    }
    showSharedChatSession();
  } catch {
    recoverFailedSharedSessionLoad();
  }
}

function prepareSharedExamState(
  session: { topic?: string },
  exam: SharedExamData,
  questions: ExamQuestion[],
) {
  dispatchExam({
    type: 'exam/patch',
    patch: {
      examReadOnly: true,
      examQuestions: questions,
      examAnswers: exam.answers || {},
      examSubmitted: !!exam.submitted,
      examTopic: exam.topic || session.topic || '',
      examCount: questions.length,
      examViewMode: 'questions',
      examCancel: false,
      examStatusMessage: '',
      examStatusDetail: '',
    },
  });
  dispatchUi({ type: 'ui/set', key: '_examInView', value: true });
}

function revealSharedExam() {
  hideAuthGate();
  document.documentElement.dataset.bootState = 'app';
}

async function loadSharedExamSession(session: SharedSession) {
  if (!session) return;
  const { mountExamView } = await import('../react/exam/mount.tsx');
  mountExamView();
  const exam = session.examData || {};
  const questions = Array.isArray(exam.questions) ? exam.questions : [];
  activateMainView('examView', document);
  prepareSharedExamState(session, exam, questions);
  revealSharedExam();
}
export {
  openShareModal,
  closeShareModal,
  selectShareVis,
  createShareLink,
  revokeShareLink,
  resetShareToken,
  loadSharedSession,
};
