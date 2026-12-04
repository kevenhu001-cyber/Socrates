import { openMorePopover } from './morePopover.ts';
import { openPromptTemplatesModal } from '../prompts/promptTemplates.ts';
import {
  mountAdminPage,
  mountScheduledPage,
  mountWorkspacePage,
} from '../react/lib/boot/pageMounts.ts';
import { registerNavigationAdapters, installNavigationRouteListeners } from './navigation.service';
import { reportSwallow } from '../util/reportSwallow.ts';
import { loadPage } from '../react/lib/boot/pageLoader.ts';
import {
  loadLibraryData,
  loadPluginsData,
  loadProjectsData,
} from '../react/pages/workspace/workspace.service';
import { loadScheduledTasks } from '../react/pages/scheduled/scheduled.service';
import { restoreConnectorReturnContext } from './nav.ts';
import { ensureConnectorIcons } from './connectorIconLoader.ts';
import { getActiveDestination } from './navigation.store';
import { setSidebarPanelView } from './sidebar.store';
import { DESTINATIONS } from './navigation.destinations';
import { loadSettingsPage } from '../react/settings/settings.preload';
import { publishProfileSnapshot } from '../state/profile.ts';

function closeAllPanels(): void {
  setSidebarPanelView('recents');
}

function isCurrentPage(name: 'images' | 'assistants' | 'sites' | 'exam'): boolean {
  return (
    getActiveDestination() === name &&
    document.documentElement.dataset.mainView === DESTINATIONS[name].host
  );
}

function openCreation(name: 'images' | 'assistants' | 'sites'): void {
  // The navigation service already activated the page. Use the common loader
  // for delayed loading/error feedback; never replay a stale activation.
  void loadPage(DESTINATIONS[name].host, async () => {
    const { mountCreationSurface } = await import('../react/creation/creationSurfaceHost.tsx');
    return () => mountCreationSurface(name);
  });
}

function openLibrary(): void {
  void loadLibraryData();
  mountWorkspacePage('library');
}

function openProjects(): void {
  void loadProjectsData();
  mountWorkspacePage('projects');
}

function openScheduled(): void {
  mountScheduledPage(loadScheduledTasks);
}

function openPlugins(): void {
  ensureConnectorIcons();
  void loadPluginsData();
  mountWorkspacePage('plugins');
  restoreConnectorReturnContext();
}

function openExam(): void {
  void import('../exam/index.ts')
    .then((module) => {
      if (isCurrentPage('exam')) return module.openExamPanel(() => isCurrentPage('exam'));
    })
    .catch((error) => {
      reportSwallow(error, 'sidebar/navigation.openExam');
    });
}

function openAdmin(): void {
  mountAdminPage();
}

function openMore(): void {
  try {
    openMorePopover();
  } catch (error) {
    reportSwallow(error, 'sidebar/navigation.openMore');
  }
}

registerNavigationAdapters({
  library: openLibrary,
  projects: openProjects,
  scheduled: openScheduled,
  plugins: openPlugins,
  images: () => openCreation('images'),
  assistants: () => openCreation('assistants'),
  sites: () => openCreation('sites'),
  exam: openExam,
  admin: openAdmin,
  settings: () => {
    publishProfileSnapshot();
    void loadPage(DESTINATIONS.settings.host, async () => {
      const { mountSettingsPage } = await loadSettingsPage();
      return () => mountSettingsPage();
    });
  },
  profile: () => {
    publishProfileSnapshot();
    void loadPage(DESTINATIONS.profile.host, async () => {
      const { mountProfilePage } = await import('../react/profile/ProfilePage');
      return () => mountProfilePage();
    });
  },
  more: openMore,
  skills: openPromptTemplatesModal,
  closePanels: closeAllPanels,
});

installNavigationRouteListeners();
