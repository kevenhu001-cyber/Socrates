import { useEffect, type ReactNode } from 'react';
import { Button, SurfaceButton } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { i18n } from '../../ui/legacyI18n.ts';
import { getLegacyActions } from '../legacy/gateway.ts';
import { useNavigationStore } from '../../sidebar/navigation.store.ts';
import { closeSidebarOnMobile, dismissSidebarOnMobile } from '../../sidebar/sidebar.service.ts';
import { openNav } from '../../sidebar/navigation.service.ts';
import type { IconName } from '../icons/iconRegistry';
import { useSidebarStore } from '../../sidebar/sidebar.store.ts';
import { useMorePopoverStore } from '../../sidebar/morePopover.store.ts';
import { setMorePopoverOpen } from '../../sidebar/morePopover.ts';
import { MorePopover } from '../morePopover';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';
import { useLocaleRefresh } from '../rn/WebUiTheme';

type RailDestination = 'home' | 'library' | 'scheduled' | 'plugins' | 'more';

const RAIL_ITEMS: readonly {
  key: RailDestination;
  label: string;
  i18nKey: string;
  icon: IconName;
}[] = [
  { key: 'home', label: 'Home', i18nKey: 'sidebar.rail.home', icon: 'home' },
  { key: 'library', label: 'Library', i18nKey: 'sidebar.nav.library', icon: 'library' },
  { key: 'scheduled', label: 'Tasks', i18nKey: 'sidebar.nav.scheduled', icon: 'clock' },
  { key: 'plugins', label: 'Plugins', i18nKey: 'sidebar.nav.plugins', icon: 'puzzle' },
  { key: 'more', label: 'More', i18nKey: 'sidebar.nav.more', icon: 'more' },
];

function labelFor(i18nKey: string, fallback: string): string {
  return i18n(i18nKey, fallback);
}

function RailButton({
  id,
  label,
  i18nKey,
  icon,
  active,
  expanded,
  onClick,
}: Readonly<{
  id: string;
  label: string;
  i18nKey: string;
  icon: IconName;
  active?: boolean;
  expanded?: boolean;
  onClick: () => void;
}>) {
  return (
    <Button
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`sidebar-mobile-rail-btn${active ? ' is-active' : ''}`}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      aria-expanded={expanded}
      data-i18n-aria={i18nKey}
      title={label}
      data-i18n-title={i18nKey}
      onClick={onClick}
    >
      <Icon name={icon} size={20} />
    </Button>
  );
}

/** The mobile icon strip is shown with the reference's 275px navigation pane. */
export function SidebarRail({ account }: Readonly<{ account: ReactNode }>) {
  useLocaleRefresh();
  const mobile = useMobileViewport();
  const open = useSidebarStore((state) => state.isOpen);
  const active = useNavigationStore((state) => state.activeDestination);
  const moreOpen = useMorePopoverStore((state) => state.isOpen);
  useEffect(() => {
    if (mobile && !open && moreOpen) setMorePopoverOpen(false);
  }, [mobile, moreOpen, open]);
  if (!mobile || !open) return null;

  const closeLabel = labelFor('chrome.closeSidebar', 'Close sidebar');
  return (
    <div className="sidebar-mobile-rail">
      <nav
        className="sidebar-mobile-rail-actions"
        aria-label={i18n('sidebar.rail.navigation', 'Quick navigation')}
      >
        <RailButton
          id="sidebarRailClose"
          label={closeLabel}
          i18nKey="chrome.closeSidebar"
          icon="panel"
          onClick={() => dismissSidebarOnMobile()}
        />
        {RAIL_ITEMS.map((item) => {
          const id = `sidebarRail${item.key[0].toUpperCase()}${item.key.slice(1)}`;
          const label = labelFor(item.i18nKey, item.label);
          if (item.key === 'more') {
            return (
              <MorePopover
                key={item.key}
                open={moreOpen}
                onOpenChange={setMorePopoverOpen}
                spill
                trigger={
                  <SurfaceButton
                    id={id}
                    type="button"
                    data-ui-variant="ghost"
                    data-ui-size="icon-sm"
                    className={`sidebar-mobile-rail-btn${moreOpen ? ' is-active' : ''}`}
                    aria-label={label}
                    aria-expanded={moreOpen}
                    data-i18n-aria={item.i18nKey}
                    title={label}
                    data-i18n-title={item.i18nKey}
                  >
                    <Icon name={item.icon} size={20} />
                  </SurfaceButton>
                }
              />
            );
          }
          return (
            <RailButton
              key={item.key}
              id={id}
              label={label}
              i18nKey={item.i18nKey}
              icon={item.icon}
              active={item.key === 'home' ? active === null : active === item.key}
              onClick={() => {
                if (item.key === 'home') {
                  void getLegacyActions()
                    .navigation.startNewChat()
                    .then((started) => {
                      if (started) closeSidebarOnMobile();
                    });
                } else {
                  openNav(item.key);
                }
              }}
            />
          );
        })}
        <span className="sidebar-mobile-rail-divider" aria-hidden="true" />
      </nav>
      <div className="sidebar-mobile-rail-account">{account}</div>
    </div>
  );
}
