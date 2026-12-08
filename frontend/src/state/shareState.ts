import { createImmutableBridge } from '../store/bridge.ts';

export type ShareVisibility = 'public' | 'private';
export interface ShareSnapshot {
  open: boolean;
  sessionId: string | null;
  phase: 'loading' | 'loadError' | 'idle' | 'creating' | 'revoking';
  visibility: ShareVisibility;
  linkVisibility: ShareVisibility | null;
  shareToken: string | null;
  shareUrl: string;
  status: string;
  error: string;
  revision: number;
}

type ShareUpdate = Omit<ShareSnapshot, 'revision'>;
export const emptyShare: ShareUpdate = {
  open: false,
  sessionId: null,
  phase: 'idle',
  visibility: 'public',
  linkVisibility: null,
  shareToken: null,
  shareUrl: '',
  status: '',
  error: '',
};

export const shareState = createImmutableBridge<ShareSnapshot, ShareUpdate>({
  initial: { ...emptyShare, revision: 0 },
  reducer: (_state, update) => update,
});

export function publishShareState(update: ShareUpdate): void {
  shareState.dispatch(update);
}
