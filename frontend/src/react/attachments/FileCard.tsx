import { ArrowRotateCw, X } from '@openai/apps-sdk-ui/components/Icon';
import { CircularProgress, LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { FileIcon } from './FileIcon';
import { i18n } from '../../ui/legacyI18n.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';

export interface FileCardProps {
  name: string;
  size?: number;
  uploadProgress?: number;
  status?: 'uploading' | 'done' | 'error';
  error?: string;
  subCaption?: string;
  onRetry?: () => void;
  onRemove?: () => void;
  onOpen?: () => void;
  href?: string;
  className?: string;
  thumbnailFileId?: string;
}

export function getFileExtension(name: string | undefined): string {
  if (!name) return '';
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toUpperCase();
}

export function formatFileSize(bytes?: number): string {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

const REMOVE_ICON = <X width={12} height={12} aria-hidden="true" />;
const RETRY_ICON = <ArrowRotateCw width={18} height={18} aria-hidden="true" />;

function renderIconNode(
  ext: string,
  status?: string,
  onRetry?: () => void,
  uploadProgress?: number,
  name?: string,
): ReactNode {
  if (status === 'uploading') {
    if (uploadProgress !== undefined && Number.isFinite(uploadProgress)) {
      const progress = Math.max(0, Math.min(100, Math.round(uploadProgress)));
      return (
        <CircularProgress
          className="file-card-upload-progress"
          role="progressbar"
          aria-label={i18n('chat.attach.uploadProgress', 'Upload progress') + ': ' + name}
          aria-valuenow={progress}
          progress={progress}
          size={20}
          trackColor="var(--ui-bg-control)"
          trackActiveColor="var(--ui-text-secondary)"
        />
      );
    }
    return <LoadingIndicator className="file-card-spinner" aria-hidden="true" />;
  }
  if (status === 'error' && onRetry) {
    return (
      <Button
        variant="plain"
        className="file-card-retry-btn"
        aria-label={i18n('chat.attach.retry.aria', 'Retry upload')}
        onClick={(e) => {
          e.stopPropagation();
          onRetry();
        }}
      >
        {RETRY_ICON}
      </Button>
    );
  }
  return <FileIcon ext={ext} />;
}

function resolveCardClasses(
  editable: boolean,
  status: string,
  clickable: boolean,
  extra: string,
): string {
  return [
    'file-card',
    'attachment-chip',
    'is-file',
    editable ? 'editable' : '',
    status === 'error' ? 'error' : '',
    status === 'uploading' ? 'uploading pending' : '',
    clickable ? 'clickable' : '',
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

function FileCardBody({
  iconNode,
  name,
  description,
  onRemove,
  thumbnail,
  loading,
  draft,
}: {
  draft?: boolean;
  thumbnail?: string;
  loading?: boolean;
  iconNode: ReactNode;
  name: string;
  description: string;
  onRemove?: () => void;
}) {
  const removeLabel = i18n('chat.attach.remove.aria', 'Remove attachment');
  return (
    <>
      {draft ? (
        <div className={`file-card-preview${loading ? ' skeleton-shimmer' : ''}`}>
          {thumbnail ? <img src={thumbnail} alt="" /> : null}
        </div>
      ) : null}
      <div className="file-card-icon">{iconNode}</div>
      <div className="file-card-content">
        <div className="file-card-caption" title={name}>
          {name}
        </div>
        <div className="file-card-subcaption" title={description}>
          {description}
        </div>
      </div>
      {onRemove ? (
        <Button
          variant="plain"
          className="file-card-remove"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }}
        >
          {REMOVE_ICON}
        </Button>
      ) : null}
    </>
  );
}

export function FileCard({
  name,
  size,
  uploadProgress,
  status = 'done',
  error,
  subCaption,
  onRetry,
  onRemove,
  onOpen,
  href,
  className = '',
  thumbnailFileId,
}: FileCardProps) {
  const ext = getFileExtension(name);
  const [thumbnail, setThumbnail] = useState('');
  useEffect(() => {
    setThumbnail('');
    if (!thumbnailFileId || ext !== 'PDF') return;
    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/v2/files/${encodeURIComponent(thumbnailFileId)}/raw`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const task = pdfjs.getDocument({
          data,
          cMapUrl: '/assets/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
        });
        try {
          const doc = await task.promise;
          const page = await doc.getPage(1);
          const viewport = page.getViewport({ scale: 0.5 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const context = canvas.getContext('2d');
          if (!context) return;
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          if (!cancelled) setThumbnail(canvas.toDataURL());
        } finally {
          await task.destroy();
        }
      } catch (error) {
        /* A missing thumbnail leaves the file icon and preview action usable. */
        if (!cancelled) reportSwallow(error, 'attachments.FileCard.thumbnail');
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [thumbnailFileId, ext]);
  const formattedSize = formatFileSize(size);
  const fallbackSub = [ext, formattedSize].filter(Boolean).join(' · ');
  const description = error || subCaption || fallbackSub;

  const hasDraftRetry = Boolean(onRemove && status === 'error' && onRetry);
  const iconNode = hasDraftRetry
    ? RETRY_ICON
    : renderIconNode(ext, status, onRetry, uploadProgress, name);
  const isClickable = Boolean(href || onOpen || (status === 'error' && onRetry));

  const handleClick = (e: React.MouseEvent) => {
    if (status === 'error' && onRetry) {
      e.preventDefault();
      onRetry();
      return;
    }
    if (onOpen) onOpen();
  };

  const cardClasses = resolveCardClasses(Boolean(onRemove), status, isClickable, className);
  const body = (
    <FileCardBody
      iconNode={iconNode}
      name={name}
      description={description}
      onRemove={onRemove}
      thumbnail={thumbnail}
      draft={Boolean(onRemove)}
      loading={Boolean(onRemove && status === 'uploading')}
    />
  );
  /* The reference card is titled by its file name; only a failure swaps the
     title for the reason so the retry affordance explains itself. */
  const cardTitle = status === 'error' && description ? description : name;

  // A removable tile has two separate actions. An interactive wrapper would
  // swallow the remove control into its accessible name and nest two buttons.
  if (onRemove && isClickable) {
    const actionLabel = hasDraftRetry
      ? `${i18n('chat.attach.retry.aria', 'Retry upload')}: ${name}`
      : name;
    return (
      <div className={cardClasses} title={cardTitle}>
        {href ? (
          <a
            aria-label={actionLabel}
            className="file-card-action"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleClick}
          />
        ) : (
          <Button
            variant="plain"
            aria-label={actionLabel}
            className="file-card-action"
            onClick={handleClick}
          />
        )}
        {body}
      </div>
    );
  }

  if (href) {
    return (
      <a
        className={cardClasses}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={cardTitle}
        onClick={handleClick}
      >
        {body}
      </a>
    );
  }

  return (
    <div
      className={cardClasses}
      title={cardTitle}
      aria-busy={status === 'uploading' ? true : undefined}
      aria-label={status === 'uploading' ? `${name} — ${description}` : undefined}
      onClick={isClickable ? handleClick : undefined}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onKeyDown={
        isClickable
          ? (e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleClick(e as unknown as React.MouseEvent);
              }
            }
          : undefined
      }
    >
      {body}
    </div>
  );
}
