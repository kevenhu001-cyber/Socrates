import { useBridge } from '../../store/useBridge.ts';
import { shareState, type ShareVisibility } from '../../state/shareState';
import { getLegacyActions } from '../legacy/gateway.ts';

export function useShareSnapshot() {
  return useBridge(shareState);
}

export function useShareDispatch() {
  const share = getLegacyActions().share;
  return {
    selectVis: (visibility: ShareVisibility) => share.selectShareVis(visibility),
    createLink: () => share.createShareLink(),
    revokeLink: () => share.revokeShareLink(),
    reload: (id: string) => getLegacyActions().messages.openShareModal(id),
    close: () => share.closeShareModal(),
  };
}
