import { Tooltip } from '@openai/apps-sdk-ui/components/Tooltip';
import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect } from 'react';
import { PageIconButton } from '../ui/page/PageIconAction';
import { Icon } from '../icons/Icon';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import type { Root } from 'react-dom/client';
import { WebUiTheme, useLocaleRefresh } from '../rn/WebUiTheme';

import { getLegacyActions } from '../legacy/gateway.ts';
import { i18n } from '../../ui/legacyI18n.ts';
import { closeSidebarOnMobile } from '../../sidebar/sidebar.service';
import { openNav } from '../../sidebar/navigation.service';
import { useNavigationStore } from '../../sidebar/navigation.store';
import { useSidebarStore } from '../../sidebar/sidebar.store.ts';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';
import { SidebarNavButton } from './SidebarNavButton';
import { BUTTONS, NAV_ID, navButtonId, type NavButtonSpec } from './sidebarNav.items';
import { useMorePopoverStore } from '../../sidebar/morePopover.store.ts';
import { setMorePopoverOpen } from '../../sidebar/morePopover.ts';
import { MorePopover, isMoreDestination } from '../morePopover';

export function SidebarNav() {
  useLocaleRefresh();
  const active = useNavigationStore((state) => state.activeDestination);
  const moreOpen = useMorePopoverStore((state) => state.isOpen);
  const sidebarOpen = useSidebarStore((state) => state.isOpen);
  const mobile = useMobileViewport();
  const secondary = isMoreDestination(active) ? active : null;

  useEffect(() => {
    if (mobile && !sidebarOpen && moreOpen) setMorePopoverOpen(false);
  }, [mobile, sidebarOpen, moreOpen]);

  const renderButton = (button: NavButtonSpec) => {
    const navigation = (
      <SidebarNavButton
        key={button.key}
        id={navButtonId(button.key)}
        item={button}
        active={
          active === button.key ||
          (button.key === 'more' && secondary !== null)
        }
        expanded={button.key === 'more' ? moreOpen : undefined}
        trailing={
          button.key === 'search' ? (
            <kbd className="sidebar-nav-kbd" aria-hidden="true">
              {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
            </kbd>
          ) : undefined
        }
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
          } else if (button.key !== 'more') {
            openNav(button.key);
          }
        }}
      />
    );
    if (button.key === 'more') {
      return (
        <MorePopover
          key={button.key}
          open={moreOpen}
          onOpenChange={setMorePopoverOpen}
          trigger={navigation}
          current={secondary}
        />
      );
    }
    if (button.key !== 'projects') return navigation;
    const createProjectLabel = i18n('projects.create', 'Create project');
    return (
      <div className="sidebar-project-nav" key={button.key}>
        {navigation}
        <Tooltip content={mobile ? null : createProjectLabel} side="right" compact>
          <PageIconButton
            className="sidebar-project-create"
            data-i18n-aria="projects.create"
            aria-label={createProjectLabel}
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
            <Icon name="folderPlus" />
          </PageIconButton>
        </Tooltip>
      </div>
    );
  };

  return <WebUiTheme>{BUTTONS.map(renderButton)}</WebUiTheme>;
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
  const nav = shellHost(NAV_ID);
  if (!nav) return null;
  return { nav, ...mountOwnedRoot(nav, 'sidebar-nav', <SidebarNav />) };
}
