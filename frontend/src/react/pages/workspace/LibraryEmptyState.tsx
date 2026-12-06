import { i18n } from './workspaceUi';
import { Button } from '../../ui/v3/button';
import { PageEmptyState } from '../../ui/page/PageEmptyState';

import { triggerLibraryUpload } from './LibraryUploadInput';

interface LibraryEmptyStateProps {
  query: string;
  chip: 'recommend' | 'favorite' | 'folder' | 'images' | 'all';
  canUpload: boolean;
}

export function LibraryEmptyState({ query, chip, canUpload }: LibraryEmptyStateProps) {
  if (query) {
    return (
      <PageEmptyState
        title={i18n('library.noMatch', 'No matching items')}
        description={i18n('library.noMatchDesc', 'Try a different search.')}
      />
    );
  }
  if (chip === 'images') {
    return (
      <PageEmptyState
        title={i18n('library.emptyImages', 'No images yet')}
        description={i18n('library.emptyImagesDesc', 'Images you add will appear here.')}
      />
    );
  }
  if (!canUpload) {
    return (
      <PageEmptyState
        title={i18n('library.noMatch', 'No matching items')}
        description={i18n('library.emptyFilteredDesc', 'Choose another category or file type.')}
      />
    );
  }
  return (
    <PageEmptyState
      className="library-empty"
      icon="chromeLibrary"
      title={i18n('library.emptyFiles', 'Your library is ready')}
      description={i18n('library.emptyFilesDesc', 'Upload a file, or add an attachment in a chat.')}
      action={
        <Button type="button" onClick={() => triggerLibraryUpload()}>
          {i18n('library.upload', 'Upload files')}
        </Button>
      }
    />
  );
}
