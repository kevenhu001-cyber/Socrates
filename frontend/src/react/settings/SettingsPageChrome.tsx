import type { KeyboardEvent as ReactKeyboardEvent, Ref } from 'react';
import { Button } from '../ui/v3/button';
import { PageSearchField } from '../ui/page/PageSearchField';
import { GroupCard } from '../ui/page/GroupCard';
import { GroupRow } from '../ui/page/GroupRow';
import { Icon, type IconProps } from '../icons/Icon';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import type { SettingsLabel, SettingsSection } from './settings.types';
import { SETTINGS_GROUPS, settingsGroupLabel, type SettingsCategory } from './settingsNavigation';
import { ProviderMark } from '../providers/ProviderMark';
import type { ProviderSearchResult, ProviderSearchTarget } from './settingsProviderSearch';
import { Avatar } from '../ui/page/Avatar';

const categoryIcons: Record<SettingsSection, IconProps['name']> = {
  general: 'sliders',
  display: 'display',
  notifications: 'bell',
  personalization: 'personalization',
  models: 'model',
  apps: 'apps',
  data: 'dataControls',
  account: 'user',
};

function SettingsIdentity({
  label,
  onOpen,
}: Readonly<{ label: SettingsLabel; onOpen: () => void }>) {
  const user = useUserInfo();
  const free = user.tier === 'diophantus' || user.tier === 'free';
  const identity =
    user.displayName || user.email || (free ? label('访客', 'Guest') : user.tierLabel);
  return (
    <GroupRow
      className="settings-index-identity"
      data-section="account"
      aria-label={label('账户', 'Account')}
      onClick={onOpen}
      leading={
        <Avatar
          className="settings-identity-avatar"
          initials={user.isSignedIn ? user.initials : null}
          fallback={<Icon name="user" size={22} />}
        />
      }
      title={label('账户', 'Account')}
      value={identity}
      trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
    />
  );
}

/**
 * Desktop rail footer: who these settings belong to. Deliberately not a
 * `data-section` row — the account category remains the single navigable
 * entry, so the rail still reports eight categories.
 */
function SettingsAccountFooter({
  label,
  onOpen,
}: Readonly<{ label: SettingsLabel; onOpen: () => void }>) {
  const user = useUserInfo();
  const free = user.tier === 'diophantus' || user.tier === 'free';
  const name = user.displayName || user.email || label('访客', 'Guest');
  return (
    <button
      type="button"
      className="settings-nav-account"
      aria-label={label('打开账户设置', 'Open account settings')}
      onClick={onOpen}
    >
      <Avatar
        className="settings-nav-avatar"
        initials={user.isSignedIn ? user.initials : null}
        fallback={<Icon name="user" size={18} />}
      />
      <span className="settings-nav-account-copy">
        <span className="settings-nav-account-name">{name}</span>
        <span className="settings-nav-account-plan">
          {free ? label('免费版', 'Free') : user.tierLabel}
        </span>
      </span>
      <Icon name="chevronRight" size={16} className="settings-nav-account-chevron" />
    </button>
  );
}

export function SettingsMobileBack({
  label,
  onBack,
}: Readonly<{
  label: SettingsLabel;
  onBack: () => void;
}>) {
  return (
    <Button
      id="settingsMobileBack"
      type="button"
      variant="ghost"
      className="settings-mobile-back"
      onClick={onBack}
      aria-label={label('所有设置', 'All settings')}
    >
      <Icon name="chevronLeft" size={20} />
    </Button>
  );
}

