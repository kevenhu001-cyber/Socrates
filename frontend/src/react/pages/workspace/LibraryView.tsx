import type { DateRange } from '@openai/apps-sdk-ui/components/DateRangePicker';
import { useMemo, useRef, useState } from 'react';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { LibraryDisplayItem, LibraryViewData } from './library.types';
import { librarySelectionKey } from './librarySelection';
import { getFileTypeCategory } from './libraryFileTypes';
import { LibraryItemRow } from './LibraryItemRow';
import { i18n } from './workspaceUi';
import { LibraryCategoryTabs } from './LibraryCategoryTabs';
import { LibraryEmptyState } from './LibraryEmptyState';
import { LibrarySelectionBar } from './LibrarySelectionBar';
import { LibraryActiveFilter, LibraryDateFilter, LibraryToolbar } from './LibraryToolbar';
import { PageCollectionCard, PageShell } from '../../layout/PageShell';

/** Match the row's timestamp: upload for files and last update for artifacts. */
function libraryTimestamp(item: LibraryDisplayItem) {
  return Date.parse(item.uploadedAt || item.updatedAt || '');
}

function LibraryView({
  data,
  dispatch,
}: Readonly<{
  data: LibraryViewData;
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
}>) {
  const [chip, setChip] = useState<'recommend' | 'favorite' | 'folder' | 'images' | 'all'>(
    'recommend',
  );
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRange | null>(null);
  const filterRef = useRef<HTMLButtonElement>(null);

  const libraryItems = useMemo<LibraryDisplayItem[]>(() => {
    const rawFiles: LibraryDisplayItem[] = (data.files || []).map((f) => ({
      ...f,
      itemType: 'files' as const,
    }));
    const rawArtifacts: LibraryDisplayItem[] = (data.artifacts || []).map((a) => ({
      ...a,
      itemType: 'artifacts' as const,
    }));
    return [...rawFiles, ...rawArtifacts];
  }, [data.files, data.artifacts]);
  const hasDatedItems = useMemo(
    () => libraryItems.some((item) => Number.isFinite(libraryTimestamp(item))),
    [libraryItems],
  );
  const allItems = useMemo(() => {
    if (chip === 'images') {
      return libraryItems.filter((item) => {
        const isImgKind = item.kind === 'image';
        const isImgExt = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(item.name || item.title || '');
        return isImgKind || isImgExt;
      });
    }
    if (chip === 'folder') {
      return libraryItems.filter((item) => item.kind === 'folder');
    }
    if (chip === 'favorite') {
      return libraryItems.filter((item) => Boolean(item.pinned || item.favorite));
    }
    return libraryItems;
  }, [libraryItems, chip]);

  const items = useMemo(() => {
    const q = data.query.trim().toLowerCase();
    // Use the next local midnight as the exclusive end: the selected end
    // day is included even when a daylight-saving transition changes its length.
    const start = dateRange?.[0].startOf('day').toMillis();
    const end = dateRange?.[1].plus({ days: 1 }).startOf('day').toMillis();
    return allItems.filter((item) => {
      if (typeFilter !== 'all' && getFileTypeCategory(item) !== typeFilter) return false;
      if (start !== undefined && end !== undefined) {
        const time = libraryTimestamp(item);
        if (!(time >= start && time < end)) return false;
      }
      return !q || (item.name || item.title || '').toLowerCase().includes(q);
    });
  }, [allItems, data.query, dateRange, typeFilter]);

  function changeDateRange(next: DateRange | null) {
    // A narrowed or cleared range must not retain selections from the old view.
    if (Object.keys(data.selection).length) dispatch.clearSelection();
    setDateRange(next);
  }

  const anySelected = items.some((item) => !!data.selection[librarySelectionKey(item)]);

  return (
    <PageShell
      titleId="library-directory-title"
      hideHeader
      maxWidth="wide"
      className="library-directory"
    >
      <LibraryToolbar
        query={data.query}
        filterRef={filterRef}
        dispatch={dispatch}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
      />
      <LibraryCategoryTabs chip={chip} onChipChange={setChip} dispatch={dispatch} />
      {hasDatedItems || dateRange || typeFilter !== 'all' ? (
        <div className="library-filters-row">
          {hasDatedItems || dateRange ? (
            <LibraryDateFilter value={dateRange} onChange={changeDateRange} />
          ) : null}
          <LibraryActiveFilter
            typeFilter={typeFilter}
            onClear={() => {
              setTypeFilter('all');
              filterRef.current?.focus({ preventScroll: true });
            }}
          />
        </div>
      ) : null}

      {items.length > 0 && (
        <p className="library-result-count" role="status">
          {i18n('library.resultCount', '{n} items').replace('{n}', String(items.length))}
        </p>
      )}
      {anySelected && (
        <LibrarySelectionBar items={items} selection={data.selection} dispatch={dispatch} />
      )}

      {items.length === 0 ? (
        <LibraryEmptyState
          query={data.query.trim()}
          chip={chip}
          hasFilters={typeFilter !== 'all' || dateRange !== null}
          hasDateFilter={dateRange !== null}
          canUpload={
            !data.query.trim() &&
            typeFilter === 'all' &&
            !dateRange &&
            (chip === 'recommend' || chip === 'all') &&
            allItems.length === 0
          }
        />
      ) : (
        <PageCollectionCard
          className={`ui-collection workspace-table library-list view-${viewMode}`}
        >
          <div className="ui-collection-head workspace-table-head library-desktop-table-head">
            <span>{i18n('library.columnName', 'Name')}</span>
            <span>{i18n('library.columnModified', 'Modified')}</span>
            <span>{i18n('library.columnSize', 'Size')}</span>
            <span />
          </div>
          <div className="ui-collection-body">
            {items.map((item) => (
              <LibraryItemRow
                key={`${item.itemType}:${item.id}`}
                item={item}
                itemKey={item.itemType || 'files'}
                tab={item.itemType || 'files'}
                selection={data.selection}
                renameItem={data.renameItem}
                dispatch={dispatch}
                viewMode={viewMode}
              />
            ))}
          </div>
        </PageCollectionCard>
      )}
    </PageShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Projects sub-component                                             */
/* ------------------------------------------------------------------ */

export { LibraryView };
