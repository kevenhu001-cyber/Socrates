import type { ReactNode } from 'react';
import { cn } from 'cn';
import { Icon } from '../../icons/Icon';
import { i18n } from '../../../ui/legacyI18n.ts';
import { useSidebarStore } from '../../../sidebar/sidebar.store.ts';
import { toggleSidebar } from '../../../sidebar/sidebar.service.ts';
import { useMobileViewport } from '../../sidebar-chrome/useMobileViewport.ts';
import { Button } from '../v3/button';

/**
 * 2026-11-29 phone reference: a directory page's title shares the top row
 * with the drawer toggle (the chat top bar is hidden on these pages), so
 * the page header carries its own toggle on phones.
 */
const OWN_HEADER_VIEWS = new Set(['libraryPanel', 'spacesPanel', 'pluginsPanel', 'scheduledPanel']);

/** Pages whose chat top bar is hidden on phones (polish/mobile-shell.css). */
function ownsPhoneHeader(): boolean {
  return OWN_HEADER_VIEWS.has(document.documentElement.dataset.mainView ?? '');
}

export function PhoneSidebarToggle() {
  const label = i18n('chrome.expandSidebar', 'Expand sidebar');
  const open = useSidebarStore((state) => state.isOpen);
  return (
    <Button
      variant="ghost"
      className="ui-page-sidebar-toggle"
      aria-label={label}
      title={label}
      aria-controls="sidebar"
      aria-expanded={open}
      onClick={(event) => toggleSidebar(event.currentTarget)}
    >
      <Icon name="sidebarMobile" size={20} />
    </Button>
  );
}

/**
 * PageHeader — the single page-heading grammar for AppPage and FocusedPage.
 *
 * Standard pages use a title/description with trailing actions. Account pages
 * use the same semantic heading with a leading back/close action and divider.
 */
export function PageHeader({
  titleId,
  title,
  description,
  eyebrow,
  leading,
  actions,
  variant = 'default',
  titleTabIndex,
  className,
}: Readonly<{
  titleId: string;
  title: string;
  description?: ReactNode;
  eyebrow?: string;
  leading?: ReactNode;
  actions?: ReactNode;
  variant?: 'default' | 'account';
  titleTabIndex?: number;
  className?: string;
}>) {
  const account = variant === 'account';
  const phone = useMobileViewport();
  return (
    <header
      className={cn(account ? 'account-page-header' : 'ui-page-header', className)}
      data-page-header=""
      data-page-header-variant={variant}
    >
      {leading}
      {!account && !leading && phone && ownsPhoneHeader() ? <PhoneSidebarToggle /> : null}
      <div className={account ? 'account-page-title' : 'ui-page-heading'}>
        {eyebrow ? <p className="ui-page-eyebrow">{eyebrow}</p> : null}
        <h1 id={titleId} data-page-title="" tabIndex={titleTabIndex}>
          {title}
        </h1>
        {description ? <p className="ui-page-description">{description}</p> : null}
      </div>
      {actions ? (
        <div className={account ? 'account-page-actions' : 'ui-page-actions'} data-page-actions="">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
