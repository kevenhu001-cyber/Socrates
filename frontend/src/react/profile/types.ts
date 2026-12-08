export type { ProfileSnapshot, ProfileUserSnapshot } from '../../state/profileState';

export interface ProfileDispatch {
  close: () => void;
  /** Resolves false when the rename was rejected, so the caller can restore
   *  its draft. */
  saveName: (name: string) => Promise<boolean>;
  toggleWebSearch: () => void;
  openUsage: () => void;
  openStorage: () => void;
  openPromptTemplates: () => void;
  clearCache: () => void;
  clearSettings: () => void;
  deleteAccount: () => void;
  signOut: () => void;
}
