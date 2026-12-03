import { shellHost } from '../../ui/shellHosts.ts';
import { Fragment, useEffect, useState } from 'react';
import { Button } from '../ui/v3/button';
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
import {
  BUTTONS,
  NAV_GROUPS,
  NAV_ID,
  navButtonId,
  type NavButtonSpec,
  type NavGroupKey,
} from './sidebarNav.items';
import { useMorePopoverStore } from '../../sidebar/morePopover.store.ts';
import { setMorePopoverOpen } from '../../sidebar/morePopover.ts';
import { MorePopover } from '../morePopover';
import { reportSwallow } from '../../util/reportSwallow';

/**
 * Group collapse is a per-device reading preference, not account state: the
 * rail is dense on a laptop and roomy on a phone, so each browser remembers
 * its own shape. `true` means the group is folded; a missing key is open.
 */
const GROUP_STATE_KEY = 'socrates-sidebar-groups-v1';

type CollapsedGroups = Record<NavGroupKey, boolean>;

const GROUPS_OPEN: CollapsedGroups = { chats: false, workspace: false, explore: false };

function readCollapsedGroups(): CollapsedGroups {
  try {
    const raw = localStorage.getItem(GROUP_STATE_KEY);
    if (!raw) return GROUPS_OPEN;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return GROUPS_OPEN;
    const value = parsed as Record<string, unknown>;
    return {
      chats: value.chats === true,
      workspace: value.workspace === true,
      explore: value.explore === true,
    };
  } catch {
    return GROUPS_OPEN;
  }
}

function persistCollapsedGroups(next: CollapsedGroups): void {
  try {
    localStorage.setItem(GROUP_STATE_KEY, JSON.stringify(next));
  } catch (error) {
    // Private browsing and embedded contexts may block storage; the toggle
    // still works for this session.
    reportSwallow(error, 'react/sidebar/SidebarNav.persistGroups', 'expected');
  }
}

const GROUP_ORDER: readonly NavGroupKey[] = ['chats', 'workspace', 'explore'];

export function SidebarNav() {
  useLocaleRefresh();
  const active = useNavigationStore((state) => state.activeDestination);
  const moreOpen = useMorePopoverStore((state) => state.isOpen);
  const sidebarOpen = useSidebarStore((state) => state.isOpen);
  const mobile = useMobileViewport();
  const [collapsedGroups, setCollapsedGroups] = useState(readCollapsedGroups);

  useEffect(() => {
    if (mobile && !sidebarOpen && moreOpen) setMorePopoverOpen(false);
  }, [mobile, sidebarOpen, moreOpen]);

  /* A route change can land inside a folded group (settings, a plugin
     detail, the command palette). Reveal that group once, without turning
     an explicit fold of the current destination back into an open group on
     every render. */
  useEffect(() => {
    if (!active) return;
    const group = BUTTONS.find((button) => button.key === active)?.group;
    if (!group) return;
    setCollapsedGroups((current) => {
      if (!current[group]) return current;
      const next = { ...current, [group]: false };
      persistCollapsedGroups(next);
      return next;
    });
  }, [active]);

  const toggleGroup = (key: NavGroupKey) => {
    setCollapsedGroups((current) => {
      const next = { ...current, [key]: !current[key] };
      persistCollapsedGroups(next);
      return next;
    });
  };

  const renderButton = (button: NavButtonSpec) => {
    const navigation = (
      <SidebarNavButton
        key={button.key}
        id={navButtonId(button.key)}
        item={button}
        active={active === button.key}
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
          } else if (button.key !== 'more') {
            openNav(button.key);
          }
        }}
      />
    );
    if (button.key === 'more') {
      return <MorePopover open={moreOpen} onOpenChange={setMorePopoverOpen} trigger={navigation} />;
    }
    if (button.key !== 'projects') return navigation;
    return (
      <div className="sidebar-project-nav" key={button.key}>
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
  };

  return (
    <WebUiTheme>
      {GROUP_ORDER.map((groupKey) => {
        const group = NAV_GROUPS[groupKey];
        const items = BUTTONS.filter((button) => button.group === groupKey);
        /* The 52px rail has no labels to toggle: force every group open so
           its icons stay in one vertical strip, and restore the reader's
           folds when the sidebar expands again. */
        const collapsed = !mobile && sidebarOpen && collapsedGroups[groupKey];
        const bodyId = `sidebarNavGroup-${groupKey}`;
        return (
          <section className="sidebar-nav-group" key={groupKey} data-nav-group={groupKey}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="sidebar-nav-group-label"
              data-nav-group={groupKey}
              aria-expanded={!collapsed}
              aria-controls={bodyId}
              onClick={() => toggleGroup(groupKey)}
            >
              <span>{i18n(group.i18nKey, group.label)}</span>
              <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={14} />
            </Button>
            <div className="sidebar-nav-group-body" id={bodyId} hidden={collapsed}>
              {items.map((button) => (
                <Fragment key={button.key}>{renderButton(button)}</Fragment>
              ))}
            </div>
          </section>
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
  const nav = shellHost(NAV_ID);
  if (!nav) return null;
  return { nav, ...mountOwnedRoot(nav, 'sidebar-nav', <SidebarNav />) };
}