export function SettingsNavigation({
  categories,
  providerResults,
  onProviderResult,
  label,
  query,
  section,
  mobile,
  categoryListRef,
  onQueryChange,
  onSectionChange,
}: Readonly<{
  categories: SettingsCategory[];
  providerResults: ProviderSearchResult[];
  onProviderResult: (target: ProviderSearchTarget, opener: HTMLButtonElement) => void;
  label: SettingsLabel;
  query: string;
  section: SettingsSection;
  mobile: boolean;
  categoryListRef: Ref<HTMLDivElement>;
  onQueryChange: (query: string) => void;
  onSectionChange: (section: SettingsSection) => void;
}>) {
  /* Arrow keys walk the rail like a tab list: the categories are one
     control group, so moving between them should not require Tab through
     every row. Focus follows the selection, matching the visual state. */
  const onCategoryKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !keys.includes(event.key)
    )
      return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[data-section], [data-provider-result]',
      ),
    );
    if (!items.length) return;
    const current = items.findIndex((item) => item === document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const index = current;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
    // Arrowing through search hits previews the label, never opens an editor.
    if (!providerResults.length) items[next]?.click();
  };

  const renderCategory = ({ key, name, description }: SettingsCategory) => {
    const categoryIcon = categoryIcons[key];
    const current = !mobile && section === key;
    return (
      <GroupRow
        key={key}
        data-section={key}
        className="settings-nav-item"
        aria-current={current ? 'page' : undefined}
        onClick={() => onSectionChange(key)}
        leading={
          <span className="settings-category-icon">
            <Icon name={categoryIcon} size={20} />
          </span>
        }
        title={<span className="settings-category-name">{name}</span>}
        description={query.trim() ? description : undefined}
        trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
      />
    );
  };

  const showOverview = mobile && !query.trim();
  const groups = SETTINGS_GROUPS.map(({ sections }) =>
    sections.flatMap((key) =>
      categories.filter((category) => category.key === key && (!showOverview || key !== 'account')),
    ),
  );
  const search = (
    <div className="settings-search">
      <PageSearchField
        inputId="settingsSearchInput"
        label={label('搜索设置', 'Search settings')}
        query={query}
        onQuery={onQueryChange}
      />
    </div>
  );

  return (
    <nav className="settings-nav" aria-label={label('设置分类', 'Settings categories')}>
      {mobile ? null : (
        <div className="settings-nav-head">
          <span className="settings-nav-heading">
            <Icon name="gear" size={16} aria-hidden />
            {label('设置', 'Settings')}
          </span>
          <span className="settings-nav-heading-hint">
            {label('偏好、模型与账户', 'Preferences, models, and account')}
          </span>
        </div>
      )}
      {search}
      <div className="settings-category-list" ref={categoryListRef}>
        {showOverview ? (
          <SettingsIdentity label={label} onOpen={() => onSectionChange('account')} />
        ) : null}
        <div
          className="settings-nav-categories"
          role="group"
          aria-label={label('设置类别', 'Settings categories')}
          onKeyDown={mobile ? undefined : onCategoryKeyDown}
        >
          {providerResults.length ? (
            <GroupCard className="settings-index-group">
              {providerResults.map((result) => (
                <GroupRow
                  key={result.key}
                  className="settings-nav-item"
                  data-provider-result={result.key}
                  title={result.title}
                  description={result.description}
                  leading={
                    result.presetId ? (
                      <ProviderMark providerId={result.presetId} size={20} />
                    ) : (
                      <Icon name="model" size={20} />
                    )
                  }
                  onClick={(event) => onProviderResult(result.target, event.currentTarget)}
                />
              ))}
            </GroupCard>
          ) : null}
          {groups.map((group, index) =>
            group.length ? (
              <div className="settings-index-section" key={SETTINGS_GROUPS[index].key}>
                {!query.trim() ? (
                  <p className="settings-index-group-label">
                    {settingsGroupLabel(SETTINGS_GROUPS[index].sections[0], label)}
                  </p>
                ) : null}
                <GroupCard className="settings-index-group">{group.map(renderCategory)}</GroupCard>
              </div>
            ) : null,
          )}
          {categories.length === 0 && !providerResults.length ? (
            <p className="settings-nav-empty" role="status">
              {label('没有匹配的设置。', 'No matching settings.')}
            </p>
          ) : null}
        </div>
      </div>
      {mobile ? null : (
        <SettingsAccountFooter label={label} onOpen={() => onSectionChange('account')} />
      )}
    </nav>
  );
}
