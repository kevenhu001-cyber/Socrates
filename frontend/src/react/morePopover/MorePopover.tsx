import type { ComponentType, ReactElement, SVGProps } from 'react';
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
import type { SidebarNavKey } from '../sidebar/types';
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

const ITEMS: MenuItemSpec[] = [
  {
    action: 'skills',
    labelKey: 'sidebar.nav.skills',
    labelFallback: 'Skills',
    icon: ToolsSkills,
  },
  {
    action: 'images',
    labelKey: 'sidebar.nav.images',
    labelFallback: 'Images',
    icon: ImageSquare,
  },
  {
    action: 'assistants',
    labelKey: 'sidebar.nav.assistants',
    labelFallback: 'Assistants',
    icon: RobotHead,
  },
  {
    action: 'plugins',
    labelKey: 'sidebar.nav.plugins',
    labelFallback: 'Plugins',
    icon: ConnectApps,
  },
  {
    action: 'scheduled',
    labelKey: 'sidebar.nav.scheduled',
    labelFallback: 'Scheduled',
    icon: Calendar,
  },
  {
    action: 'sites',
    labelKey: 'sidebar.nav.sites',
    labelFallback: 'Sites',
    icon: WebsiteNetwork,
  },
  { action: 'exam', labelKey: 'sidebar.nav.exam', labelFallback: 'Exam', icon: NotebookCheck },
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
  current: SidebarNavKey;
}) {
  const mobile = useMobileViewport();
  const user = useUserInfo();
  const incognito = useIncognito();
  const { pick } = useMorePopoverDispatch(mobile);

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
        const ItemIcon = item.icon;
        return (
          <FoundationMenuItem
            key={item.action}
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
