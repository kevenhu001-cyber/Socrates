import { i18n } from './workspaceUi';
import { Button } from '../../ui/v3/button';
import { PageEmptyState } from '../../ui/page/PageEmptyState';
import { Icon } from '../../icons/Icon';

import type { LibraryCategory } from './LibraryCategoryTabs';
import { triggerLibraryUpload } from './LibraryUploadInput';

interface LibraryEmptyStateProps {
  query: string;
  chip: LibraryCategory;
  canUpload: boolean;
  hasFilters: boolean;
  hasDateFilter: boolean;
}

export function LibraryEmptyState({
  query,
  chip,
  canUpload,
  hasFilters,
  hasDateFilter,
}: LibraryEmptyStateProps) {
  if (query) {
    return (
      <PageEmptyState
        icon={<Icon name="search" size={20} />}
        title={i18n('library.noMatch', 'No matching items')}
        description={i18n('library.noMatchDesc', 'Try a different search.')}
      />
    );
  }
  if (chip === 'images' && !hasFilters) {
    return (
      <PageEmptyState
        icon={<Icon name="fileImage" size={20} />}
        title={i18n('library.emptyImages', 'No images yet')}
        description={i18n('library.emptyImagesDesc', 'Images you add will appear here.')}
      />
    );
  }
  if (!canUpload) {
    return (
      <PageEmptyState
        title={i18n('library.noMatch', 'No matching items')}
        icon={<Icon name={hasDateFilter ? 'calendar' : 'search'} size={20} />}
        description={
          hasDateFilter
            ? i18n(
                'library.emptyDateFilteredDesc',
                'Try another date range or clear the date filter.',
              )
            : i18n('library.emptyFilteredDesc', 'Choose another category or file type.')
        }
      />
    );
  }
  return (
    <PageEmptyState
      className="library-empty"
      icon={<Icon name="read" size={22} />}
      title={i18n('library.emptyFiles', 'No files yet')}
      description={i18n('library.emptyFilesDesc', 'Upload a file or attach one in a conversation.')}
      action={
        <Button type="button" onClick={triggerLibraryUpload}>
          {i18n('library.upload', 'Upload files')}
        </Button>
      }
    />
  );
}
