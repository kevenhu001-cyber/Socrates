import { Field, FieldLabel } from '../ui/v3/form';
import { GroupRow } from '../ui/page/GroupRow';
import { SectionCard } from '../ui/page/SectionCard';
import { Switch } from '../ui/v3/switch';
import { openSettings } from '../settings/settings.service';
import type { ProfileDispatch, ProfileSnapshot } from './types';
import { profileText } from './profileText';

export function ProfilePreferencesSection({
  snapshot,
  dispatch,
}: {
  snapshot: ProfileSnapshot;
  dispatch: ProfileDispatch;
}) {
  return (
    <SectionCard className="profile-section" title={profileText('profile.preferences', 'Preferences')}>
      <Field orientation="horizontal" className="profile-row">
        <FieldLabel htmlFor="profileWebSearchToggle">
          {profileText('profile.webSearch', 'Web search')}
        </FieldLabel>
        <Switch
          className="profile-web-search-switch"
          id="profileWebSearchToggle"
          checked={snapshot.webSearchOn}
          onCheckedChange={dispatch.toggleWebSearch}
        />
      </Field>
      <GroupRow
        title={profileText('profile.language', 'Language')}
        onClick={(event) => void openSettings({ section: 'general', returnFocus: event.currentTarget })}
      />
      <GroupRow
        title={profileText('profile.personalization', 'Personalization')}
        onClick={(event) =>
          void openSettings({ section: 'personalization', returnFocus: event.currentTarget })
        }
      />
    </SectionCard>
  );
}
