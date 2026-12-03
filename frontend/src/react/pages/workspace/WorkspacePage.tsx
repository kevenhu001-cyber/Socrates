import { shellHost } from '../../../ui/shellHosts.ts';
import { createRootSlot } from '../../lib/boot/ownedRoot';
import { useWorkspaceSnapshot, useWorkspaceDispatch } from './workspace.hooks';
import { WorkspaceLoadingView } from './WorkspaceLoadingView';
import { PageErrorState } from '../../ui/page/PageErrorState';
import { PageShell } from '../../layout/PageShell';
import { i18n } from './workspaceUi';
import { loadLibraryData, loadProjectsData, loadPluginsData } from './workspace.service';
import { LibraryView } from './LibraryView';
import { ProjectsView } from './ProjectsView';
import { PluginsView } from './PluginsView';
import {
  DESTINATIONS,
  isWorkspacePage,
  type WorkspacePage as WorkspacePageKey,
} from '../../../sidebar/navigation.destinations';

export function WorkspacePage({ page }: { page: WorkspacePageKey }) {
  const snap = useWorkspaceSnapshot(page);
  const dispatch = useWorkspaceDispatch();

  const hasData =
    snap.page === 'library'
      ? Boolean(snap.data.files.length || snap.data.artifacts.length)
      : Boolean(snap.data.length);
  const waitingForContent = snap.loading && !hasData;
  if (waitingForContent && snap.page !== 'plugins') {
    return <WorkspaceLoadingView page={page} />;
  }
  const retry = { library: loadLibraryData, projects: loadProjectsData, plugins: loadPluginsData }[
    page
  ];
  const error = snap.error ? (
    <PageErrorState
      title={i18n('page.loadFailed', 'Could not load this page.')}
      compact={hasData && snap.error !== 'unauthorized'}
      retryLabel={i18n('common.retry', 'Retry')}
      onRetry={() => void retry()}
    />
  ) : null;
  if (error && (!hasData || snap.error === 'unauthorized')) {
    const title = {
      library: i18n('library.title', 'Library'),
      projects: i18n('projects.title', 'Projects'),
      plugins: i18n('plugins.title', 'Plugins'),
    }[page];
    return (
      <PageShell titleId={`workspace-error-${page}`} title={title}>
        {error}
      </PageShell>
    );
  }

  return (
    <>
      {error}
      {snap.page === 'library' ? <LibraryView data={snap.data} dispatch={dispatch} /> : null}
      {snap.page === 'projects' ? <ProjectsView projects={snap.data} dispatch={dispatch} /> : null}
      {snap.page === 'plugins' ? (
        <PluginsView
          plugins={snap.data}
          loading={waitingForContent}
          configured={snap.configured}
          openConnectorAvailable={snap.openConnectorAvailable}
          dispatch={dispatch}
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Mount / unmount helpers                                            */
/* ------------------------------------------------------------------ */

const roots = new Map<WorkspacePageKey, ReturnType<typeof createRootSlot>>();

export function mountWorkspacePage(page: WorkspacePageKey): void {
  if (!isWorkspacePage(page)) return;
  const panelId = DESTINATIONS[page].host;
  const panel = shellHost(panelId);
  if (!panel) {
    unmountWorkspacePage(page);
    return;
  }

  let root = roots.get(page);
  if (!root) {
    root = createRootSlot('workspace-page');
    roots.set(page, root);
  }
  root.mount(panel, <WorkspacePage page={page} />);
}

export function unmountWorkspacePage(page: WorkspacePageKey): void {
  const root = roots.get(page);
  if (root) {
    root.destroy();
    roots.delete(page);
  }
}
