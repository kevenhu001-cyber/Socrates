import { shellHost } from '../ui/shellHosts.ts';
import { activateComposerSurface } from '../composer/controller.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import { prefersReducedMotion } from '../ui/motion/index.ts';
import { closeDetailSurface } from '../react/detailSurface/controller.ts';
import { CORE_VIEW_IDS, MAIN_PAGE_IDS } from './navigation.destinations.ts';
import { dispatchUi, uiStore } from '../store/index.ts';
import { setTopbarState } from '../react/topbar/topbarStore.ts';
import { toggleShareBtn } from '../share/share.ts';

export { CORE_VIEW_IDS, MAIN_PAGE_IDS };

let activeSurfaceEntrance: { host: HTMLElement; animation: Animation } | null = null;

function animateSurfaceEntrance(host: HTMLElement, previousView?: string, reveal = true): void {
  if (host.id === previousView) return;
  activeSurfaceEntrance?.animation.cancel();
  activeSurfaceEntrance = null;
  const forcedColors =
    typeof window !== 'undefined' && window.matchMedia?.('(forced-colors: active)').matches;
  if (!reveal || prefersReducedMotion() || forcedColors || typeof host.animate !== 'function')
    return;
  const style = getComputedStyle(host);
  const time = style.getPropertyValue('--ui-duration-overlay').trim();
  const value = Number.parseFloat(time);
  const duration = Number.isFinite(value) ? value * (time.endsWith('ms') ? 1 : 1000) : 220;
  const easing = style.getPropertyValue('--ui-ease-out').trim() || 'cubic-bezier(0.2, 0, 0, 1)';
  const animation = host.animate(
    [
      { opacity: 0.84, transform: 'translateY(4px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ],
    { duration, easing },
  );
  const entry = { host, animation };
  activeSurfaceEntrance = entry;
  const finish = () => {
    if (activeSurfaceEntrance === entry) activeSurfaceEntrance = null;
  };
  void animation.finished.then(finish, finish);
}

const WORKSPACE_PAGE_IDS = new Set<string>(MAIN_PAGE_IDS.filter((id) => id !== 'examView'));
const VIEW_IDS = new Set(CORE_VIEW_IDS.concat(MAIN_PAGE_IDS));

function resolveDocument(doc?: Document | null) {
  return doc || (typeof document !== 'undefined' ? document : null);
}

function setHidden(doc: Document, ids: readonly string[], hidden: boolean) {
  ids.forEach((id) => {
    const element = shellHost(id, doc);
    if (element && element.classList.contains('hidden') !== hidden)
      element.classList.toggle('hidden', hidden);
  });
}

function resetShellState(doc: Document) {
  doc.body.classList.remove(
    'workspace-active',
    'plugins-active',
    'library-active',
    'projects-active',
    'scheduled-active',
    'admin-active',
    'exam-active',
  );
  doc
    .querySelectorAll<HTMLElement>("[data-exam-only='true']")
    .forEach((element) => element.classList.add('hidden'));
}

function syncChatPageGate(doc: Document) {
  const chatPage = shellHost('chatPage', doc);
  const chatView = shellHost('chatView', doc);
  if (chatPage && chatView)
    chatPage.classList.toggle('hidden', chatView.classList.contains('hidden'));
}

export function hideCoreViews(doc?: Document | null) {
  const currentDocument = resolveDocument(doc);
  if (!currentDocument) return;
  setHidden(currentDocument, CORE_VIEW_IDS, true);
  syncChatPageGate(currentDocument);
  setTopbarState({ conversationActions: false });
}

export function getVisibleCoreView(doc?: Document | null) {
  const currentDocument = resolveDocument(doc);
  if (!currentDocument) return 'topicSetup';
  for (const id of CORE_VIEW_IDS) {
    const element = shellHost(id, currentDocument);
    if (element && !element.classList.contains('hidden')) return id;
  }
  return 'topicSetup';
}

function applyWorkspaceClasses(doc: Document, viewId: string): void {
  if (WORKSPACE_PAGE_IDS.has(viewId)) {
    doc.body.classList.add('workspace-active');
    doc.body.classList.toggle('plugins-active', viewId === 'pluginsPanel');
    doc.body.classList.toggle('library-active', viewId === 'libraryPanel');
    doc.body.classList.toggle('projects-active', viewId === 'spacesPanel');
    doc.body.classList.toggle('scheduled-active', viewId === 'scheduledPanel');
    doc.body.classList.toggle('admin-active', viewId === 'adminPanel');
  } else if (viewId === 'examView') {
    doc.body.classList.add('exam-active');
  }
}

export function activateMainView(viewId: string, doc?: Document | null) {
  const currentDocument = resolveDocument(doc);
  if (!currentDocument || !VIEW_IDS.has(viewId)) return false;
  const target = shellHost(viewId, currentDocument);
  if (!target) return false;
  if (viewId !== 'examView' && uiStore.getState()._examInView) {
    dispatchUi({ type: 'ui/set', key: '_examInView', value: false });
  }
  const previousView =
    currentDocument.documentElement.dataset.mainView || getVisibleCoreView(currentDocument);
  if (previousView !== viewId) closeDetailSurface(undefined, currentDocument, false);
  currentDocument.documentElement.dataset.mainView = viewId;

  // Keep the active pane laid out during chat-to-chat session switches.
  // Toggling display:none here invalidated editor and transcript geometry.
  setHidden(
    currentDocument,
    CORE_VIEW_IDS.filter((id) => id !== viewId),
    true,
  );
  setHidden(
    currentDocument,
    MAIN_PAGE_IDS.filter((id) => id !== viewId),
    true,
  );
  resetShellState(currentDocument);

  // Explicit navigation supersedes the first-paint boot hint.
  currentDocument.documentElement.removeAttribute('data-routed-session');
  target.classList.remove('hidden');
  currentDocument.documentElement.toggleAttribute('data-chat-view-open', viewId === 'chatView');
  currentDocument.documentElement.toggleAttribute('data-topic-setup-open', viewId === 'topicSetup');
  syncChatPageGate(currentDocument);
  if (viewId === 'topicSetup' || viewId === 'chatView') {
    try {
      activateComposerSurface(viewId === 'chatView' ? 'chat' : 'topic', currentDocument);
    } catch (error) {
      reportSwallow(error, 'mainViewController.activateComposerSurface');
    }
  }

  const mainInner = shellHost('mainInner', currentDocument);
  if (mainInner) mainInner.classList.toggle('hidden', viewId === 'examView');

  applyWorkspaceClasses(currentDocument, viewId);

  toggleShareBtn(viewId);
  // Chat owns its composer geometry; Settings owns a single entrance on
  // its content so opening it never stacks a second animation on the host.
  animateSurfaceEntrance(
    target,
    previousView,
    viewId !== 'topicSetup' && viewId !== 'chatView' && viewId !== 'settingsPage',
  );
  return true;
}

/* Test hook — e2e drives the production view and composer transition. */
if (typeof window !== 'undefined') {
  (
    window as unknown as { __testActivateMainView?: (viewId: string) => boolean }
  ).__testActivateMainView = (viewId: string) => activateMainView(viewId, document);
  /* RN-7 — the header renders share / find from its store, not a class. */
  (
    window as unknown as { __testShowConversationActions?: (show: boolean) => void }
  ).__testShowConversationActions = (show: boolean) =>
    setTopbarState({ conversationActions: show });
}
