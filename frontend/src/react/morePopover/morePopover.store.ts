import { getLegacyActions } from '../legacy/gateway.ts';
import { isMoreDestination, type MorePopoverAction } from './types';
import { openSettings } from '../settings/settings.service';
import { shellHost } from '../../ui/shellHosts';

export function useMorePopoverDispatch(mobile: boolean): {
  pick: (action: MorePopoverAction) => void;
} {
  const nav = getLegacyActions().navigation;
  return {
    pick: (action: MorePopoverAction) => {
      nav.closeMorePopover();
      if (isMoreDestination(action)) {
        nav.openNav(action);
        return;
      }
      switch (action) {
        case 'skills':
          nav.openPromptTemplatesModal();
          return;
        case 'incognito':
          nav.toggleIncognito();
          return;
        case 'settings':
          nav.openSettings();
          return;
        case 'display':
          // The quick panel lives in the desktop footer, hidden on phones.
          if (mobile) {
            openSettings({ section: 'general', returnFocus: shellHost('navMore') });
          } else {
            nav.toggleDisplayPrefs();
          }
          return;
        case 'shortcuts':
          nav.openCheatsheet();
          return;
      }
    },
  };
}
