import type { ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { PageIconButton } from '../ui/page/PageIconAction';

export interface DetailSurfaceOptions {
  owner: string;
  title: string;
  meta?: string;
  closeLabel: string;
  content: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
}

export function DetailSurfaceView({
  options,
  onClose,
}: {
  options: DetailSurfaceOptions | null;
  onClose: () => void;
}) {
  const { owner, title = '', meta = '', actions, content, closeLabel = '' } = options ?? {};
  const isFilePreview = owner === 'doc-preview' || owner === 'library';
  const filePreviewAttribute = isFilePreview || undefined;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="detail-backdrop"
        data-detail-file-preview={filePreviewAttribute}
        tabIndex={-1}
        aria-label={closeLabel}
        onClick={onClose}
      />
      <aside
        className="detail-surface artifact-preview-drawer"
        role="dialog"
        aria-labelledby="detailSurfaceTitle"
        data-detail-owner={owner}
        data-detail-file-preview={filePreviewAttribute}
      >
        <header className="detail-header">
          {isFilePreview ? (
            <span className="detail-file-mark" aria-hidden="true">
              <Icon name="document" size={18} />
            </span>
          ) : null}
          <div className="detail-heading">
            <h2 id="detailSurfaceTitle" title={isFilePreview ? title : undefined}>
              {title}
            </h2>
            <p className="detail-meta" hidden={!meta}>
              {meta}
            </p>
          </div>
          <div className="detail-actions">
            {actions}
            {isFilePreview ? (
              <PageIconButton
                className="detail-close artifact-preview-close"
                aria-label={closeLabel}
                onClick={onClose}
              >
                <Icon name="close" size={20} />
              </PageIconButton>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="detail-close artifact-preview-close"
                aria-label={closeLabel}
                onClick={onClose}
              >
                <Icon name="close" size={18} aria-hidden="true" />
              </Button>
            )}
          </div>
        </header>
        <div className="detail-body">{content}</div>
      </aside>
    </>
  );
}
