import { Button } from '../ui/v3/button';
import { Icon } from '../../legacy/Icon';
import type { IconName } from '../../legacy/iconRegistry';
import { t } from '../../ui/legacyI18n.ts';
import { getLegacyActions } from '../legacy/gateway.ts';
import { openNav } from '../../sidebar/navigation.service';
import { useNavigationStore } from '../../sidebar/navigation.store';
import { useMorePopoverStore } from '../../sidebar/morePopover.store.ts';
import { toggleMorePopover } from '../../sidebar/morePopover.ts';
import { closeSidebarOnMobile, dismissSidebarOnMobile } from '../../sidebar/sidebar.service.ts';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { useMobileViewport } from './useMobileViewport.ts';
import { SidebarAccountMenu } from './SidebarFooter';

export const RAIL_MORE_ID = 'sidebarRailMore';

type RailDestination = 'library' | 'scheduled' | 'plugins';

interface RailItem {
  key: 'home' | RailDestination;
  icon: IconName;
  i18nKey: string;
  fallback: string;
}

/* Only destinations Socrates actually has (2026-11-29 reference rail:
   home · pages · tasks · plugins · more). The reference's apps grid and
   background-task ring have no Socrates counterpart and are left out. */
const ITEMS: readonly RailItem[] = [
  { key: 'home', icon: 'home', i18nKey: 'sidebar.rail.home', fallback: 'Home' },
  { key: 'library', icon: 'library', i18nKey: 'sidebar.nav.library', fallback: 'Library' },
  { key: 'scheduled', icon: 'clock', i18nKey: 'sidebar.nav.scheduled', fallback: 'Scheduled' },
  { key: 'plugins', icon: 'puzzle', i18nKey: 'sidebar.nav.plugins', fallback: 'Plugins' },
];

function label(key: string, fallback: string): string {
  const value = t(key);
  return value && value !== key ? value : fallback;
}

/**
 * Phone drawer icon rail (2026-11-29 ChatGPT reference): a 50px column at
 * the drawer's leading edge with the drawer toggle, the primary
 * destinations, the 更多 popover and the account avatar at its foot. The
 * panel beside it keeps 新聊天, 项目 and 最近. Desktop keeps its own
 * collapsible sidebar, so the rail renders nothing there.
 */
export function SidebarRail() {
  useLocaleRefresh();
  const isMobile = useMobileViewport();
  const active = useNavigationStore((state) => state.activeDestination);
  const moreOpen = useMorePopoverStore((state) => state.isOpen);
  if (!isMobile) return null;
  const toggleLabel = label('chrome.closeSidebar', 'Close sidebar');
  const moreLabel = label('sidebar.nav.more', 'More');
  return (
    <nav className="sidebar-rail-nav" aria-label={label('chrome.primaryNav', 'Primary navigation')}>
      <Button
        variant="ghost"
        className="sidebar-rail-btn sidebar-rail-toggle"
        aria-label={toggleLabel}
        title={toggleLabel}
        aria-controls="sidebar"
        onClick={() => dismissSidebarOnMobile()}
      >
        <Icon name="panel" size={20} />
      </Button>
      {ITEMS.map((item) => {
        const isActive = item.key === 'home' ? active === null : active === item.key;
        const text = label(item.i18nKey, item.fallback);
        return (
          <Button
            key={item.key}
            variant="ghost"
            className="sidebar-rail-btn"
            data-rail={item.key}
            data-active={isActive ? 'true' : 'false'}
            aria-current={isActive ? 'page' : undefined}
            aria-label={text}
            title={text}
            onClick={() => {
              if (item.key === 'home') getLegacyActions().navigation.startNewChat();
              else openNav(item.key);
              closeSidebarOnMobile();
            }}
          >
            <Icon name={item.icon} size={20} />
          </Button>
        );
      })}
      <Button
        variant="ghost"
        id={RAIL_MORE_ID}
        className="sidebar-rail-btn"
        data-rail="more"
        aria-label={moreLabel}
        title={moreLabel}
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        onClick={() => toggleMorePopover()}
      >
        <Icon name="more" size={20} />
      </Button>
      <span className="sidebar-rail-spacer" aria-hidden="true" />
      <SidebarAccountMenu compact />
    </nav>
  );
}
