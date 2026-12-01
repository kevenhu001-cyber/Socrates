import type { ProfileUserSnapshot } from './types';
import { profileText } from './profileText';
import { SectionCard } from '../ui/page/SectionCard';

import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';

export function ProfileAccountSection({ user }: Readonly<{ user: ProfileUserSnapshot }>) {
  return (
    <SectionCard
      className="profile-section"
      title={profileText('profile.account', 'Account')}
      description={profileText(
        'profile.accountDesc',
        'When the account was created and how its email is verified.',
      )}
    >
      <div className="profile-row">
        <span className="profile-row-label">{profileText('profile.joined', 'Joined')}</span>
        <span className="profile-row-value" id="profileJoined">
          {user.joinedAt}
        </span>
      </div>
      <div className="profile-row">
        <span className="profile-row-label">
          {profileText('profile.emailVerified', 'Email verified')}
        </span>
        <span className="profile-row-value" id="profileVerified">
          {user.verifiedAt
            ? profileText('profile.verified', 'Verified')
            : profileText('profile.unverified', 'Unverified')}
        </span>
      </div>
      <div className="profile-row">
        <span className="profile-row-label">{profileText('profile.userId', 'User ID')}</span>
        <span className="profile-row-value" id="profileUserId">
          <span className="profile-id-text">{user.userId}</span>
        </span>
      </div>
    </SectionCard>
  );
}

export function ProfileSubscriptionSection({ user }: Readonly<{ user: ProfileUserSnapshot }>) {
  const tierLabel =
    user.tier === 'diophantus' || user.tier === 'free'
      ? profileText('profile.freePlan', 'Free')
      : user.tier.charAt(0).toUpperCase() + user.tier.slice(1);
  return (
    <SectionCard
      className="profile-section"
      title={profileText('profile.subscription', 'Subscription')}
      description={profileText(
        'profile.subscriptionDesc',
        'Your current plan and the next renewal date.',
      )}
    >
      <div className="profile-row">
        <span className="profile-row-label">
          {profileText('profile.currentPlan', 'Current plan')}
        </span>
        <div className="profile-plan-actions">
          <span className="profile-row-value" id="profileTier">
            {tierLabel}
          </span>
          <ButtonLink
            as="a"
            href="https://topodrive.top/pricing"
            external={false}
            color="secondary"
            variant="ghost"
            size="sm"
            className="underline-offset-4 hover:underline"
          >
            {profileText('profile.comparePlans', 'Compare plans')}
          </ButtonLink>
        </div>
      </div>
      <div
        className="profile-row"
        id="profileSubEndRow"
        style={{ display: user.subEnd || user.tier !== 'diophantus' ? 'flex' : 'none' }}
      >
        <span className="profile-row-label">{profileText('profile.renewal', 'Renewal')}</span>
        <span className="profile-row-value" id="profileSubEnd">
          {user.subEnd || '—'}
        </span>
      </div>
    </SectionCard>
  );
}
