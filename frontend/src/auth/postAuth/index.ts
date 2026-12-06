import { dispatchSession } from '../../store/index.ts';
import { drainMessageOutbox } from '../../session/mutationOutbox.ts';
import {
  getChatIdFromURL,
  getExamIdFromURL,
  setChatIdInURL,
  setExamIdInURL,
} from '../../session/store.ts';
import { loadSession } from '../../session/loader.ts';
import { loadUserMemories, publishSidebarChrome } from '../../state/profile.ts';
import { refreshApiConfig, syncAppModeUI, syncSidebarForMode } from '../../config/providers.ts';
import { syncWorkspaceRoute } from '../../sidebar/navigation.service.ts';
import { toggleShareBtn } from '../../share/share.ts';
import { renderGreeting } from '../../app/lifecycle/greeting.js';
import { activateMainView } from '../../sidebar/mainViewController.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { isInAuthGraceWindow } from '../../auth/sessionIdentity.ts';
import { clearPerUserClientState } from '../../app/lifecycle/index.ts';
import { saveCurrentSession } from '../../session/persistence.ts';
import { fetchWithAuthGraceRetry, restoreRoutedSession } from './flow.ts';
import { migrateLegacyStorage } from './migration.ts';
import { renderRecents } from '../../session/recentsView';
import { restoreComposerReloadDrafts } from '../../composer/reloadDrafts.ts';
import { refreshServerSessions } from '../../session/recents.ts';

/** Legacy boot hooks still published on the window by app entry. */
interface PostAuthLegacyWindow extends Window {
  initialLoad?: () => void;
}

function clearPreviousUserState(): void {
  try {
    clearPerUserClientState();
  } catch (error) {
    reportSwallow(error, 'auth/postAuth.clearPreviousUserState');
  }
}

function replayQueuedMessageEdits(): void {
  try {
    Promise.resolve(drainMessageOutbox())
      .then((count) => {
        if (count > 0) {
          try {
            saveCurrentSession();
          } catch (error) {
            reportSwallow(error, 'auth/postAuth.drainOutbox.saveCurrentSession');
          }
        }
      })
      .catch((error) => reportSwallow(error, 'auth/postAuth.drainOutbox'));
  } catch (error) {
    reportSwallow(error, 'auth/postAuth.drainOutbox.start');
  }
}

async function fetchBootstrapData(): Promise<void> {
  const isInGraceWindow = () => isInAuthGraceWindow();
  await Promise.all([
    // Own the call directly. This used to read a window hook that app entry
    // no longer publishes, which left the boot-prefetched Recents list
    // unread and the sidebar empty after every sign-in.
    fetchWithAuthGraceRetry(refreshServerSessions, { isInGraceWindow }),
    fetchWithAuthGraceRetry(refreshApiConfig, { isInGraceWindow }),
    loadUserMemories().catch(() => null),
  ]);
}

function refreshAuthenticatedUi(): void {
  publishSidebarChrome();
  try {
    renderGreeting();
  } catch (error) {
    reportSwallow(error, 'auth/postAuth.greeting');
  }
  renderRecents();
  syncAppModeUI();
  syncSidebarForMode();
}

async function restoreSessionFromCurrentUrl(): Promise<void> {
  await restoreRoutedSession({
    chatId: getChatIdFromURL(),
    examId: getExamIdFromURL(),
    loadSession,
    onChatFailure: () => {
      dispatchSession({ type: 'session/set', key: 'currentSessionId', value: null });
      setChatIdInURL(null);
      document.documentElement.removeAttribute('data-routed-session');
      activateMainView('topicSetup', document);
    },
    onExamFailure: () => {
      dispatchSession({ type: 'session/set', key: 'currentSessionId', value: null });
      setExamIdInURL(null);
      document.documentElement.removeAttribute('data-routed-session');
      activateMainView('topicSetup', document);
    },
  });
}

function triggerInitialLoad(): void {
  const win = window as PostAuthLegacyWindow;
  if (typeof win.initialLoad === 'function') {
    win.initialLoad();
    return;
  }
  renderRecents();
}

/** Load user-owned data and restore any chat/exam route after authentication. */
export async function afterAuthEnter(): Promise<void> {
  toggleShareBtn();
  clearPreviousUserState();
  replayQueuedMessageEdits();
  await migrateLegacyStorage();
  const chatId = getChatIdFromURL();
  const examId = getExamIdFromURL();
  if (chatId) {
    try {
      activateMainView('chatView', document);
    } catch (e) {
      reportSwallow(e, 'auth/postAuth.activateChatView');
    }
  } else if (examId) {
    try {
      const { mountExamView } = await import('../../react/exam/mount.tsx');
      mountExamView();
      activateMainView('examView', document);
    } catch (e) {
      reportSwallow(e, 'auth/postAuth.activateExamView');
    }
  }
  const restorePromise = restoreSessionFromCurrentUrl();
  await fetchBootstrapData();
  refreshAuthenticatedUi();
  await restorePromise;
  restoreComposerReloadDrafts();
  triggerInitialLoad();
  syncWorkspaceRoute();
}
