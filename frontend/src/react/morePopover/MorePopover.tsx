import type { ComponentType, ReactElement, SVGProps } from 'react';
import { Separator } from '../ui/Separator';
import {
  Calendar,
  ChatTemporary,
  ConnectApps,
  ImageSquare,
  Keyboard,
  NotebookCheck,
  RobotHead,
  SettingsCog,
  SettingsSlider,
  ToolsSkills,
  WebsiteNetwork,
} from '@openai/apps-sdk-ui/components/Icon';
import { t as translate } from '../../ui/legacyI18n.ts';
import { useIncognito } from '../app-mode/useIncognito.ts';
import { DeferredMenu } from '../menu/DeferredMenu';
import { preloadSettingsPage } from '../settings/settings.preload.ts';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import { useMorePopoverDispatch } from './morePopover.store';
import type { MorePopoverAction } from './types';
import { MORE_DESTINATIONS, isMoreDestination, type MoreDestination } from './types';
import { Icon } from '../icons/Icon';

const POPOVER_ID = 'moreNavPopover';

type MenuRuntime = typeof import('../menu/FoundationMenu');
type MenuItem = MenuRuntime['FoundationMenuItem'];

interface MenuItemSpec {
  action: MorePopoverAction;
  labelKey: string;
  labelFallback: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const PAGES: Record<MoreDestination, [string, MenuItemSpec['icon']]> = {
  scheduled: ['Scheduled', Calendar],
  plugins: ['Plugins', ConnectApps],
  sites: ['Sites', WebsiteNetwork],
  images: ['Images', ImageSquare],
  assistants: ['Assistants', RobotHead],
  exam: ['Exam', NotebookCheck],
};

const WORKSPACE_ITEMS: MenuItemSpec[] = [
  ...MORE_DESTINATIONS.map((action) => ({
    action,
    labelKey: `sidebar.nav.${action}`,
    labelFallback: PAGES[action][0],
    icon: PAGES[action][1],
  })),
  { action: 'skills', labelKey: 'sidebar.nav.skills', labelFallback: 'Skills', icon: ToolsSkills },
];

const UTILITY_ITEMS: MenuItemSpec[] = [
  {
    action: 'incognito',
    labelKey: 'sidebar.nav.incognito',
    labelFallback: 'Incognito chat',
    icon: ChatTemporary,
  },
  {
    action: 'display',
    labelKey: 'sidebar.more.display',
    labelFallback: 'Display & theme',
    icon: SettingsSlider,
  },
  {
    action: 'settings',
    labelKey: 'sidebar.more.settings',
    labelFallback: 'API settings',
    icon: SettingsCog,
  },
  {
    action: 'shortcuts',
    labelKey: 'sidebar.more.shortcuts',
    labelFallback: 'Keyboard shortcuts',
    icon: Keyboard,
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
  current: MoreDestination | null;
}) {
  const mobile = useMobileViewport();
  const user = useUserInfo();
  const incognito = useIncognito();
  const { pick } = useMorePopoverDispatch(mobile);

  function renderItem(item: MenuItemSpec) {
    const label = i18n(item.labelKey, item.labelFallback);
    const preloadSettings = item.action === 'settings' ? preloadSettingsPage : undefined;
    const ItemIcon = item.icon;
    return (
      <FoundationMenuItem
        key={item.action}
        data-destination={isMoreDestination(item.action) ? item.action : undefined}
        className="sidebar-more-item"
        role={item.action === 'incognito' ? 'menuitemcheckbox' : 'menuitem'}
        aria-checked={item.action === 'incognito' ? incognito : undefined}
        aria-current={item.action === current ? 'page' : undefined}
        onPointerEnter={preloadSettings}
        onPointerDown={preloadSettings}
        onFocus={preloadSettings}
        onClick={() => pick(item.action)}
      >
        <ItemIcon aria-hidden="true" focusable="false" />
        <span>{label}</span>
        {item.action === current && <Icon name="check" size={16} className="sidebar-more-check" />}
      </FoundationMenuItem>
    );
  }

  // Preserve the phone plan gate; desktop Sites was already open to browse.
  const showSites = !mobile || (user.tier !== 'diophantus' && user.tier !== 'free');
  return (
    <>
      {WORKSPACE_ITEMS.filter(({ action }) => action !== 'sites' || showSites).map(renderItem)}
      <Separator />
      {UTILITY_ITEMS.map(renderItem)}
    </>
  );
}

/** Shared secondary navigation menu, anchored by the visible desktop or phone trigger. */
export function MorePopover({
  open,
  onOpenChange,
  trigger,
  current = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
  current?: MoreDestination | null;
}) {
  return (
    <DeferredMenu
      id={POPOVER_ID}
      labelledByTrigger
      open={open}
      onOpenChange={onOpenChange}
      above
      align="end"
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
