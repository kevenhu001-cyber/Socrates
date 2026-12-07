import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import {
  DateRangePicker,
  type DateRange,
  type DateRangeShortcut,
} from '@openai/apps-sdk-ui/components/DateRangePicker';
import { X } from '@openai/apps-sdk-ui/components/Icon';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { DateTime } from 'luxon';
import { useRef, type Ref } from 'react';
import { MENU_ANCHOR_GAP } from '../../menu/menuPrimitive';
import { useMobileViewport } from '../../sidebar-chrome/useMobileViewport';
import { Button } from '../../ui/v3/button';
import { PageIconButton } from '../../ui/page/PageIconAction';
import { PageFilterChip } from '../../ui/page/PageFilterChip';
import { Icon } from '../../icons/Icon';
import { PageViewToggle } from '../../ui/page/PageTabs';
import { t as translate } from '../../../ui/legacyI18n.ts';
import type { useWorkspaceDispatch } from './workspace.hooks';
import { ChevronDownIcon, FilterIcon, i18n } from './workspaceUi';
import { triggerLibraryUpload } from './LibraryUploadInput';
import { PageHeader } from '../../ui/page/PageHeader';
import { PageSearchField } from '../../ui/page/PageSearchField';
import { PageToolbar } from '../../ui/page/PageToolbar';

const FILE_TYPE_FILTERS = [
  { id: 'all', labelKey: 'library.filter.all', fallback: 'All' },
  { id: 'image', labelKey: 'library.filter.images', fallback: 'Images' },
  { id: 'doc', labelKey: 'library.filter.docs', fallback: 'Documents' },
  { id: 'table', labelKey: 'library.filter.tables', fallback: 'Tables' },
  { id: 'code', labelKey: 'library.filter.code', fallback: 'Code' },
  { id: 'audio', labelKey: 'library.filter.audio', fallback: 'Audio' },
  { id: 'video', labelKey: 'library.filter.video', fallback: 'Video' },
] as const;

function fileTypeOption(value: string) {
  return FILE_TYPE_FILTERS.find((filter) => filter.id === value) || FILE_TYPE_FILTERS[0];
}

export function LibraryActiveFilter({
  typeFilter,
  onClear,
}: Readonly<{ typeFilter: string; onClear: () => void }>) {
  const filter = fileTypeOption(typeFilter);
  if (filter.id === 'all') return null;
  const label = i18n(filter.labelKey, filter.fallback);
  return (
    <div className="library-active-filters">
      <PageFilterChip
        label={label}
        removeLabel={i18n('library.clearTypeFilter', 'Clear file type filter: {type}').replace(
          '{type}',
          label,
        )}
        onRemove={onClear}
      />
    </div>
  );
}

function libraryDateShortcuts(): DateRangeShortcut[] {
  const trailingDays = (days: number): DateRange => {
    const today = DateTime.local().startOf('day');
    return [today.minus({ days: days - 1 }), today];
  };
  return [
    { label: i18n('library.dateLast7Days', 'Last 7 days'), getDateRange: () => trailingDays(7) },
    { label: i18n('library.dateLast30Days', 'Last 30 days'), getDateRange: () => trailingDays(30) },
    {
      label: i18n('library.dateThisMonth', 'This month'),
      getDateRange: () => {
        const today = DateTime.local().startOf('day');
        return [today.startOf('month'), today];
      },
    },
  ];
}

export function LibraryDateFilter({
  value,
  onChange,
}: Readonly<{ value: DateRange | null; onChange: (value: DateRange | null) => void }>) {
  const group = useRef<HTMLDivElement>(null);
  const size = useMobileViewport() ? '2xl' : 'lg';
  const label = i18n('library.filterByDate', 'File date');
  const clearLabel = i18n('library.clearDateFilter', 'Clear file date filter');
  return (
    <div ref={group} className="library-date-filter" role="group" aria-label={label}>
      <DateRangePicker
        value={value}
        onChange={onChange}
        shortcuts={libraryDateShortcuts()}
        placeholder={label}
        align="start"
        alignOffset={0}
        triggerClassName="library-date-trigger"
        triggerDateFormat="yyyy-LL-dd"
        dropdownIconType="none"
        size={size}
        pill
      />
      {value ? (
        <SdkButton
          type="button"
          color="secondary"
          variant="ghost"
          size={size}
          uniform
          pill
          aria-label={clearLabel}
          title={clearLabel}
          onClick={() => {
            onChange(null);
            group.current
              ?.querySelector<HTMLElement>('.library-date-trigger')
              ?.focus({ preventScroll: true });
          }}
        >
          <X aria-hidden="true" />
        </SdkButton>
      ) : null}
    </div>
  );
}

