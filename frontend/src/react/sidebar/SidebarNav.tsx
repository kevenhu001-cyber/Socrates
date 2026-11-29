import { Button } from '../ui/v3/button';
import { Icon } from '../../legacy/Icon';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import type { Root } from 'react-dom/client';
import { WebUiTheme, useLocaleRefresh } from '../rn/WebUiTheme';

import { getLegacyActions } from '../legacy/gateway.ts';
import { i18n } from '../../ui/legacyI18n.ts';
import { closeSidebarOnMobile } from '../../sidebar/sidebar.service';
import { openNav } from '../../sidebar/navigation.service';
import { useNavigationStore } from '../../sidebar/navigation.store';
import { SidebarNavButton } from './SidebarNavButton';
import { BUTTONS, NAV_ID } from './sidebarNav.items';
import { useMorePopoverStore } from '../../sidebar/morePopover.store.ts';
import { SidebarSectionLabel } from '@socrates/ui/shell';

export function SidebarNav() {
  useLocaleRefresh();
  const active = useNavigationStore((state) => state.activeDestination);
  const moreOpen = useMorePopoverStore((state) => state.isOpen);

  return (
    <WebUiTheme>
      {BUTTONS.map((button) => {
        const isActive = active === button.key;
        const navigation = (
          <SidebarNavButton
            key={button.key}
            item={button}
            active={isActive}
            expanded={button.key === 'more' ? moreOpen : undefined}
            onClick={() => {
              if (button.key === 'new') {
                void getLegacyActions()
                  .navigation.startNewChat()
                  .then((started) => {
                    if (started) closeSidebarOnMobile();
                  });
              } else if (button.key === 'search') {
                closeSidebarOnMobile();
                getLegacyActions().cmdK.openCmdK();
              } else if (button.key === 'skills') {
                getLegacyActions().navigation.openPromptTemplatesModal();
              } else {
                openNav(button.key);
              }
            }}
          />
        );
        if (button.key !== 'projects') return navigation;
        return (
          <div className="sidebar-project-nav" key={button.key}>
            <SidebarSectionLabel hostStyle="sidebar-project-heading" i18nKey="sidebar.nav.projects">
              {i18n('sidebar.nav.projects', 'Projects')}
            </SidebarSectionLabel>
            {navigation}
            <Button
              variant="ghost"
              size="icon-sm"
              className="sidebar-project-create"
              data-i18n-aria="projects.create"
              data-i18n-title="projects.create"
              aria-label={i18n('projects.create', 'Create project')}
              title={i18n('projects.create', 'Create project')}
              onClick={() => {
                openNav('projects');
                void import('../pages/workspace/workspace.dialogs')
                  .then(({ openProjectForm }) => openProjectForm())
                  .catch(() =>
                    getLegacyActions().messages.showToast?.(
                      i18n(
                        'sidebar.projectOpenFailed',
                        'Could not open the project form. Please try again.',
                      ),
                    ),
                  );
              }}
            >
              <Icon name="plus" />
            </Button>
          </div>
        );
      })}
    </WebUiTheme>
  );
}

export interface SidebarNavHandle {
  nav: HTMLElement;
  root: Root;
  destroy: () => void;
}

/**
 * Mount React into the stable `#sidebarNav` host. Idempotent — a
 * second call returns the existing handle. The nav element itself is
 * preserved (same id, same `aria-label`, same nav DOM siblings); React
 * owns its full child tree. The /admin operator
 * console is intentionally NOT a sidebar destination: it is a
 * standalone page reached by direct URL (legacy WORKSPACE_ROUTES +
 * openAdmin), so the admin surface is not advertised in the nav.
 *
 * Callers claim the element through the module-private ownership registry.
 * React reads active destination state from the typed navigation store.
 */
export function mountSidebarNav(): SidebarNavHandle | null {
  const nav = document.getElementById(NAV_ID);
  if (!nav) return null;
  return { nav, ...mountOwnedRoot(nav, 'sidebar-nav', <SidebarNav />) };
}
