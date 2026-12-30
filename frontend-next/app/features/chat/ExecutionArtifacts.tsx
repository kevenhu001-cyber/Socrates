import { Link as HeroLink } from '@heroui/react/link';
import { Modal } from '../../ui/Modal';
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { RootContent } from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { useLanguage } from '../../lib/language';
import { ActionHint } from '../../ui/ActionHint';
import { SKELETON_LINE } from '../../ui/Skeleton';
import { DownloadIcon, ExternalLinkIcon } from '../../ui/icons';
import { getExecutionPreviewKind } from '../library/preview/executionFile';
import { getPreviewKind, inlineFileUrl, isImageEntry, rawFileUrl } from '../library/utils';
import {
  filePresentation,
  messageFiles,
  type ConversationFile,
  type PreviewConversationFile,
} from './conversationFiles';
import { messageId, textOf, type StoredAttachment, type StoredMessage } from './messages';
import { OutcomeHeading } from './Outcome';
import outcome from './outcome.module.css';
import SentImageLightbox, { type SentImage } from './SentImageLightbox';
import styles from './transcriptFiles.module.css';

const Preview = lazy(() =>
  import('../library/FilePreviewModal').then(({ FilePreviewModal }) => ({
    default: FilePreviewModal,
  })),
);

const StoredTurns = createContext<ReadonlyMap<string, StoredMessage>>(new Map());
const PreviewFile = createContext<PreviewConversationFile | null>(null);

type ImageSelection = {
  images: readonly SentImage[];
  index: number;
  origin: HTMLElement;
  closing?: boolean;
};
const UploadedImages = createContext<ReadonlyMap<string, SentImage>>(new Map());

export function useViewedImages(fileIds: readonly unknown[]) {
  const uploaded = useContext(UploadedImages);
  const select = useContext(PreviewImages);
  if (!select) return [];
  const images = [...new Set(fileIds)].flatMap((id) => {
    const image = typeof id === 'string' ? uploaded.get(id) : undefined;
    return image ? [image] : [];
  });
  return images.map((image, index) => ({
    image,
    open: (origin: HTMLElement) => select({ images, index, origin }),
  }));
}

const PreviewImages = createContext<((selection: ImageSelection) => void) | null>(null);

export function TranscriptFilesProvider({
  children,
  messages,
  onPreview,
}: {
  children: ReactNode;
  messages?: readonly StoredMessage[];
  onPreview?: PreviewConversationFile;
}) {
  const t = useLanguage();
  const index = useMemo(() => new Map(messages?.map((row) => [messageId(row), row])), [messages]);
  // Match reads only against uploaded images in this conversation. Never
  // construct a preview URL from an arbitrary model-provided file ID.
  const images = useMemo(() => {
    const uploaded = new Map<string, SentImage>();
    for (const row of messages ?? []) {
      if (row.role !== 'user' || !row.attachments?.length) continue;
      for (const image of sentImages(row, messageFiles(row))) {
        if (image.key.startsWith('file:')) uploaded.set(image.key.slice(5), image);
      }
    }
    return uploaded;
  }, [messages]);
  const [selected, select] = useState<{
    file: ConversationFile;
    origin?: HTMLElement;
  } | null>(null);
  const [gallery, setGallery] = useState<ImageSelection | null>(null);
  const selectInline: PreviewConversationFile = (file, origin) => select({ file, origin });
  const closeInline = () => {
    const origin = selected?.origin;
    select(null);
    if (!origin) return;
    window.requestAnimationFrame(() => {
      if (origin.isConnected) origin.focus();
    });
  };
  // Read-only shares don't mount a workspace. Keep their preview inline in the page.
  return (
    <StoredTurns.Provider value={index}>
      <PreviewFile.Provider value={onPreview ?? selectInline}>
        <PreviewImages.Provider value={setGallery}>
          <UploadedImages.Provider value={images}>{children}</UploadedImages.Provider>
        </PreviewImages.Provider>
      </PreviewFile.Provider>
      {gallery && (
        <SentImageLightbox
          key={gallery.images[gallery.index].key}
          images={gallery.images}
          initialIndex={gallery.index}
          opened={!gallery.closing}
          onClose={() => setGallery({ ...gallery, closing: true })}
          onExited={() => {
            gallery.origin.focus({ preventScroll: true });
            setGallery(null);
          }}
        />
      )}
      {selected && (
        <Suspense fallback={null}>
          <Preview
            opened
            entry={selected.file.entry}
            t={t}
            generated={selected.file.generated}
            onClose={closeInline}
          />
        </Suspense>
      )}
    </StoredTurns.Provider>
  );
}

