import { useState } from 'react';
import { getFileExtension } from '../../attachments/FileCard';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Image } from '@openai/apps-sdk-ui/components/Image';
import { Label as ShadcnLabel } from '../../ui/v3/form';
import { Checkbox } from '../../ui/v3/checkbox';
import { Button as UiButton } from '../../ui/Button';
import { PageIconButton } from '../../ui/page/PageIconAction';
import { Icon } from '../../icons/Icon';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { LibraryDisplayItem } from './library.types';
import { librarySelectionKey } from './librarySelection';
import { getFileTypeCategory, fileTypeGlyph } from './libraryFileTypes';
import { fileSize, i18n, libraryDate, MoreIcon } from './workspaceUi';

function LibraryItemName({
  isRenaming,
  name,
  item,
  itemKey,
  dispatch,
}: Readonly<{
  isRenaming: boolean;
  name: string;
  item: LibraryDisplayItem;
  itemKey: string;
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
}>) {
  if (isRenaming) {
    return (
      <Input
        variant="outline"
        size="sm"
        className="library-rename-input"
        aria-label={i18n('library.rename', 'Rename')}
        type="text"
        autoSelect
        defaultValue={name}
        maxLength={255}
        autoFocus
        data-rename-id={item.id}
        data-rename-key={itemKey}
        onKeyDown={(e) => {
          if (e.key === 'Enter') dispatch.saveRename(e.currentTarget);
          if (e.key === 'Escape') dispatch.cancelRename();
        }}
      />
    );
  }
  return (
    <UiButton
      type="button"
      className="library-item-name library-open-item"
      title={name}
      onClick={(event) => {
        event.stopPropagation();
        dispatch.openItem(item.id, item.kind || 'file', itemKey);
      }}
    >
      {name}
    </UiButton>
  );
}

function LibraryRowActions({
  name,
  item,
  itemKey,
  tab,
  dispatch,
}: Readonly<{
  name: string;
  item: LibraryDisplayItem;
  itemKey: string;
  tab: string;
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
}>) {
  const label = `${name}: ${i18n('sidebar.nav.more', 'More')}`;
  return (
    <Menu modal={false}>
      <Menu.Trigger>
        <PageIconButton className="library-row-more-btn" aria-label={label}>
          <MoreIcon />
        </PageIconButton>
      </Menu.Trigger>
      <Menu.Content align="end" minWidth={176}>
        <Menu.Item
          className="flex items-center gap-2"
          onSelect={() => dispatch.startRename(item.id, itemKey)}
        >
          <Icon name="edit" size={16} />
          {i18n('library.rename', 'Rename')}
        </Menu.Item>
        {tab === 'files' && (
          <>
            <Menu.Link
              className="library-row-menu-link flex items-center gap-2"
              href={'/api/v2/files/' + encodeURIComponent(item.id) + '/raw'}
              download={name}
            >
              <Icon name="download" size={16} />
              {i18n('library.download', 'Download original')}
            </Menu.Link>
            <Menu.Item
              className="flex items-center gap-2 text-destructive"
              onSelect={() => dispatch.deleteFile(item.id)}
            >
              <Icon name="trash" size={16} />
              {i18n('common.delete', 'Delete')}
            </Menu.Item>
          </>
        )}
      </Menu.Content>
    </Menu>
  );
}

function LibraryItemRow({
  item,
  itemKey,
  tab,
  selection,
  renameItem,
  dispatch,
  viewMode,
}: Readonly<{
  item: LibraryDisplayItem;
  itemKey: string;
  tab: string;
  selection: Record<string, boolean>;
  renameItem: string | null;
  viewMode: 'list' | 'grid';
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
}>) {
  const name = item.name || item.title || i18n('library.untitled', 'Untitled');
  const isSelected = !!selection[librarySelectionKey(item)];
  const isRenaming = renameItem === item.id;
  const category = getFileTypeCategory(item);
  const ext = getFileExtension(name);
  const thumbnailUrl = '/api/v2/files/' + encodeURIComponent(item.id) + '/raw?inline=1';
  const [failedThumbnail, setFailedThumbnail] = useState('');
  const showThumbnail =
    viewMode === 'grid' &&
    category === 'image' &&
    tab === 'files' &&
    failedThumbnail !== thumbnailUrl;
  const timestamp = libraryDate(item.uploadedAt || item.updatedAt);

  return (
    <div className={'workspace-row library-row' + (isSelected ? ' library-row-selected' : '')}>
      <ShadcnLabel className="library-checkbox-label" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          className="library-checkbox"
          checked={isSelected}
          onCheckedChange={(checked) => dispatch.toggleSelect(item, checked)}
          aria-label={'Select ' + name}
        />
      </ShadcnLabel>
      <UiButton
        type="button"
        aria-label={name}
        className={
          'workspace-row-icon library-file-icon library-file-' +
          category +
          (item.kind === 'image' ? ' is-image' : '')
        }
        onClick={() => dispatch.openItem(item.id, item.kind || 'file', itemKey)}
      >
        {showThumbnail ? (
          <Image
            key={thumbnailUrl}
            className="library-image-thumbnail"
            src={thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailedThumbnail(thumbnailUrl)}
          />
        ) : (
          fileTypeGlyph(item)
        )}
        {viewMode === 'grid' && ext && !showThumbnail ? (
          <span className="library-file-extension" aria-hidden="true">
            {ext}
          </span>
        ) : null}
      </UiButton>
      <div
        className="workspace-row-copy"
        onClick={() => {
          if (!isRenaming) dispatch.openItem(item.id, item.kind || 'file', itemKey);
        }}
      >
        <LibraryItemName
          isRenaming={isRenaming}
          name={name}
          item={item}
          itemKey={itemKey}
          dispatch={dispatch}
        />
        <span className="library-mobile-meta">
          {[ext, fileSize(item), timestamp].filter(Boolean).join(' · ')}
        </span>
      </div>
      <span className="library-updated">{timestamp}</span>
      <span className="library-size">{fileSize(item)}</span>
      <span className="library-row-actions">
        <LibraryRowActions
          name={name}
          item={item}
          itemKey={itemKey}
          tab={tab}
          dispatch={dispatch}
        />
      </span>
    </div>
  );
}

export { LibraryItemRow };
