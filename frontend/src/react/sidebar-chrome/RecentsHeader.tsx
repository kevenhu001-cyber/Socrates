import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { SidebarSectionLabel } from '@socrates/ui/shell';
import { useEffect, useReducer, useRef } from 'react';
import { useSessionOrganization } from '../../sidebar/organization.store';
import { i18n } from '../../ui/legacyI18n.ts';
import { Icon } from '../icons/Icon';
import { getLegacyActions } from '../legacy/gateway';
import { MENU_ANCHOR_GAP, MENU_PHONE_SPILL_OFFSET } from '../menu/menuPrimitive';
import { PageIconButton } from '../ui/page/PageIconAction';
import { useMobileViewport } from './useMobileViewport.ts';

export function RecentsHeader() {
  const isMobile = useMobileViewport();
  const { organization, setOrganization } = useSessionOrganization();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [, refreshLanguage] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    document.addEventListener('socrates:langchange', refreshLanguage);
    return () => document.removeEventListener('socrates:langchange', refreshLanguage);
  }, []);
  const label = i18n('sidebar.organize', 'Organize chats');

  return (
    <>
      <SidebarSectionLabel hostStyle="recents-title" i18nKey="sidebar.recentSessions">
        {i18n('sidebar.recentSessions', 'Recents')}
      </SidebarSectionLabel>
      <span className="recents-header-actions">
        <Menu modal={false}>
          <Menu.Trigger>
            <PageIconButton
              ref={triggerRef}
              className="recents-head-btn"
              aria-label={label}
              title={label}
            >
              <Icon name={isMobile ? 'sliders' : 'more'} />
            </PageIconButton>
          </Menu.Trigger>
          <Menu.Content
            align={isMobile ? 'start' : 'end'}
            alignOffset={isMobile ? -MENU_PHONE_SPILL_OFFSET : 0}
            sideOffset={isMobile ? -MENU_ANCHOR_GAP : MENU_ANCHOR_GAP}
            width={220}
            minWidth={192}
          >
            <Menu.Item className="organize-menu-heading">
              <span aria-hidden="true">{label}</span>
            </Menu.Item>
            <Menu.RadioGroup value={organization} onChange={setOrganization}>
              <Menu.RadioItem value="list" className="organize-menu-option">
                <Icon name="list" aria-hidden="true" />
                {i18n('sidebar.organize.list', 'As a list')}
              </Menu.RadioItem>
              <Menu.RadioItem value="projects" className="organize-menu-option">
                <Icon name="folder" aria-hidden="true" />
                {i18n('sidebar.organize.projects', 'Group by project')}
              </Menu.RadioItem>
            </Menu.RadioGroup>
            <Menu.Separator />
            <Menu.Item
              className="organize-menu-option"
              onSelect={() => {
                // The dialog must capture the surviving drawer button, not the closing menu item.
                triggerRef.current?.focus({ preventScroll: true });
                getLegacyActions().navigation.openStorageModal();
              }}
            >
              <Icon name="archive" aria-hidden="true" />
              {i18n('profile.archivedSessions', 'Archived chats')}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      </span>
    </>
  );
}