export interface LibraryToolbarProps {
  readonly query: string;
  readonly filterRef: Ref<HTMLButtonElement>;
  readonly dispatch: ReturnType<typeof useWorkspaceDispatch>;
  readonly viewMode: 'list' | 'grid';
  readonly onViewModeChange: (mode: 'list' | 'grid') => void;
  readonly typeFilter: string;
  readonly onTypeFilterChange: (filter: string) => void;
}

function LibraryNewAction() {
  return (
    <Menu modal={false}>
      <Menu.Trigger>
        <Button
          className="library-new-pill ui-page-primary-action"
          aria-label={i18n('library.new', '新建')}
        >
          <Icon name="plus" size={18} className="ui-page-primary-plus" />
          <span>{i18n('library.new', '新建')}</span>
          <ChevronDownIcon />
        </Button>
      </Menu.Trigger>
      <Menu.Content align="end" minWidth={144}>
        <Menu.Item onSelect={triggerLibraryUpload}>{i18n('library.upload', '上传文件')}</Menu.Item>
      </Menu.Content>
    </Menu>
  );
}

function LibraryTypeFilter({
  filterRef,
  typeFilter,
  onTypeFilterChange,
}: Readonly<{
  filterRef: Ref<HTMLButtonElement>;
  typeFilter: string;
  onTypeFilterChange: (type: string) => void;
}>) {
  const activeFilter = fileTypeOption(typeFilter);
  const filterLabel = i18n('library.filterByType', 'Filter by file type');
  const triggerLabel =
    typeFilter === 'all'
      ? filterLabel
      : `${filterLabel} · ${i18n(activeFilter.labelKey, activeFilter.fallback)}`;

  return (
    <Menu modal={false}>
      <Menu.Trigger>
        <PageIconButton
          ref={filterRef}
          className="library-tool-btn"
          selected={typeFilter !== 'all'}
          aria-label={triggerLabel}
          title={triggerLabel}
        >
          <FilterIcon />
        </PageIconButton>
      </Menu.Trigger>
      <Menu.Content align="end" alignOffset={0} sideOffset={MENU_ANCHOR_GAP} minWidth={192}>
        <Menu.Item className="library-type-menu-heading">
          <span aria-hidden="true">{filterLabel}</span>
        </Menu.Item>
        <Menu.RadioGroup value={activeFilter.id} onChange={onTypeFilterChange}>
          {FILE_TYPE_FILTERS.map((filter) => (
            <Menu.RadioItem key={filter.id} value={filter.id} className="library-type-menu-option">
              {i18n(filter.labelKey, filter.fallback)}
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu>
  );
}

export function LibraryToolbar({
  query,
  filterRef,
  dispatch,
  viewMode,
  onViewModeChange,
  typeFilter,
  onTypeFilterChange,
}: LibraryToolbarProps) {
  const searchRef = useRef<HTMLInputElement>(null);

  function clearSearch() {
    dispatch.filter('');
    searchRef.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <PageHeader
        titleId="library-directory-title"
        title={i18n('sidebar.library.title', '资料库')}
        description={i18n('library.directoryDesc', 'Files and items you have added or created.')}
        actions={<LibraryNewAction />}
      />

      <PageToolbar className="library-toolbar">
        <PageSearchField
          className="library-search-pill"
          label={i18n('library.filterPlaceholder', '搜索资料库')}
          query={query}
          inputRef={searchRef}
          onQuery={dispatch.filter}
          clear={{ label: i18n('session.clearSearch', 'Clear search'), onClick: clearSearch }}
        />
        <div className="ui-page-toolbar-end library-toolbar-controls">
          <PageViewToggle
            className="library-view-switcher"
            value={viewMode}
            onChange={onViewModeChange}
            ariaLabel={i18n('library.viewMode', 'View mode')}
            gridLabel={translate('chrome.gridView')}
            listLabel={translate('chrome.listView')}
            gridI18nKey="chrome.gridView"
            listI18nKey="chrome.listView"
          />
          <LibraryTypeFilter
            filterRef={filterRef}
            typeFilter={typeFilter}
            onTypeFilterChange={onTypeFilterChange}
          />
        </div>
      </PageToolbar>
    </>
  );
}
