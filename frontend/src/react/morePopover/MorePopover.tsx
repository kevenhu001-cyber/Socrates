import type { ReactElement } from 'react';
import { t as translate } from '../../ui/legacyI18n.ts';
import { useIncognito } from '../app-mode/useIncognito.ts';
import { DeferredMenu } from '../menu/DeferredMenu';
import { preloadSettingsPage } from '../settings/settings.preload.ts';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import { sidebarIcons } from '../../sidebar/sidebarIcons';
import { useMorePopoverDispatch } from './morePopover.store';
import type { MorePopoverAction } from './types';
import type { SidebarNavKey } from '../sidebar/types';
import { Icon } from '../icons/Icon';

const POPOVER_ID = 'moreNavPopover';

type MenuRuntime = typeof import('../menu/FoundationMenu');
type MenuItem = MenuRuntime['FoundationMenuItem'];

interface MenuItemSpec {
  action: MorePopoverAction;
  labelKey: string;
  labelFallback: string;
  icon: string;
  danger?: boolean;
}

const SHORTCUTS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10"/></svg>';
const EXAM_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M9 12l2 2 4-4M8 3h8"/></svg>';
const INCOGNITO_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16M7 11l1.5-6h7l1.5 6"/><circle cx="8" cy="16" r="2.8"/><circle cx="16" cy="16" r="2.8"/><path d="M10.8 16h2.4"/></svg>';
const DISPLAY_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h8M15 8h6M3 16h4M11 16h10"/><circle cx="13" cy="8" r="2"/><circle cx="9" cy="16" r="2"/></svg>';
const SETTINGS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';

const ITEMS: MenuItemSpec[] = [
  {
    action: 'skills',
    labelKey: 'sidebar.nav.skills',
    labelFallback: 'Skills',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="2"/><circle cx="17" cy="7" r="4"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="m3 21 4-7 4 7z"/></svg>',
  },
  {
    action: 'images',
    labelKey: 'sidebar.nav.images',
    labelFallback: 'Images',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
  },
  {
    action: 'assistants',
    labelKey: 'sidebar.nav.assistants',
    labelFallback: 'Assistants',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="6" width="16" height="14" rx="4"/><path d="M12 2v4M8 12h.01M16 12h.01M9 16c1.5 1 4.5 1 6 0"/></svg>',
  },
  {
    action: 'plugins',
    labelKey: 'sidebar.nav.plugins',
    labelFallback: 'Plugins',
    icon: sidebarIcons.plugins,
  },
  {
    action: 'scheduled',
    labelKey: 'sidebar.nav.scheduled',
    labelFallback: 'Scheduled',
    icon: sidebarIcons.scheduled,
  },
  {
    action: 'sites',
    labelKey: 'sidebar.nav.sites',
    labelFallback: 'Sites',
    icon: sidebarIcons.sites,
  },
  { action: 'exam', labelKey: 'sidebar.nav.exam', labelFallback: 'Exam', icon: EXAM_ICON },
  {
    action: 'incognito',
    labelKey: 'sidebar.nav.incognito',
    labelFallback: 'Incognito chat',
    icon: INCOGNITO_ICON,
  },
  {
    action: 'display',
    labelKey: 'sidebar.more.display',
    labelFallback: 'Display & theme',
    icon: DISPLAY_ICON,
  },
  {
    action: 'settings',
    labelKey: 'sidebar.more.settings',
    labelFallback: 'API settings',
    icon: SETTINGS_ICON,
  },
  {
    action: 'shortcuts',
    labelKey: 'sidebar.more.shortcuts',
    labelFallback: 'Keyboard shortcuts',
    icon: SHORTCUTS_ICON,
  },
];

function i18n(key: string, fallback: string): string {
  const value = translate(key);
  return value !== key ? value : fallback;
}

function MoreMenuItems({
  FoundationMenuItem,
  current,
}: {
  FoundationMenuItem: MenuItem;
  current: SidebarNavKey;
}) {
  const mobile = useMobileViewport();
  const user = useUserInfo();
  const incognito = useIncognito();
  const { pick } = useMorePopoverDispatch();

  return (
    <>
      {ITEMS.filter(({ action }) => {
        if (action === 'sites') return mobile && user.tier !== 'diophantus' && user.tier !== 'free';
        if (action === 'scheduled' || action === 'plugins') return mobile;
        if (action === 'images') return !mobile;
        return true;
      }).map((item) => {
        const label = i18n(item.labelKey, item.labelFallback);
        const preloadSettings = item.action === 'settings' ? preloadSettingsPage : undefined;
        const className = item.danger
          ? 'sidebar-more-item sidebar-more-item-danger'
          : 'sidebar-more-item';
        return (
          <FoundationMenuItem
            key={item.action}
            className={className}
            role={item.action === 'incognito' ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={item.action === 'incognito' ? incognito : undefined}
            aria-current={item.action === current ? 'page' : undefined}
            variant={item.danger ? 'destructive' : 'default'}
            onPointerEnter={preloadSettings}
            onPointerDown={preloadSettings}
            onFocus={preloadSettings}
            onClick={() => pick(item.action)}
          >
            <span dangerouslySetInnerHTML={{ __html: item.icon }} />
            <span>{label}</span>
            {item.action === current ? (
              <Icon name="check" size={16} className="sidebar-more-check" />
            ) : null}
          </FoundationMenuItem>
        );
      })}
    </>
  );
}

/** Shared secondary navigation menu, anchored by the visible desktop or phone trigger. */
export function MorePopover({
  open,
  onOpenChange,
  trigger,
  spill = false,
  current = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
  spill?: boolean;
  current?: SidebarNavKey;
}) {
  return (
    <DeferredMenu
      id={POPOVER_ID}
      labelledByTrigger
      open={open}
      onOpenChange={onOpenChange}
      above
      align="end"
      spill={spill}
      className="sidebar-more-popover"
      label={i18n('sidebar.nav.more', 'More')}
      trigger={trigger}
    >
      {({ FoundationMenuItem }) => (
        <MoreMenuItems FoundationMenuItem={FoundationMenuItem} current={current} />
      )}
    </DeferredMenu>
  );
}
