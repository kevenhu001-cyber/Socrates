import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref } from 'react';
import { Button } from '../ui/v3/button';
import { PageSearchField } from '../ui/page/PageSearchField';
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
  general: 'gear',
  display: 'display',
  notifications: 'bell',
  personalization: 'comment',
  models: 'brain',
  apps: 'plug',
  data: 'storage',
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
          fallback={<Icon name="user" size={20} />}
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
  mobile,
  mobileIndex,
  label,
  onClose,
  onBack,
}: Readonly<{
  title: string;
  mobile: boolean;
  mobileIndex: boolean;
  label: SettingsLabel;
  onClose: () => void;
  onBack: () => void;
}>) {
  const child = mobile && !mobileIndex;
  return (
    <header className="settings-header">
      <div className="settings-header-inner">
        {mobile ? (
          <Button
            id={child ? 'settingsMobileBack' : 'settingsCloseBtn'}
            variant="ghost"
            size="icon-lg"
            className="settings-header-button"
            aria-label={child ? label('所有设置', 'All settings') : label('返回', 'Back')}
            onClick={child ? onBack : onClose}
          >
            <Icon name="chevronLeft" size={20} />
          </Button>
        ) : null}
        <div className="settings-heading">
          <h1 id="settingsTitle" data-page-title="" tabIndex={-1}>{title}</h1>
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
  onClose,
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
  onClose: () => void;
  categoryListRef: Ref<HTMLDivElement>;
  onQueryChange: (query: string) => void;
  onSectionChange: (section: SettingsSection) => void;
}>) {
  const searchInput = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);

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
    ).filter((item) => !item.closest('[hidden]'));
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
            <Icon name={categoryIcon} size={mobile ? 20 : 16} />
          </span>
        }
        title={<span className="settings-category-name">{highlightMatch(name, query)}</span>}
        description={searching ? description : undefined}
        trailing={<Icon name="chevronRight" className="settings-category-chevron" size={16} />}
      />
    );
  };

  const searching = Boolean(query.trim());
  const resultCount = categories.length + providerResults.length;
  const showIdentity = mobile && !searching;
  const groups = SETTINGS_GROUPS.map(({ key, sections }) => ({
    key,
    rows: sections.flatMap((section) =>
      categories.filter((category) => category.key === section && (!showIdentity || section !== 'account')),
    ),
  }));
  const search = (
    <div className="settings-search">
      <PageSearchField
        inputId="settingsSearchInput"
        inputRef={searchInput}
        label={label('搜索设置', 'Search settings')}
        query={query}
        onQuery={onQueryChange}
        clear={{
          label: label('清除搜索', 'Clear search'),
          onClick: () => {
            onQueryChange('');
            searchInput.current?.focus();
          },
        }}
      />
    </div>
  );

  return (
    <nav className="settings-nav" aria-label={label('设置分类', 'Settings categories')}>
      {!mobile ? (
        <div className="settings-rail-header">
          <Button
            id="settingsCloseBtn"
            variant="ghost"
            size="icon-sm"
            className="settings-header-button"
            aria-label={label('关闭设置', 'Close settings')}
            onClick={onClose}
          >
            <Icon name="chevronLeft" size={16} />
          </Button>
          <span>{label('设置', 'Settings')}</span>
        </div>
      ) : null}
      {search}
      <div className="settings-category-list" ref={categoryListRef}>
        {showIdentity ? (
          <SettingsIdentity label={label} onOpen={() => onSectionChange('account')} />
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
                      <Icon name="brain" size={20} />
                    )
                  }
                  onClick={(event) => onProviderResult(result.target, event.currentTarget)}
                />
              ))}
            </div>
          ) : null}
          {groups.map(({ key, rows }) => {
            if (!rows.length) return null;
            const groupName = settingsGroupLabel(rows[0].key, label);
            const expanded = searching || mobile || !collapsed.includes(key);
            return (
              <div className="settings-index-section" key={key}>
                {searching ? null : mobile ? (
                  <p className="settings-index-group-label">{groupName}</p>
                ) : (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="settings-index-group-label settings-group-toggle"
                    aria-expanded={expanded}
                    aria-controls={`settings-group-${key}`}
                    onClick={() => setCollapsed((current) => (
                      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
                    ))}
                  >
                    <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} />
                    {groupName}
                  </Button>
                )}
                <div id={`settings-group-${key}`} className="settings-index-group" hidden={!expanded}>
                  {rows.map(renderCategory)}
                </div>
              </div>
            );
          })}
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
