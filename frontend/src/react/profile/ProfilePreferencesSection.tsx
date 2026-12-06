import { Label as ShadcnLabel } from '../ui/v3/form';
import { PageTabs } from '../ui/page/PageTabs';
import { Switch } from '../ui/v3/switch';
import { Textarea as ShadcnTextarea } from '../ui/v3/textarea';
import { Field, FieldLabel } from '../ui/v3/form';
import { useCallback, useRef } from 'react';
import { SectionCard } from '../ui/page/SectionCard';
import type { ProfileDispatch, ProfileSnapshot } from './types';
import { profileText } from './profileText';

export function ProfilePreferencesSection({
  snapshot,
  dispatch,
  language,
}: {
  snapshot: ProfileSnapshot;
  dispatch: ProfileDispatch;
  language: string;
}) {
  /* The two fields are one saved value, so an edit in either reports both.
     React reads its own fields — the legacy module never reaches into this
     surface for their values. */
  const responseRef = useRef<HTMLTextAreaElement>(null);
  const aboutRef = useRef<HTMLTextAreaElement>(null);
  const handleInstChange = useCallback(() => {
    dispatch.onInstChange(responseRef.current?.value ?? '', aboutRef.current?.value ?? '');
  }, [dispatch]);

  return (
    <SectionCard
      className="profile-section"
      title={profileText('profile.preferences', 'Preferences')}
      description={profileText(
        'profile.preferencesDesc',
        'Language, web search, and how you want answers to be written.',
      )}
    >
      <div className="profile-row" id="profileLangToggle">
        <span className="profile-row-label">{profileText('profile.language', 'Language')}</span>
        <PageTabs
          items={[
            { value: 'en', label: 'English' },
            { value: 'zh', label: '中文' },
          ]}
          value={language === 'zh' ? 'zh' : 'en'}
          ariaLabel={profileText('profile.language', 'Language')}
          onChange={dispatch.setLang}
        />
      </div>

      <Field orientation="horizontal" className="profile-row">
        <div>
          <FieldLabel htmlFor="profileWebSearchToggle">
            {profileText('profile.webSearch', 'Web search')}
          </FieldLabel>
          <div className="profile-toggle-desc" id="profileWebSearchDesc">
            {profileText(
              'profile.webSearchDesc',
              'Enable web search to include real-time results in questions.',
            )}
          </div>
        </div>
        <Switch
          className="profile-web-search-switch"
          id="profileWebSearchToggle"
          aria-label={profileText('profile.webSearch', 'Web search')}
          aria-describedby="profileWebSearchDesc"
          checked={snapshot.webSearchOn}
          onCheckedChange={dispatch.toggleWebSearch}
        />
      </Field>

      <div className="profile-instructions">
        <ShadcnLabel className="profile-instructions-label" htmlFor="profileInstResponse">
          {profileText('profile.howShouldIRespond', 'How should I respond?')}
        </ShadcnLabel>
        <ShadcnTextarea
          id="profileInstResponse"
          name="profileInstResponse"
          className="profile-instructions-area"
          maxLength={4000}
          placeholder={profileText(
            'profile.responsePlaceholder',
            'For example: use short bullet points and cite sources in the answer.',
          )}
          defaultValue={snapshot.instResponse}
          onInput={handleInstChange}
        />
        <ShadcnLabel className="profile-instructions-label" htmlFor="profileInstAbout">
          {profileText('profile.whatDoYouKnow', 'What do you know about me?')}
        </ShadcnLabel>
        <ShadcnTextarea
          id="profileInstAbout"
          name="profileInstAbout"
          className="profile-instructions-area"
          maxLength={4000}
          placeholder={profileText(
            'profile.aboutPlaceholder',
            'For example: I’m a university student interested in energy systems.',
          )}
          defaultValue={snapshot.instAbout}
          onInput={handleInstChange}
        />
        <div className="profile-instructions-foot">
          <span
            id="profileInstSaveState"
            className={snapshot.instSaveState?.className ?? 'profile-instructions-state'}
          >
            {snapshot.instSaveState?.text ?? ''}
          </span>
        </div>
      </div>
    </SectionCard>
  );
}
