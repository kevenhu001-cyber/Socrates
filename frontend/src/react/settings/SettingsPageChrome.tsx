import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from 'react';
import { Button } from '../ui/v3/button';
import { PageSearchField } from '../ui/page/PageSearchField';
import { ColorModeChoice } from './ColorModeChoice';
import { SettingsRow } from '../layout/SettingsRow';
import { GroupRow } from '../ui/page/GroupRow';
import { Icon, type IconProps } from '../icons/Icon';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import type { SettingsLabel, SettingsSection } from './settings.types';
import { SETTINGS_GROUPS, settingsGroupLabel, type SettingsCategory } from './settingsNavigation';
import { ProviderMark } from '../providers/ProviderMark';
import type { ProviderSearchResult, ProviderSearchTarget } from './settingsProviderSearch';
import { Avatar } from '../ui/page/Avatar';

/** Mark only the first hit. React text, never HTML, so the query is inert. */
function highlightMatch(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const index = text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase());
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark className="settings-search-hit">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}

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
      title={identity}
      description={label('账户与个人资料', 'Account and profile')}
      trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
    />
  );
}

export function SettingsHeader({
  title,
  description,
  groupLabel,
  mobile,
  mobileIndex,
  label,
  onClose,
  onBack,
}: Readonly<{
  title: string;
  description?: string;
  groupLabel: string;
  mobile: boolean;
  mobileIndex: boolean;
  label: SettingsLabel;
  onClose: () => void;
  onBack: () => void;
}>) {
  const child = mobile && !mobileIndex;
  return (
    <header className="settings-header">
      <div className="settings-header-inner settings-detail-column">
        <Button
          id={child ? 'settingsMobileBack' : 'settingsCloseBtn'}
          variant="ghost"
          size="icon-lg"
          className="settings-header-button"
          aria-label={
            child ? label('所有设置', 'All settings')
              : mobile ? label('返回', 'Back') : label('关闭设置', 'Close settings')
          }
          onClick={child ? onBack : onClose}
        >
          <Icon name={mobile ? 'chevronLeft' : 'close'} size={20} />
        </Button>
        <div className="settings-heading">
          {!mobile ? <p className="settings-heading-group">{groupLabel}</p> : null}
          <h1 id="settingsTitle" data-page-title="" tabIndex={-1}>{title}</h1>
          {!mobile && description ? <p className="settings-heading-description">{description}</p> : null}
        </div>
      </div>
    </header>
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
  theme,
  onThemeChange,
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
  /** Current color-mode preference, for the phone index shortcut. */
  theme: string;
  onThemeChange: (theme: string) => void;
  categoryListRef: Ref<HTMLDivElement>;
  onQueryChange: (query: string) => void;
  onSectionChange: (section: SettingsSection) => void;
}>) {
  /* Arrow keys walk the rail like a tab list: the categories are one
     control group, so moving between them should not require Tab through
     every row. Focus follows the selection, matching the visual state. */
  const onCategoryKeyDown = (event: ReactKeyboardEvent<HTMLFieldSetElement>) => {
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
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    let next = 0;
    if (event.key === 'End') next = items.length - 1;
    else if (event.key !== 'Home') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      next = (current + step + items.length) % items.length;
    }
    items[next]?.focus();
    // Arrowing through search hits previews the label, never opens an editor.
    if (!searching) items[next]?.click();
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
        title={<span className="settings-category-name">{highlightMatch(name, query)}</span>}
        description={mobile || query.trim() ? description : undefined}
        trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
      />
    );
  };

  const searching = Boolean(query.trim());
  const resultCount = categories.length + providerResults.length;
  const showOverview = mobile && !searching;
  const groups = SETTINGS_GROUPS.map(({ key, sections }) => ({
    key,
    rows: sections.flatMap((section) =>
      categories.filter((category) => category.key === section && (!showOverview || section !== 'account')),
    ),
  }));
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
        <p className="settings-nav-heading">{label('设置', 'Settings')}</p>
      )}
      {search}
      <div className="settings-category-list" ref={categoryListRef}>
        {showOverview ? (
          <div className="settings-index-overview">
            <SettingsIdentity label={label} onOpen={() => onSectionChange('account')} />
            <SettingsRow label={label('外观', 'Appearance')} className="settings-color-mode"
              control={<ColorModeChoice value={theme} onChange={onThemeChange} label={label} />} />
          </div>
        ) : null}
        {searching ? (
          <output className="settings-nav-result-count">
            {label(
              `找到 ${resultCount} 项结果`,
              `${resultCount} ${resultCount === 1 ? 'result' : 'results'}`,
            )}
          </output>
        ) : null}
        <fieldset
          className="settings-nav-categories"
          aria-label={label('设置类别', 'Settings categories')}
          onKeyDown={mobile ? undefined : onCategoryKeyDown}
        >
          {providerResults.length ? (
            <div className="settings-index-group">
              {providerResults.map((result) => (
                <GroupRow
                  key={result.key}
                  className="settings-nav-item"
                  data-provider-result={result.key}
                  title={highlightMatch(result.title, query)}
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
            </div>
          ) : null}
          {groups.map(({ key, rows }) =>
            rows.length ? (
              <div className="settings-index-section" key={key}>
                {!query.trim() ? (
                  <p className="settings-index-group-label">
                    {settingsGroupLabel(rows[0].key, label)}
                  </p>
                ) : null}
                <div className="settings-index-group">{rows.map(renderCategory)}</div>
              </div>
            ) : null,
          )}
          {categories.length === 0 && !providerResults.length ? (
            <output className="settings-nav-empty">
              {label('没有匹配的设置。', 'No matching settings.')}
            </output>
          ) : null}
        </fieldset>
      </div>
    </nav>
  );
}
