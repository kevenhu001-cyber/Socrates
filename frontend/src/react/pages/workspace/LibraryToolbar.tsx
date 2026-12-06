import { useState } from 'react';
import { DeferredMenu } from '../../menu/DeferredMenu';
import { Button, SurfaceButton } from '../../ui/v3/button';
import { Icon } from '../../icons/Icon';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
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

export interface LibraryToolbarProps {
  readonly query: string;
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
  typeFilter,
  onTypeFilterChange,
}: Readonly<{
  typeFilter: string;
  onTypeFilterChange: (type: string) => void;
}>) {
  const [open, setOpen] = useState(false);
  const activeFilter =
    FILE_TYPE_FILTERS.find((filter) => filter.id === typeFilter) || FILE_TYPE_FILTERS[0];
  const filterLabel = i18n('library.filterByType', 'Filter by file type');
  const triggerLabel =
    typeFilter === 'all'
      ? filterLabel
      : `${filterLabel} · ${i18n(activeFilter.labelKey, activeFilter.fallback)}`;

  return (
    <DeferredMenu
      open={open}
      onOpenChange={setOpen}
      className="library-type-menu"
      label={filterLabel}
      trigger={
        <SurfaceButton
          className="btn-icon utility library-tool-btn"
          data-active={typeFilter === 'all' ? undefined : 'true'}
          aria-label={triggerLabel}
          title={triggerLabel}
        >
          <FilterIcon />
        </SurfaceButton>
      }
    >
      {({ FoundationMenuRadioGroup, FoundationMenuRadioItem }) => (
        <>
          <div className="library-type-menu-heading" aria-hidden="true">
            {filterLabel}
          </div>
          <FoundationMenuRadioGroup value={activeFilter.id} onValueChange={onTypeFilterChange}>
            {FILE_TYPE_FILTERS.map((filter) => (
              <FoundationMenuRadioItem key={filter.id} value={filter.id}>
                <span>{i18n(filter.labelKey, filter.fallback)}</span>
                {activeFilter.id === filter.id ? (
                  <Icon name="check" className="library-type-menu-check" />
                ) : null}
              </FoundationMenuRadioItem>
            ))}
          </FoundationMenuRadioGroup>
        </>
      )}
    </DeferredMenu>
  );
}

export function LibraryToolbar({
  query,
  dispatch,
  viewMode,
  onViewModeChange,
  typeFilter,
  onTypeFilterChange,
}: LibraryToolbarProps) {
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
          onQuery={dispatch.filter}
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
          <LibraryTypeFilter typeFilter={typeFilter} onTypeFilterChange={onTypeFilterChange} />
        </div>
      </PageToolbar>
    </>
  );
}
