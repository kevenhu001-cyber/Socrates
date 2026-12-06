import { useMemo, useRef, useState } from 'react';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { LibraryDisplayItem, LibraryViewData } from './library.types';
import { getFileTypeCategory } from './libraryFileTypes';
import { LibraryItemRow } from './LibraryItemRow';
import { i18n } from './workspaceUi';
import { LibraryCategoryTabs } from './LibraryCategoryTabs';
import { LibraryEmptyState } from './LibraryEmptyState';
import { LibrarySelectionBar } from './LibrarySelectionBar';
import { LibraryActiveFilter, LibraryToolbar } from './LibraryToolbar';
import { PageCollectionCard, PageShell } from '../../layout/PageShell';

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
  const filterRef = useRef<HTMLButtonElement>(null);

  const allItems = useMemo<LibraryDisplayItem[]>(() => {
    const rawFiles: LibraryDisplayItem[] = (data.files || []).map((f) => ({
      ...f,
      itemType: 'files' as const,
    }));
    const rawArtifacts: LibraryDisplayItem[] = (data.artifacts || []).map((a) => ({
      ...a,
      itemType: 'artifacts' as const,
    }));
    if (chip === 'images') {
      return [...rawFiles, ...rawArtifacts].filter((item) => {
        const isImgKind = item.kind === 'image';
        const isImgExt = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(item.name || item.title || '');
        return isImgKind || isImgExt;
      });
    }
    if (chip === 'folder') {
      return [...rawFiles, ...rawArtifacts].filter((item) => item.kind === 'folder');
    }
    if (chip === 'favorite') {
      return [...rawFiles, ...rawArtifacts].filter((item) => Boolean(item.pinned || item.favorite));
    }
    return [...rawFiles, ...rawArtifacts];
  }, [data.files, data.artifacts, chip]);

  const items = useMemo(() => {
    const byType =
      typeFilter === 'all'
        ? allItems
        : allItems.filter((item) => getFileTypeCategory(item) === typeFilter);
    const q = data.query.trim().toLowerCase();
    if (!q) return byType;
    return byType.filter((item) => (item.name || item.title || '').toLowerCase().includes(q));
  }, [allItems, data.query, typeFilter]);

  const anySelected = items.some((item) => !!data.selection[item.id]);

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
      <LibraryActiveFilter
        typeFilter={typeFilter}
        onClear={() => {
          setTypeFilter('all');
          filterRef.current?.focus({ preventScroll: true });
        }}
      />

      {items.length > 0 && (
        <p className="library-result-count" role="status">
          {i18n('library.resultCount', '{n} items').replace('{n}', String(items.length))}
        </p>
      )}
      {anySelected && (
        <LibrarySelectionBar
          items={items}
          chip={chip}
          selection={data.selection}
          dispatch={dispatch}
        />
      )}

      {items.length === 0 ? (
        <LibraryEmptyState
          query={data.query.trim()}
          chip={chip}
          hasTypeFilter={typeFilter !== 'all'}
          canUpload={
            !data.query.trim() &&
            typeFilter === 'all' &&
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