const rawReference = /^\/api\/(?:v2\/)?files\/([A-Za-z0-9_-]+)\/raw(?:\?inline=1)?$/;
const markdown = unified().use(remarkParse);

/** A figure embedded by the model belongs at its original paragraph. Do not
 * drop an attachment for example syntax in a code fence or inline code. */
function embeddedFigures(message: StoredMessage, files: readonly ConversationFile[]) {
  const ids = new Set<string>();
  const text = textOf(message);
  if (
    !files.some((file) => isImageEntry(file.entry)) ||
    !text.includes('![') ||
    !text.includes('/api/')
  )
    return ids;
  const visit = (node: RootContent) => {
    if (node.type === 'image') {
      const id = rawReference.exec(node.url)?.[1];
      if (id) ids.add(id);
    } else if ('children' in node) node.children.forEach(visit);
  };
  markdown.parse(text).children.forEach(visit);
  return ids;
}

const emptyTurn: { files: readonly ConversationFile[]; images: readonly SentImage[] } = {
  files: [],
  images: [],
};
const TurnFiles = createContext(emptyTurn);

const localImageKey = (file: StoredAttachment) => 'local:' + file.id;
const localImageSrc = (file: StoredAttachment) =>
  file.dataUrl?.startsWith('data:image/') ? file.dataUrl : undefined;

function sentImages(message: StoredMessage, files: readonly ConversationFile[]): SentImage[] {
  if (message.role !== 'user') return [];
  const remote = new Map(files.map(({ entry }) => [entry.id, entry]));
  const images = new Map<string, SentImage>();
  // Retain the sent order even where the message mixes remote attachments
  // with older images saved directly in the turn.
  for (const file of message.attachments ?? []) {
    if (file.fileId) {
      const entry = remote.get(file.fileId);
      if (entry && isImageEntry(entry))
        images.set(entry.key, {
          key: entry.key,
          name: entry.name,
          src: inlineFileUrl(entry.id),
          download: rawFileUrl(entry.id),
        });
    } else {
      const src = localImageSrc(file);
      const key = localImageKey(file);
      if (src) images.set(key, { key, name: file.name, src, download: src });
    }
  }
  return [...images.values()];
}

export function TurnFilesProvider({ id, children }: { id: string; children: ReactNode }) {
  const message = useContext(StoredTurns).get(id);
  const turn = useMemo(() => {
    if (!message) return emptyTurn;
    const files = messageFiles(message);
    return { files, images: sentImages(message, files) };
  }, [message]);
  return <TurnFiles.Provider value={turn}>{children}</TurnFiles.Provider>;
}

function useGalleryAt(key: string | undefined) {
  const select = useContext(PreviewImages);
  const { images } = useContext(TurnFiles);
  const index = images.findIndex((image) => image.key === key);
  return index >= 0 && select ? (origin: HTMLElement) => select({ images, index, origin }) : null;
}

function useOpenFile(file: ConversationFile | undefined) {
  const preview = useContext(PreviewFile);
  const gallery = useGalleryAt(file?.entry.key);
  return gallery || (file && preview ? (origin: HTMLElement) => preview(file, origin) : null);
}

function FileTile({ file, alt }: { file: ConversationFile; alt?: string }) {
  const t = useLanguage();
  const onOpen = useOpenFile(file);
  const { entry } = file;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const { Icon, metadata, compactMetadata, color } = filePresentation(entry, t);
  const image = isImageEntry(entry) && status !== 'error';
  const previewable =
    (file.generated ? getExecutionPreviewKind(entry) : getPreviewKind(entry)) !== 'unsupported';
  const open = t({ en: 'Preview ' + entry.name, zh: '预览 ' + entry.name });
  const download = t({ en: 'Download ' + entry.name, zh: '下载 ' + entry.name });
  const downloadProps = {
    href: rawFileUrl(entry.id),
    download: entry.name,
    'aria-label': download,
  };
  const contents = image ? (
    <img
      src={inlineFileUrl(entry.id)}
      alt={alt || entry.name}
      loading="lazy"
      decoding="async"
      className={status === 'loading' ? SKELETON_LINE : undefined}
      onLoad={() => setStatus('ready')}
      onError={() => setStatus('error')}
    />
  ) : (
    <OutcomeHeading icon={Icon} color={color} title={entry.name}>
      {file.generated ? compactMetadata : metadata}
    </OutcomeHeading>
  );
  return (
    <span className={`${outcome.card} ${styles.tile}`} data-attachment-image={image || undefined}>
      {previewable && onOpen ? (
        <>
          <button
            type="button"
            className={`${outcome.summary} ${styles.open}`}
            aria-label={open}
            onClick={(event) => onOpen(event.currentTarget)}
          >
            {contents}
          </button>
          <ActionHint label={download}>
            <HeroLink className={styles.download} {...downloadProps}>
              <DownloadIcon size={18} />
            </HeroLink>
          </ActionHint>
        </>
      ) : (
        <a className={`${outcome.summary} ${styles.open}`} {...downloadProps}>
          {contents}
          <span className={styles.downloadGlyph} aria-hidden="true">
            <DownloadIcon size={18} />
          </span>
        </a>
      )}
    </span>
  );
}

