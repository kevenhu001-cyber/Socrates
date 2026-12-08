import { t } from '../../ui/legacyI18n.ts';
import { useSidebarStore } from '../../sidebar/sidebar.store.ts';
import { useMobileViewport } from './useMobileViewport.ts';
import { dismissSidebarOnMobile, toggleSidebar } from '../../sidebar/sidebar.service.ts';
import { WebUiTheme, useLocaleRefresh } from '../rn/WebUiTheme';
import { useDomTitle, webClass } from '../rn/webHost';
import { SidebarBrand, SidebarHeaderActions, SidebarIconAction } from '@socrates/ui/shell';
import type { TextStyle } from '@socrates/ui/primitives';

const LOGO = { uri: '/logo.png' };
const MOBILE_BRAND_NAME = {
  fontSize: 'var(--ui-font-size-lg)',
  lineHeight: '28px',
  fontWeight: 'var(--ui-font-weight-bold)',
} as unknown as TextStyle;

/** Host bindings for the shared sidebar brand and controls. */
export function SidebarHeader() {
  useLocaleRefresh();
  const sidebarOpen = useSidebarStore((snapshot) => snapshot.isOpen);
  const isMobile = useMobileViewport();
  const closeButtonHidden = isMobile && !sidebarOpen;
  const closeSidebarKey = sidebarOpen ? 'chrome.closeSidebar' : 'chrome.openSidebar';
  const closeSidebarLabel = t(closeSidebarKey);
  useDomTitle('sidebarCloseBtn', closeSidebarLabel);

  return (
    <WebUiTheme>
      <SidebarBrand
        name="Socrates"
        logo={LOGO}
        compact={isMobile}
        logoStyle={webClass('sidebar-logo-img')}
        /* The desktop rail folds to 52px: the wordmark has nowhere to go and
           would be clipped mid-word inside the rail. Phones keep it — the
           drawer is 260px even when `isOpen` is false (it is off-canvas). */
        hidden={!isMobile && !sidebarOpen}
        nameStyle={isMobile ? MOBILE_BRAND_NAME : undefined}
        hostStyle={webClass('sidebar-logo')}
      />
      <SidebarHeaderActions hostStyle={webClass('sidebar-header-actions')}>
        <SidebarIconAction
          id="sidebarCloseBtn"
          icon="panel"
          label={closeSidebarLabel}
          i18nKey={closeSidebarKey}
          controls="sidebar"
          expanded={sidebarOpen}
          visible={!closeButtonHidden}
          hostStyle={webClass('sidebar-close-btn')}
          onPress={() => {
            if (isMobile) dismissSidebarOnMobile();
            else toggleSidebar();
          }}
        />
      </SidebarHeaderActions>
    </WebUiTheme>
  );
}
