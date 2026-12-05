import type { KeyboardEvent as ReactKeyboardEvent, Ref } from 'react';
import { Button } from '../ui/v3/button';
import { PageSearchField } from '../ui/page/PageSearchField';
import { QuietSegmented } from '../ui/page/QuietSegmented';
import { GroupCard } from '../ui/page/GroupCard';
import { GroupRow } from '../ui/page/GroupRow';
import { Icon, type IconProps } from '../icons/Icon';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import type { SaveSettingsPreference, SettingsLabel, SettingsSection } from './settings.types';
import { SETTINGS_GROUPS, settingsGroupLabel, type SettingsCategory } from './settingsNavigation';

const categoryIcons: Record<SettingsSection, IconProps['name']> = {
  general: 'chromeSliders',
  display: 'chromeDisplay',
  notifications: 'chromeBell',
  personalization: 'chromeSparkle',
  models: 'chromeModel',
  apps: 'chromeApps',
  data: 'chromeData',
  account: 'chromeUser',
};

function SettingsIdentity({
  label,
  onOpen,
}: Readonly<{ label: SettingsLabel; onOpen: () => void }>) {
  const user = useUserInfo();
  const free = user.tier === 'diophantus' || user.tier === 'free';
  const secondary =
    user.email && user.displayName ? user.email : free ? label('免费版', 'Free') : user.tierLabel;
  return (
    <GroupRow
      className="settings-index-identity"
      data-section="account"
      aria-label={label('账户', 'Account')}
      onClick={onOpen}
      leading={
        <span className="settings-identity-avatar" aria-hidden="true">
          {user.isSignedIn && user.initials ? user.initials : <Icon name="user" size={22} />}
        </span>
      }
      title={user.displayName || user.email || label('访客', 'Guest')}
      description={secondary}
      trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
    />
  );
}

function MobileAppearance({
  label,
  savePreference,
}: Readonly<{
  label: SettingsLabel;
  savePreference: SaveSettingsPreference;
}>) {
  const appearance = useSettingsPreferencesStore((state) => state.theme);
  const title = label('颜色模式', 'Color mode');
  const modes = [
    ['light', label('浅色', 'Light')],
    ['dark', label('深色', 'Dark')],
    ['system', label('跟随系统', 'System')],
  ] as const;
  return (
    <GroupCard className="settings-index-appearance">
      <div className="settings-index-appearance-title">
        <span className="settings-category-icon">
          <Icon name="moon" size={20} />
        </span>
        {title}
      </div>
      <QuietSegmented
        className="settings-theme-options"
        ariaLabel={title}
        value={appearance}
        items={modes.map(([value, name]) => ({ value, label: name }))}
        onChange={(mode) => {
          if (appearance === mode) return;
          settingsPreferenceActions.setTheme(mode);
          void savePreference({ theme: mode });
        }}
      />
    </GroupCard>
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
  label,
  query,
  section,
  mobile,
  categoryListRef,
  savePreference,
  onQueryChange,
  onSectionChange,
}: Readonly<{
  categories: SettingsCategory[];
  label: SettingsLabel;
  query: string;
  section: SettingsSection;
  mobile: boolean;
  categoryListRef: Ref<HTMLDivElement>;
  savePreference: SaveSettingsPreference;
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
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-section]'),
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
    items[next]?.click();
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
      {search}
      <div className="settings-category-list" ref={categoryListRef}>
        {showOverview ? (
          <SettingsIdentity label={label} onOpen={() => onSectionChange('account')} />
        ) : null}
        {/* The theme control is the one preference worth reaching without a
            subpage. It sits above the navigation groups so it is visible on
            first paint instead of being clipped at the fold. */}
        {showOverview ? <MobileAppearance label={label} savePreference={savePreference} /> : null}
        <div
          className="settings-nav-categories"
          role="group"
          aria-label={label('设置类别', 'Settings categories')}
          onKeyDown={mobile ? undefined : onCategoryKeyDown}
        >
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
          {categories.length === 0 ? (
            <p className="settings-nav-empty" role="status">
              {label('没有匹配的设置。', 'No matching settings.')}
            </p>
          ) : null}
        </div>
      </div>
    </nav>
  );
}
