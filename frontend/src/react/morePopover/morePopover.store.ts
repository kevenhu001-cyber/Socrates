import { getLegacyActions } from '../legacy/gateway.ts';
import type { MorePopoverAction } from './types';

export function useMorePopoverDispatch(): { pick: (action: MorePopoverAction) => void } {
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
          nav.toggleDisplayPrefs();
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
