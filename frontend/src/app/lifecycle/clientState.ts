import { clearSharedProseCache } from '../../render/proseCache.ts';
import { clearSessionSaveQueue } from '../../session/saveState.ts';
import { cancelSessionLoadIntent } from '../../session/loadIntent.ts';
import { detailCache } from '../../session/detailCache.ts';
import { turnState } from '../../chat/turn/state.ts';
import { serverCache } from '../../session/serverCache.ts';
import { setAppMode, LAST_ACTIVE_ID_KEY } from '../../config/providers.ts';
import { resetProviderConfigForUser } from '../../config/providerConfig.service.ts';
import { resetCmdKSearchState } from '../../cmdk/cmdK.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { clearUserMemories } from './userMemory.ts';
import { resetExamSaveStateIfLoaded } from './examSaveReset.ts';
import { renderRecents } from '../../session/recentsView';

function attemptCleanup(
  context: string,
  cleanup: () => unknown,
  severity?: Parameters<typeof reportSwallow>[2],
) {
  try {
    cleanup();
  } catch (error) {
    reportSwallow(error, context, severity);
  }
}

function clearStorageKey(key: string, context: string) {
  attemptCleanup(context, () => localStorage.removeItem(key), 'expected');
}

function clearExamSaveState() {
  resetExamSaveStateIfLoaded();
}

function renderUserLists() {
  try {
    renderRecents();
  } catch (error) {
    reportSwallow(error, 'app/lifecycle.clearPerUser.renderRecents');
  }
}

/** Clear user-owned caches before a new user can see the application shell. */
export function clearPerUserClientState() {
  attemptCleanup('app/lifecycle.clearPerUser.sessionLoad', () => cancelSessionLoadIntent(true));
  attemptCleanup('app/lifecycle.clearPerUser.saveQueue', clearSessionSaveQueue);
  attemptCleanup('app/lifecycle.clearPerUser.renderCache', clearSharedProseCache);
  attemptCleanup('app/lifecycle.clearPerUser.detailCache', () => detailCache.clear());
  attemptCleanup('app/lifecycle.clearPerUser.serverCache', () => {
    if (Array.isArray(serverCache.sessions)) serverCache.sessions.length = 0;
  });
  attemptCleanup('app/lifecycle.clearPerUser.fetchFailed', () => {
    serverCache.fetchFailed = false;
  });
  attemptCleanup('app/lifecycle.clearPerUser.providerConfig', resetProviderConfigForUser);
  attemptCleanup('app/lifecycle.clearPerUser.cmdKIndex', resetCmdKSearchState);
  attemptCleanup('app/lifecycle.clearPerUser.examSave', clearExamSaveState);
  attemptCleanup('app/lifecycle.clearPerUser.userMemories', clearUserMemories);
  attemptCleanup('app/lifecycle.clearPerUser.pendingChat', () => {
    if (turnState.pendingChatContent !== undefined) turnState.pendingChatContent = null;
  });

  clearStorageKey('socrates-sessions-v2', 'app/lifecycle.clearPerUser.sessionsCache');
  clearStorageKey('socrates-api', 'app/lifecycle.clearPerUser.apiCache');
  clearStorageKey('socrates-projects', 'app/lifecycle.clearPerUser.projectsCache');
  clearStorageKey('socrates-provider-keys', 'app/lifecycle.clearPerUser.providerKeysCache');
  clearStorageKey('socrates-websearch', 'app/lifecycle.clearPerUser.websearchCache');
  clearStorageKey('socrates-appmode', 'app/lifecycle.clearPerUser.appmodeCache');
  attemptCleanup('app/lifecycle.clearPerUser.setAppMode', () => setAppMode('chat'));
  clearStorageKey(LAST_ACTIVE_ID_KEY, 'app/lifecycle.clearPerUser.lastActiveId');

  attemptCleanup('app/lifecycle.clearPerUser.refreshVisibleLists', renderUserLists);
}
