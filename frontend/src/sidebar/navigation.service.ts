import { sidebarHost, shellHost } from '../ui/shellHosts.ts';
import { pushHomeRoute, pushWorkspaceRoute, workspaceForPath } from '../app/router.ts';
import { activateMainView, getVisibleCoreView } from './mainViewController.ts';
import { getActiveDestination, setActiveDestination } from './navigation.store.ts';
import { DESTINATIONS, isPageDestination } from './navigation.destinations';
import { toggleSidebar, visibleDrawerOpener } from './sidebar.service';
import { isMobileViewport } from './breakpoints.ts';
import { cancelSessionLoadIntent } from '../session/loadIntent';
import type { SidebarNavKey } from '../react/sidebar/types';

type AccountPage = 'profile' | 'settings';

function isAccountPage(destination: SidebarNavKey): destination is AccountPage {
  return destination === 'profile' || destination === 'settings';
}

type NavigationDestination = Exclude<SidebarNavKey, null>;
type NavigationTarget = NavigationDestination | 'skills';
type DestinationOpener = () => void;
type NavigationAdapters = Partial<Record<NavigationTarget, DestinationOpener>> & {
  closePanels?: () => void;
};

let adapters: NavigationAdapters = {};
let routeListenersInstalled = false;
let homeReturnView = 'topicSetup';
let accountReturnFocus: HTMLElement | null = null;

function closeMobileSidebarAfterNavigation(destination: NavigationTarget): void {
  if (destination === 'more' || !isMobileViewport()) return;
  const sidebar = sidebarHost();
  if (sidebar && !sidebar.classList.contains('collapsed')) toggleSidebar();
}

export function registerNavigationAdapters(next: NavigationAdapters): void {
  adapters = next;
}

export function setActiveNav(destination: SidebarNavKey): void {
  setActiveDestination(destination);
}

export function openNav(name: string, options?: { fromRoute?: boolean }): void {
  if (!isPageDestination(name) && name !== 'more' && name !== 'skills') return;
  const destination = name as NavigationTarget;
  const fromRoute = options?.fromRoute === true;

  if (isPageDestination(destination)) {
    cancelSessionLoadIntent();
    const coreView = getVisibleCoreView(document);
    if (!shellHost(coreView)?.classList.contains('hidden')) homeReturnView = coreView;
    if (!fromRoute) pushWorkspaceRoute(destination, isAccountPage(destination));
    setActiveNav(destination);
    activateMainView(DESTINATIONS[destination].host, document);
  }
  if (destination !== 'more') adapters.closePanels?.();
  adapters[destination]?.();

  // Workspace destinations take over the main pane on phones, so dismiss
  // the drawer after navigation. More remains an in-drawer interaction.
  closeMobileSidebarAfterNavigation(destination);
}

export function openAccountPage(
  destination: AccountPage,
  trigger: HTMLElement | null = null,
): void {
  if (!isAccountPage(getActiveDestination())) {
    accountReturnFocus =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }
  openNav(destination);
}

export function closeAccountPage(): boolean {
  if (!isAccountPage(getActiveDestination())) return false;
  if (history.state?.accountPageEntry) {
    history.back();
  } else {
    exitPluginsView();
  }
  return true;
}

function restoreAccountFocus(): void {
  const trigger = accountReturnFocus;
  accountReturnFocus = null;
  // The account row still exists on phones, but navigation moved it into
  // the closed, inert drawer. Return to its visible opener, not document.body.
  const target = trigger?.closest('#sidebar[inert]') ? visibleDrawerOpener() : trigger;
  if (target?.isConnected) target.focus({ preventScroll: true });
}

export function exitPluginsView(): void {
  const fromAccountPage = isAccountPage(getActiveDestination());
  cancelSessionLoadIntent();
  activateMainView(homeReturnView, document);
  pushHomeRoute();
  setActiveNav(null);
  if (fromAccountPage) restoreAccountFocus();
}

export function syncWorkspaceRoute(): void {
  const fromAccountPage = isAccountPage(getActiveDestination());
  const destination = workspaceForPath(location.pathname);
  if (destination) {
    openNav(destination, { fromRoute: true });
  } else if (location.pathname === '/' && getActiveDestination() !== null) {
    // A history transition home restores the existing session; it must not
    // start a new chat or erase drafts. Query-based session loading stays
    // with the session owner.
    cancelSessionLoadIntent();
    activateMainView(homeReturnView, document);
    setActiveNav(null);
  }
  if (fromAccountPage && !isAccountPage(getActiveDestination())) restoreAccountFocus();
}

export function installNavigationRouteListeners(): void {
  if (routeListenersInstalled) return;
  routeListenersInstalled = true;
  window.addEventListener('popstate', syncWorkspaceRoute);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncWorkspaceRoute, { once: true });
  } else {
    setTimeout(syncWorkspaceRoute, 0);
  }
}
