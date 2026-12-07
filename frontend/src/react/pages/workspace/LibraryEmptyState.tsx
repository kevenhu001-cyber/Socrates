import { i18n } from './workspaceUi';
import { Button } from '../../ui/v3/button';
import { PageEmptyState } from '../../ui/page/PageEmptyState';
import { Icon } from '../../icons/Icon';

import { triggerLibraryUpload } from './LibraryUploadInput';

interface LibraryEmptyStateProps {
  query: string;
  chip: 'recommend' | 'favorite' | 'folder' | 'images' | 'all';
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
  /* 2026-11-29 ChatGPT 「全部」 reference: a gray section label, then one
     large rounded tile with a preview sheet and a centered caption below it
     (the reference's 「从模板开始」 grammar). Socrates has no templates, so the
     tile is the upload affordance itself rather than a fake template. */
  return (
    <section className="library-empty" aria-labelledby="library-empty-title">
      <p className="library-empty-label">{i18n('library.emptyStartLabel', '从上传开始')}</p>
      <div className="library-empty-card">
        <div className="library-empty-sheet">
          <span className="library-empty-glyph" aria-hidden="true">
            <Icon name="arrowUp" size={22} />
          </span>
          <span className="library-empty-doc" aria-hidden="true">
            <Icon name="read" size={20} />
            <span className="library-empty-doc-copy">
              <i />
              <i />
            </span>
          </span>
          {canUpload ? (
            <Button
              type="button"
              className="library-empty-upload"
              onClick={() => triggerLibraryUpload()}
            >
              {i18n('library.upload', '上传文件')}
            </Button>
          ) : null}
        </div>
      </div>
      <h2 id="library-empty-title" className="library-empty-title">
        {i18n('library.emptyFiles', '你的资料库已就绪')}
      </h2>
      <p className="library-empty-desc">
        {i18n('library.emptyFilesDesc', '上传文件，或在对话中添加附件。')}
      </p>
    </section>
  );
}
