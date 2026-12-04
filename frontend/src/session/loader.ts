/* session/loader.ts — lightweight session boundary.
 *
 * The full history/exam restore pipeline is intentionally behind a dynamic
 * import. New-chat/session bootstrap needs only resetSessionTransients() and
 * setCurrentSessionId(), so keeping the old all-in-one loader on the static
 * graph made ordinary cold boot pay for history restoration it might never
 * use.
 *
 * loader.impl.ts is an exact implementation copy of the previous loader. The
 * facade keeps public import paths stable while moving its heavy dependency
 * graph to first session restore/switch.
 */
import { dispatchPatches, dispatchSession } from '../store/index.ts';
import { turnState } from '../chat/turn/state.ts';
import { clearComposer } from '../composer/controller.ts';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { reportSwallow } from '../util/reportSwallow.ts';
import type { LoadedSession } from './loader.impl.ts';
import { runSessionLoadIntent } from './loadIntent';
import { showToast } from '../ui/toast';
import { t } from '../i18n/index';

export type { LoadedSession, ExamDataShape } from './loader.impl.ts';
export type { ExamQuestion } from '../exam/types.ts';
import { clearActiveTemplate as clearTemplate } from '../chat/templateSlash.ts';

type LoaderImpl = typeof import('./loader.impl.ts');

let _loaderImport: Promise<LoaderImpl> | null = null;

function loadLoaderImpl(): Promise<LoaderImpl> {
  if (!_loaderImport) {
    _loaderImport = import('./loader.impl.ts');
    _loaderImport.catch(function (error) {
      _loaderImport = null;
      console.error('[session-loader] failed to load restore runtime', error);
    });
  }
  return _loaderImport;
}

function clearActiveTemplate(): void {
  try {
    clearTemplate();
  } catch (error) {
    reportSwallow(error, 'session/loader.clearActiveTemplate');
  }
}

/* F2c — this is hot-path state cleanup used by both new-chat startup and
 * history switching. It stays synchronous and dependency-light; do not move
 * it behind the restore chunk. */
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
  } catch (error) {
    reportSwallow(error, 'session/loader.resetSessionTransients');
  }
  try {
    if (turnState.pendingChatContent !== undefined) turnState.pendingChatContent = null;
  } catch (error) {
    reportSwallow(error, 'session/loader.resetSessionTransients~3');
  }
  try {
    if (turnState.pendingAttachments !== undefined) turnState.pendingAttachments = null;
  } catch (error) {
    reportSwallow(error, 'session/loader.resetSessionTransients~4');
  }
  try {
    clearActiveTemplate();
  } catch (error) {
    reportSwallow(error, 'session/loader.resetSessionTransients~5');
  }
}

/* F2d — synchronous session-id update used while creating a fresh session.
 * Keeping this helper here prevents chat/sessionBootstrap from retaining the
 * full restore runtime dependency graph. */
export function setCurrentSessionId(id: string | null, silent?: boolean): void {
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: id });
  if (!silent) publishReactChatRuntime({ type: 'state-synced', reason: 'session-id-changed' });
}

/** Full server-backed session restore; loaded only when actually requested. */
export function loadSession(id: string): Promise<void> {
  return runSessionLoadIntent(async (isCurrent) => {
    try {
      const module = await loadLoaderImpl();
      if (isCurrent()) await module.loadSession(id);
    } catch (error) {
      // A click handler may not await the facade. Keep the old conversation
      // usable and announce failures only for the latest invocation.
      if (isCurrent()) {
        reportSwallow(error, 'session/loader.loadSession');
        showToast(
          t('session.loadFailed').replace(
            '{msg}',
            error instanceof Error ? error.message : String(error),
          ),
          { variant: 'error' },
        );
      }
    }
  });
}

/** Exam-session restore shares the same deferred restore runtime. */
export function loadExamSession(session: LoadedSession): Promise<void> {
  return runSessionLoadIntent(async (isCurrent) => {
    const module = await loadLoaderImpl();
    if (isCurrent()) await module.loadExamSession(session, isCurrent);
  });
}

export function reattachPendingTurn(sessionId: string): Promise<void> {
  return loadLoaderImpl().then(function (module) {
    return module.reattachPendingTurn(sessionId);
  });
}
