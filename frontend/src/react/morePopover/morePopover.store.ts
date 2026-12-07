import { getLegacyActions } from '../legacy/gateway.ts';
import type { MorePopoverAction } from './types';
import { openSettings } from '../settings/settings.service';
import { shellHost } from '../../ui/shellHosts';

export function useMorePopoverDispatch(mobile: boolean): {
  pick: (action: MorePopoverAction) => void;
} {
  const nav = getLegacyActions().navigation;
  return {
    pick: (action: MorePopoverAction) => {
      nav.closeMorePopover();
      switch (action) {
        case 'images':
          nav.openNav('images');
          return;
        case 'assistants':
          nav.openNav('assistants');
          return;
        case 'plugins':
          nav.openNav('plugins');
          return;
        case 'scheduled':
          nav.openNav('scheduled');
          return;
        case 'sites':
          nav.openNav('sites');
          return;
        case 'exam':
          nav.openNav('exam');
          return;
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
        case 'signout':
          nav.signOut();
          return;
      }
    },
  };
}
