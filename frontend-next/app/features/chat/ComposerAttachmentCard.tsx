import type { Attachment } from '@assistant-ui/react';
import { VisuallyHidden } from '@mantine/core';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/language';
import { CheckIcon, XmarkIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import type { LibraryEntry } from '../library/types';
import { getPreviewKind, inlineFileUrl, rawFileUrl } from '../library/utils';
import { filePresentation } from './conversationFiles';
import { validFileId } from './executionResult';
import SentImageLightbox from './SentImageLightbox';
import styles from './chat.module.css';
import outcome from './outcome.module.css';
import files from './transcriptFiles.module.css';

const Preview = lazy(() =>
  import('../library/FilePreviewModal').then(({ FilePreviewModal }) => ({
    default: FilePreviewModal,
  })),
);

function useLocalImage(file?: File) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}

export function ComposerAttachmentCard({
  file,
  size,
  state,
  error,
  onRemove,
}: Readonly<{
  file: Attachment;
  size?: number;
  state: 'ready' | 'uploading' | 'failed' | 'uploaded';
  error?: string;
  onRemove?: () => void;
}>) {
  const t = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const [viewer, setViewer] = useState<'open' | 'closing'>();
  const [broken, setBroken] = useState<string>();
  const { id, name } = file;
  const entry: LibraryEntry = {
    source: 'file',
    key: 'file:' + id,
    id,
    name,
    kind: file.type,
    mimeType: file.file?.type || file.contentType,
    size: file.file?.size ?? size,
  };
  const kind = getPreviewKind(entry);
  const image = kind === 'image';
  const stored =
    validFileId(id) &&
    file.content?.some((part) => part.type === 'file' && part.data === rawFileUrl(id));
  const draftFile = stored ? undefined : file.file;
  const local = useLocalImage(image ? draftFile : undefined);
  const canView = Boolean(stored || draftFile);
  const data = file.content?.find((part) => part.type === 'image')?.image;
  const src =
    local || (stored ? inlineFileUrl(id) : data?.startsWith('data:image/') ? data : undefined);
  const photo = image && Boolean((src && src !== broken) || (file.file && !local));
  const failed = state === 'failed';
  const uploading = state === 'uploading';
  const status = failed
    ? error || t({ en: 'Upload failed', zh: '上传失败' })
    : uploading
      ? t({ en: 'Uploading…', zh: '上传中…' })
      : state === 'uploaded'
        ? t({ en: 'Uploaded', zh: '已上传' })
        : undefined;
  const preview =
    kind === 'unsupported'
      ? t({ en: 'File details: ' + name, zh: '文件详情：' + name })
      : t({ en: 'Preview ' + name, zh: '预览 ' + name });
  const remove = t({ en: 'Remove file ' + name, zh: '移除附件 ' + name });
  const { Icon, color, metadata } = filePresentation(entry, t);
  const details = (
    <>
      <span className={outcome.mark} data-slot="attachment-media" style={{ color }}>
        {uploading ? <Spinner size={18} color="currentColor" /> : <Icon size={20} />}
      </span>
      <span className={outcome.caption} data-slot="attachment-content">
        <span className={files.fileTitle} data-slot="attachment-title" dir="auto">
          {name}
        </span>
        <span
          className={styles.attachmentNote}
          data-slot="attachment-description"
          role={failed ? 'alert' : 'status'}
        >
          {status || metadata}
        </span>
      </span>
    </>
  );
  return (
    <div
      className={styles.attachmentCard}
      role="listitem"
      data-slot="attachment"
      data-state={state}
      data-removable={Boolean(onRemove) || undefined}
      data-attachment-image={(photo && !failed) || undefined}
      title={failed ? name + ': ' + status : name}
    >
      {photo && !failed ? (
        <button
          ref={trigger}
          type="button"
          className={styles.attachmentThumb}
          data-slot="attachment-media"
          aria-label={preview}
          disabled={!src || uploading}
          onClick={() => setViewer('open')}
        >
          {src && <img src={src} alt={name} decoding="async" onError={() => setBroken(src)} />}
          {status && (
            <span className={styles.attachmentOverlay} role="status">
              {uploading ? <Spinner size={19} color="white" /> : <CheckIcon size={18} />}
              <VisuallyHidden>{status}</VisuallyHidden>
            </span>
          )}
        </button>
      ) : canView ? (
        <button
          ref={trigger}
          type="button"
          className={styles.attachmentBody}
          data-slot="attachment-body"
          aria-label={preview}
          disabled={uploading}
          onClick={() => setViewer('open')}
        >
          {details}
        </button>
      ) : (
        <span className={styles.attachmentBody} data-slot="attachment-body">
          {details}
        </span>
      )}
      {onRemove && (
        <button
          className={styles.attachmentRemove}
          type="button"
          data-slot="attachment-action"
          aria-label={remove}
          title={remove}
          onClick={onRemove}
        >
          <XmarkIcon size={14} aria-hidden />
        </button>
      )}
      {viewer &&
        (photo && src ? (
          <SentImageLightbox
            images={[{ key: id, name, src, download: stored ? rawFileUrl(id) : src }]}
            initialIndex={0}
            opened={viewer === 'open'}
            onClose={() => setViewer('closing')}
            onExited={() => {
              setViewer(undefined);
              trigger.current?.focus({ preventScroll: true });
            }}
          />
        ) : (
          canView && (
            <Suspense fallback={null}>
              <Preview
                opened
                entry={entry}
                localFile={draftFile}
                t={t}
                onClose={() => {
                  setViewer(undefined);
                  window.requestAnimationFrame(() => trigger.current?.focus());
                }}
              />
            </Suspense>
          )
        ))}
    </div>
  );
}
