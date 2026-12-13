import type { Attachment } from '@assistant-ui/react';
import { Loader, VisuallyHidden } from '@mantine/core';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/language';
import { CheckIcon, FilePresentationIcon, XmarkIcon } from '../../ui/icons';
import type { LibraryEntry } from '../library/types';
import { fileExtension, formatBytes, getPreviewKind, inlineFileUrl, libraryEntryIcon, rawFileUrl } from '../library/utils';
import { filePresentation } from './conversationFiles';
import { validFileId } from './executionResult';
import SentImageLightbox from './SentImageLightbox';
import styles from './chat.module.css';

const Preview = lazy(() => import('../library/FilePreviewModal')
  .then(({ FilePreviewModal }) => ({ default: FilePreviewModal })));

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

export function ComposerAttachmentCard({ file, size, state, error, onRemove }: Readonly<{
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
    source: 'file', key: 'file:' + id, id, name, kind: file.type,
    mimeType: file.file?.type || file.contentType, size: file.file?.size ?? size,
  };
  const kind = getPreviewKind(entry);
  const image = kind === 'image';
  const local = useLocalImage(image ? file.file : undefined);
  const stored = validFileId(id) && file.content?.some(part => part.type === 'file' && part.data === rawFileUrl(id));
  const data = file.content?.find(part => part.type === 'image')?.image;
  const src = local || (stored ? inlineFileUrl(id) : data?.startsWith('data:image/') ? data : undefined);
  const photo = image && Boolean((src && src !== broken) || (file.file && !local));
  const failed = state === 'failed';
  const uploading = state === 'uploading';
  const status = failed ? error || t({ en: 'Upload failed', zh: '上传失败' })
    : uploading ? t({ en: 'Uploading…', zh: '上传中…' })
    : state === 'uploaded' ? t({ en: 'Uploaded', zh: '已上传' }) : undefined;
  const preview = t({ en: 'Preview ' + name, zh: '预览 ' + name });
  const remove = t({ en: 'Remove file ' + name, zh: '移除附件 ' + name });
  const { color, label } = filePresentation(entry, t);
  const Icon = libraryEntryIcon(entry);
  const tint = kind === 'pdf' ? 'var(--mantine-color-red-6)' : Icon === FilePresentationIcon ? 'var(--mantine-color-orange-6)' : color;
  const format = fileExtension(name).toUpperCase() || label;
  const metadata = entry.size == null ? format : format + ' · ' + (entry.size ? formatBytes(entry.size) : '0 B');
  const details = <>
    <span className={styles.attachmentMark} style={{ color: tint }}>
      {uploading ? <Loader size={18} color="currentColor" /> : <Icon size={21} />}
    </span>
    <span className={styles.attachmentInfo}>
      <span className={styles.attachmentName} dir="auto">{name}</span>
      <span className={styles.attachmentNote} role={failed ? 'alert' : 'status'}>{status || metadata}</span>
    </span>
  </>;
  return <div className={styles.attachmentCard} data-state={state} data-attachment-image={photo && !failed || undefined}
    title={failed ? name + ': ' + status : name}>
    {photo && !failed ? <button ref={trigger} type="button" className={styles.attachmentThumb}
      aria-label={preview} disabled={!src} onClick={() => setViewer('open')}>
      {src && <img src={src} alt={name} decoding="async" onError={() => setBroken(src)} />}
      {status && <span className={styles.attachmentOverlay} role="status">
        {uploading ? <Loader size={19} color="white" /> : <CheckIcon size={18} />}
        <VisuallyHidden>{status}</VisuallyHidden>
      </span>}
    </button> : stored ? <button type="button" className={styles.attachmentBody}
      aria-label={preview} onClick={() => setViewer('open')}>{details}</button>
      : <span className={styles.attachmentBody}>{details}</span>}
    {onRemove && <button className={styles.attachmentRemove} type="button" aria-label={remove}
      title={remove} onClick={onRemove}><XmarkIcon size={14} /></button>}
    {viewer && (photo && src ? <SentImageLightbox images={[{ key: id, name, src, download: stored ? rawFileUrl(id) : src }]}
      initialIndex={0} opened={viewer === 'open'} onClose={() => setViewer('closing')}
      onExited={() => { setViewer(undefined); trigger.current?.focus({ preventScroll: true }); }} />
      : stored && <Suspense fallback={null}>
        <Preview opened entry={entry} t={t} onClose={() => setViewer(undefined)} />
      </Suspense>)}
  </div>;
}