export function TranscriptFileLink({ href, children }: { href: string; children: ReactNode }) {
  const { files } = useContext(TurnFiles);
  const id = rawReference.exec(href)?.[1];
  const file = files.find(({ entry }) => entry.id === id);
  const onOpen = useOpenFile(file);
  if (!file || !onOpen) return <>{children}</>;
  return (
    <a
      href={rawFileUrl(file.entry.id)}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen(event.currentTarget);
      }}
    >
      {children}
      <ExternalLinkIcon className={styles.linkIcon} size={13} />
    </a>
  );
}

export function TranscriptImage({
  src,
  alt,
  className,
}: {
  src?: string;
  alt?: string;
  className?: string;
}) {
  const { files } = useContext(TurnFiles);
  const id = src && rawReference.exec(src)?.[1];
  if (!id)
    return <img className={className} src={src} alt={alt ?? ''} loading="lazy" decoding="async" />;
  const file = files.find(({ entry }) => entry.id === id && isImageEntry(entry));
  if (file) return <FileTile file={file} alt={alt} />;
  /* Unregistered same-origin file references still render: the server
     authorizes the raw endpoint per user, so nothing cross-user can load,
     and a guessed id degrades to a broken image rather than a link into the
     authenticated viewer — which is exactly why the viewer stays gated on
     the registry above. Generated images reach this path whenever the turn
     is reloaded without live artifact frames. */
  return <img className={className} src={src} alt={alt ?? ''} loading="lazy" decoding="async" />;
}

export function isFileReference(href: string | undefined): href is string {
  return Boolean(href && rawReference.test(href));
}

// Older conversations stored the picture itself, without a server file ID.
function LocalAttachment({ attachment }: { attachment: StoredAttachment }) {
  const t = useLanguage();
  const [open, setOpen] = useState(false);
  const gallery = useGalleryAt(localImageKey(attachment));
  const { name } = attachment;
  const src = localImageSrc(attachment);
  if (!src) return <span className={styles.filename}>{name}</span>;
  const download = t({ en: 'Download ' + name, zh: '下载 ' + name });
  return (
    <span className={`${outcome.card} ${styles.tile}`} data-attachment-image>
      <button
        type="button"
        className={`${outcome.summary} ${styles.open}`}
        aria-label={t({ en: 'Preview ' + name, zh: '预览 ' + name })}
        onClick={(event) => (gallery ? gallery(event.currentTarget) : setOpen(true))}
      >
        <img src={src} alt={name} loading="lazy" decoding="async" />
      </button>
      <ActionHint label={download}>
        <HeroLink className={styles.download} href={src} download={name} aria-label={download}>
          <DownloadIcon size={18} />
        </HeroLink>
      </ActionHint>
      {!gallery && (
        <Modal
          opened={open}
          onClose={() => setOpen(false)}
          size="xl"
          title={name}
          centered
          closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
        >
          <img className={styles.localImage} src={src} alt={name} />
        </Modal>
      )}
    </span>
  );
}

export function MessageFiles({ id, html }: { id: string; html?: boolean }) {
  const t = useLanguage();
  const message = useContext(StoredTurns).get(id);
  const { files } = useContext(TurnFiles);
  const embedded = useMemo(
    () => (message && !html ? embeddedFigures(message, files) : null),
    [files, html, message],
  );
  if (!message) return null;
  const listed = files.filter(({ entry }) => !isImageEntry(entry) || !embedded?.has(entry.id));
  const local = message.attachments?.filter((file) => !file.fileId) ?? [];
  if (!listed.length && !local.length) return null;
  const user = message.role === 'user';
  const grouped =
    !user &&
    !local.length &&
    listed.length > 1 &&
    listed.every(({ entry }) => !isImageEntry(entry));
  const label = user
    ? t({ en: 'Attachments', zh: '附件' })
    : t({ en: 'Execution files', zh: '执行产物' });
  return (
    <section
      className={styles.files}
      data-user={user || undefined}
      data-grouped={grouped || undefined}
      aria-label={label}
    >
      {listed.map((file) => (
        <FileTile key={file.entry.key} file={file} />
      ))}
      {local.map((item) => (
        <LocalAttachment key={item.id} attachment={item} />
      ))}
    </section>
  );
}
