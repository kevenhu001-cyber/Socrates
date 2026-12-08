import { createImmutableBridge } from '../store/bridge.ts';

export interface ProfileUserSnapshot {
  initials: string;
  displayName: string;
  email: string;
  joinedAt: string;
  verifiedAt: string | null;
  userId: string;
  tier: string;
  subEnd: string | null;
}

export interface ProfileSnapshot {
  user: ProfileUserSnapshot;
  webSearchOn: boolean;
  revision: number;
}

type ProfileUpdate = Omit<ProfileSnapshot, 'revision'>;

export const profileState = createImmutableBridge<ProfileSnapshot, ProfileUpdate>({
  initial: {
    user: {
      initials: '',
      displayName: '',
      email: '',
      joinedAt: '',
      verifiedAt: null,
      userId: '',
      tier: 'diophantus',
      subEnd: null,
    },
    webSearchOn: false,
    revision: 0,
  },
  reducer: (_state, update) => ({ ...update, user: { ...update.user } }),
});

export function publishProfileState(update: ProfileUpdate): void {
  profileState.dispatch(update);
}
