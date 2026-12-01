import { Separator as ShadcnSeparator } from '../ui/Separator';
import { Button } from '../ui/v3/button';
import { Icon } from '../../legacy/Icon';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { getLegacyActions } from '../legacy/gateway';
import { i18n } from '../../ui/legacyI18n.ts';
import { DeferredMenu } from '../menu/DeferredMenu';
import { useSessionOrganization, type SessionOrganization } from '../../sidebar/organization.store';
import { useMobileViewport } from './useMobileViewport.ts';
import { SidebarSectionLabel } from '@socrates/ui/shell';
import { closeSidebarOnMobile } from '../../sidebar/sidebar.service.ts';

export function RecentsHeader() {
  const isMobile = useMobileViewport();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { organization, setOrganization } = useSessionOrganization();
  const [, refreshLanguage] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    document.addEventListener('socrates:langchange', refreshLanguage);
    return () => document.removeEventListener('socrates:langchange', refreshLanguage);
  }, []);
  const select = (value: SessionOrganization) => {
    setOrganization(value);
    close();
  };
  return (
    <>
      <SidebarSectionLabel hostStyle="recents-title" i18nKey="sidebar.recentSessions">
        {i18n('sidebar.recentSessions', 'Recents')}
      </SidebarSectionLabel>
      <span className="recents-header-actions">
        {isMobile ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="recents-new-chat"
            id="recentsNewChatBtn"
            aria-label={i18n('sidebar.nav.new', 'New chat')}
            title={i18n('sidebar.nav.new', 'New chat')}
            data-i18n-aria="sidebar.nav.new"
            data-i18n-title="sidebar.nav.new"
            onClick={() => {
              void getLegacyActions()
                .navigation.startNewChat()
                .then((started) => {
                  if (started) closeSidebarOnMobile();
                });
            }}
          >
            <Icon name="newChat" />
          </Button>
        ) : null}
        <DeferredMenu
          open={open}
          onOpenChange={setOpen}
          className="recents-organize-menu"
          label={i18n('sidebar.organize', 'Organize chats')}
          spill
          trigger={
            <Button
              variant="ghost"
              className="recents-head-btn active:not-aria-[haspopup]:translate-y-0"
              id="recentsMoreBtn"
              aria-label={i18n('sidebar.organize', 'Organize chats')}
              title={i18n('sidebar.organize', 'Organize chats')}
            >
              <Icon name={isMobile ? 'sliders' : 'more'} />
            </Button>
          }
        >
          {({ FoundationMenuItem, FoundationMenuRadioGroup, FoundationMenuRadioItem }) => (
            <>
              <div className="organize-menu-heading">
                {i18n('sidebar.organize', 'Organize chats')}
              </div>
              <FoundationMenuRadioGroup value={organization} onValueChange={select}>
                <FoundationMenuRadioItem value="list">
                  <Icon name="list" />
                  <span>{i18n('sidebar.organize.list', 'As a list')}</span>
                  {organization === 'list' ? (
                    <Icon name="check" className="organize-menu-check" />
                  ) : null}
                </FoundationMenuRadioItem>
                <FoundationMenuRadioItem value="projects">
                  <Icon name="folder" />
                  <span>{i18n('sidebar.organize.projects', 'Group by project')}</span>
                  {organization === 'projects' ? (
                    <Icon name="check" className="organize-menu-check" />
                  ) : null}
                </FoundationMenuRadioItem>
              </FoundationMenuRadioGroup>
              <ShadcnSeparator />
              <FoundationMenuItem
                onClick={() => {
                  close();
                  getLegacyActions().navigation.openStorageModal();
                }}
              >
                <Icon name="archive" />
                <span>{i18n('profile.archivedSessions', 'Archived chats')}</span>
              </FoundationMenuItem>
            </>
          )}
        </DeferredMenu>
      </span>
    </>
  );
}
