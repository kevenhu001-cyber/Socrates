import { toggleMorePopover } from './morePopover.ts';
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
import { activateMainView } from './mainViewController.ts';
import { DESTINATIONS } from './navigation.destinations';
import { loadSettingsPage } from '../react/settings/settings.preload';
import { publishProfileSnapshot } from '../state/profile.ts';

function closeAllPanels(): void {
  setSidebarPanelView('recents');
}

function openCreation(name: 'images' | 'assistants' | 'sites'): void {
  void import('../react/creation/creationSurfaceHost.tsx')
    .then(({ mountCreationSurface }) => {
      if (getActiveDestination() !== name) return;
      mountCreationSurface(name);
      if (getActiveDestination() !== name) return;
      activateMainView(DESTINATIONS[name].host, document);
    })
    .catch((error) => {
      reportSwallow(error, 'sidebar/navigation.openCreation');
    });
}

function openLibrary(): void {
  mountWorkspacePage('library');
  void loadLibraryData();
}

function openProjects(): void {
  mountWorkspacePage('projects');
  void loadProjectsData();
}

function openScheduled(): void {
  mountScheduledPage(loadScheduledTasks);
}

function openPlugins(): void {
  ensureConnectorIcons();
  mountWorkspacePage('plugins');
  restoreConnectorReturnContext();
  void loadPluginsData();
}

function openExam(): void {
  void import('../exam/index.ts')
    .then((module) => module.openExamPanel())
    .catch((error) => {
      reportSwallow(error, 'sidebar/navigation.openExam');
    });
}

function openAdmin(): void {
  mountAdminPage();
}

function openMore(): void {
  try {
    toggleMorePopover();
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
