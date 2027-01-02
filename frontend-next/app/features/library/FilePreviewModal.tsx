import './preview/officePreview.css';
import { Button as HeroButton } from '@heroui/react/button';
import { useLanguage } from '../../lib/language';

import { SegmentedControl } from '../../ui/ChoiceControls';

import { useQuery } from '@tanstack/react-query';
import DOMPurify from 'dompurify';
import { lazy, Suspense, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Components } from 'react-markdown';
import { apiResponse } from '../../lib/api';
import { useFullscreenDialog } from '../../lib/useFullscreenDialog';
import { RichText } from '../../ui/RichText';
import { IconButton } from '../../ui/IconButton';
import { DownloadIcon, ExternalLinkIcon, PencilIcon, XmarkIcon } from '../../ui/icons';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import { fetchFileContent } from './api';
import {
  EXPERIMENT_ARTIFACT_TYPE,
  parseExperimentText,
} from '../chat/surface/simulation/experimentFile';
import { canOpenOriginal, downloadLibraryEntry } from './preview/download';
import {
  fetchExecutionText,
  getExecutionPreviewKind,
  isExecutionMarkup,
} from './preview/executionFile';
import { PdfPreview } from './preview/PdfPreview';
import type { PreviewEngine } from './preview/types';
import type { LibraryEntry, Translate } from './types';
import {
  fileExtension,
  getPreviewKind,
  inlineFileUrl,
  libraryEntryIcon,
  rawFileUrl,
} from './utils';
import { filePresentation } from '../chat/conversationFiles';
import { MessageActionsContext, TranscriptReadOnlyContext } from '../chat/sessionContext';
import chatStyles from '../chat/chat.module.css';
import type { AnnotationSource } from '../chat/PreviewAnnotation';
import styles from './preview/viewer.module.css';

const MermaidDiagram = lazy(() => import('../chat/Mermaid'));
const Simulation = lazy(() => import('../chat/surface/simulation/Simulation'));

interface FilePreviewModalProps {
  opened: boolean;
  entry: LibraryEntry | null;
  t: Translate;
  onClose: () => void;
  embedded?: boolean;
  /** Session-linked files use bounded raw bytes, not the owner-only text extractor. */
  generated?: boolean;
  /** A composer draft can be previewed without sending or uploading it. */
  localFile?: File;
  /** Control that should receive keyboard focus after the full-screen surface closes. */
  focusReturn?: { current: HTMLElement | null };
  /** Whether static markup is inside a focus-contained dialog rather than inline content. */
  contained?: boolean;
  onAnnotate?: (source: AnnotationSource, origin?: Element) => void;
  onQuote?: (page: number, text: string) => void;
}

type FileProps = {
  entry: LibraryEntry;
  t: Translate;
  generated?: boolean;
  localFile?: File;
  contained?: boolean;
  onAnnotate?: (source: AnnotationSource, origin?: Element) => void;
  onQuote?: (page: number, text: string) => void;
};

function Loading({ t, media = false }: { t: Translate; media?: boolean }) {
  return (
    <div className={styles.loading} role="status">
      <span className="sr-only">{t({ en: 'Loading preview', zh: '正在加载预览' })}</span>
      {media ? (
        <Skeleton className={styles.placeholder} />
      ) : (
        <SkeletonGroup>
          {[48, 94, 86, 76].map((width) => (
            <Skeleton key={width} style={{ width: width + '%' }} />
          ))}
        </SkeletonGroup>
      )}
    </div>
  );
}

function Unavailable({ entry, t, retry }: FileProps & { retry?: () => void }) {
  const Icon = libraryEntryIcon(entry);
  return (
    <div className={styles.notice} role="status">
      <Icon size={32} />
      {retry
        ? t({
            en: 'Preview failed. Try again or download the original.',
            zh: '预览失败，请重试或下载原文件。',
          })
        : t({
            en: 'Download the original to view this file.',
            zh: '此格式暂不支持预览，请下载原文件查看。',
          })}
      {retry && (
        <HeroButton variant="secondary" onPress={retry}>
          {t({ en: 'Retry', zh: '重试' })}
        </HeroButton>
      )}
    </div>
  );
}

function MediaPreview({
  entry,
  t,
  kind,
  src,
  onAnnotate,
}: FileProps & { kind: 'image' | 'video' | 'audio'; src: string }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [zoom, setZoom] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const loaded = () => setStatus('ready');
  const failed = () => setStatus('error');
  if (status === 'error')
    return <Unavailable entry={entry} t={t} retry={() => setStatus('loading')} />;
  const action = zoom
    ? t({ en: 'Fit image', zh: '适应窗口' })
    : t({ en: 'Zoom in', zh: '放大图片' });
  return (
    <div
      className={kind === 'image' && onAnnotate ? styles.annotatableImage : styles.mediaContents}
    >
      {kind === 'image' && onAnnotate && status === 'ready' && (
        <HeroButton
          className={styles.annotateImage}
          variant="secondary"
          size="sm"
          onPress={(event) => onAnnotate({ label: entry.name, image: src }, event.target)}
        >
          <PencilIcon size={16} aria-hidden />
          {t({ en: 'Annotate image', zh: '标注图片' })}
        </HeroButton>
      )}
      <div
        ref={viewport}
        className={styles.media}
        data-kind={kind}
        data-loading={status === 'loading' || undefined}
      >
        {kind === 'image' && status === 'loading' && <Loading t={t} media />}
        {kind === 'image' ? (
          <button
            className={styles.picture}
            type="button"
            title={action}
            aria-label={action}
            data-zoom={zoom || undefined}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const x = event.detail ? (event.clientX - rect.left) / rect.width : 0.5;
              const y = event.detail ? (event.clientY - rect.top) / rect.height : 0.5;
              setZoom(!zoom);
              requestAnimationFrame(() => {
                const el = viewport.current;
                if (el)
                  el.scrollTo(
                    zoom ? 0 : el.scrollWidth * x - el.clientWidth / 2,
                    zoom ? 0 : el.scrollHeight * y - el.clientHeight / 2,
                  );
              });
            }}
          >
            <img
              src={src}
              alt={entry.name}
              draggable={false}
              decoding="async"
              onError={failed}
              onLoad={({ currentTarget: image }) => {
                viewport.current?.style.setProperty(
                  '--ratio',
                  String(image.naturalWidth / image.naturalHeight),
                );
                loaded();
              }}
            />
          </button>
        ) : kind === 'video' ? (
          <video
            controls
            playsInline
            preload="metadata"
            aria-label={entry.name}
            src={src}
            onLoadedMetadata={loaded}
            onError={failed}
          />
        ) : (
          <audio
            controls
            preload="metadata"
            aria-label={entry.name}
            src={src}
            onLoadedMetadata={loaded}
            onError={failed}
          />
        )}
      </div>
    </div>
  );
}

async function officeBytes(id: string, signal: AbortSignal, localFile?: File) {
  if (localFile) return localFile.arrayBuffer();
  const response = await apiResponse(rawFileUrl(id), { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Could not load file');
  return response.arrayBuffer();
}

function OfficePreview({
  entry,
  t,
  generated,
  kind,
  localFile,
}: FileProps & { kind: 'docx' | 'pptx' | 'xlsx' }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, retry] = useState(0);
  const sheetId = useId();
  const sheetsLabel = t({ en: 'Sheets', zh: '工作表' });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = new AbortController();
    const { signal } = controller;
    let engine: PreviewEngine | undefined;
    const callbacks = {
      onReady: () => {
        if (!signal.aborted) setStatus('ready');
      },
      onError: () => {
        if (!signal.aborted) setStatus('error');
      },
    };
    void (async () => {
      const data = await officeBytes(entry.id, signal, localFile);
      if (signal.aborted) return;
      if (kind === 'docx') {
        const { loadDocxEngine } = await import('./preview/docxEngine');
        if (!signal.aborted) engine = await loadDocxEngine(data, host, callbacks);
      } else if (kind === 'pptx') {
        const { loadPptxEngine } = await import('./preview/pptxEngine');
        if (!signal.aborted) engine = await loadPptxEngine(data, host, callbacks);
      } else {
        const { loadXlsxEngine } = await import('./preview/xlsxEngine');
        if (!signal.aborted)
          engine = await loadXlsxEngine(data, host, callbacks, { sheetsLabel, sheetId });
      }
      if (signal.aborted) engine?.destroy();
    })().catch(callbacks.onError);
    return () => {
      controller.abort();
      engine?.destroy();
    };
  }, [entry.id, kind, localFile, sheetId, sheetsLabel, attempt]);

  if (status === 'error')
    return generated || localFile ? (
      <Unavailable
        entry={entry}
        t={t}
        retry={() => {
          setStatus('loading');
          retry(attempt + 1);
        }}
      />
    ) : (
      <TextPreview entry={entry} t={t} extracted />
    );
  return (
    <>
      {status === 'loading' && <Loading t={t} />}
      <div
        className={styles.office}
        role="region"
        aria-label={entry.name}
        ref={hostRef}
        hidden={status !== 'ready'}
        tabIndex={0}
      />
    </>
  );
}

function focusDialogStart(from: HTMLElement) {
  const dialog = from.closest('[role="dialog"]');
  const target = dialog?.querySelector<HTMLElement>(
    'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, audio[controls], video[controls], [contenteditable], [tabindex]:not([tabindex^="-"])',
  );
  target?.focus();
}

// Never execute markup in the app or grant it network access. Only the preview
// is sanitized; source and download always contain the original.
function StaticMarkup({
  name,
  text,
  t,
  contained,
}: {
  name: string;
  text: string;
  t: Translate;
  contained: boolean;
}) {
  const sanitized = DOMPurify.sanitize(text, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ['meta', 'base', 'link', 'iframe', 'frame', 'object', 'embed', 'form', 'script'],
    FORBID_ATTR: ['href', 'xlink:href', 'ping', 'srcset', 'action', 'formaction'],
  });
  const csp =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";
  const head = `<meta http-equiv="Content-Security-Policy" content="${csp}"><style>body>svg:only-child{display:block;max-width:100%;height:auto;margin:auto}</style>`;
  const doc =
    '<!doctype html>' +
    (/<head(?:\s[^>]*)?>/i.test(sanitized)
      ? sanitized.replace(/<head(?:\s[^>]*)?>/i, (tag) => tag + head)
      : head + sanitized);
  return (
    <>
      <iframe
        className={styles.frame}
        title={name}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={doc}
      />
      {contained && (
        <button
          type="button"
          className={styles.focusBridge}
          data-focus-bridge
          onClick={(event) => focusDialogStart(event.currentTarget)}
        >
          {t({ en: 'Return to preview controls', zh: '返回预览控制栏' })}
        </button>
      )}
    </>
  );
}

const LOCAL_TEXT_LIMIT = 256 * 1024;

async function readLocalText(file: File) {
  return {
    text: await file.slice(0, LOCAL_TEXT_LIMIT).text(),
    truncated: file.size > LOCAL_TEXT_LIMIT,
  };
}

function MarkdownPreview({ text, t }: { text: string; t: Translate }) {
  const components = useMemo<Components>(
    () => ({
      table: ({ children }) => (
        <div
          className={chatStyles.tableScroll}
          role="region"
          tabIndex={0}
          aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })}
          data-slot="markdown-table"
        >
          <table>{children}</table>
        </div>
      ),
    }),
    [t],
  );
  return (
    <div className={styles.markdownPreview} dir="auto">
      <RichText
        text={text}
        className={chatStyles.markdown}
        skeletonClassName={chatStyles.proseSkeleton}
        components={components}
      />
    </div>
  );
}

function ExperimentPreview({ entry, t }: FileProps) {
  const experiment = useMemo(
    () => (entry.sourceText ? parseExperimentText(entry.sourceText) : null),
    [entry.sourceText],
  );
  if (!experiment) return <TextPreview entry={entry} t={t} />;
  return (
    <div className={styles.experimentPreview}>
      <Suspense fallback={<Loading t={t} />}>
        <Simulation source={experiment.source} initialExperiment={experiment} />
      </Suspense>
    </div>
  );
}

function TextPreview({
  entry,
  t,
  generated,
  extracted,
  localFile,
  contained,
}: FileProps & { extracted?: boolean }) {
  const [view, setView] = useState<'preview' | 'source'>('preview');
  const artifact = entry.source === 'artifact';
  const content = useQuery({
    queryKey: [
      'library',
      localFile ? 'local-draft-text' : generated ? 'execution-text' : 'file-content',
      entry.id,
    ],
    queryFn: ({ signal }) =>
      localFile
        ? readLocalText(localFile)
        : generated
          ? fetchExecutionText(entry.id, signal)
          : fetchFileContent(entry.id),
    enabled: !artifact,
    gcTime: generated || localFile ? 0 : undefined,
    retry: false,
  });
  if (!artifact && content.isPending) return <Loading t={t} />;
  if (!artifact && content.isError)
    return <Unavailable entry={entry} t={t} retry={() => void content.refetch()} />;

  const text = artifact ? entry.sourceText : content.data?.text;
  if (!text)
    return (
      <p className={styles.notice}>{t({ en: 'No readable text.', zh: '此文件没有可读文本。' })}</p>
    );
  const language = (entry.language || entry.kind).toLowerCase();
  const truncated = !artifact && content.data?.truncated;
  const diagram = artifact && language === 'mermaid';
  const markup =
    !localFile &&
    !truncated &&
    (artifact ? /^(?:html?|svg)$/.test(language) : isExecutionMarkup(entry));
  const markdown =
    !truncated &&
    (/^(?:md|markdown)$/.test(language) ||
      /^(?:md|markdown)$/.test(entry.kind) ||
      /^(?:md|markdown)$/.test(fileExtension(entry.name)));
  const hasPreview = diagram || markup || markdown;
  const plain =
    extracted ||
    (!hasPreview &&
      (entry.kind === 'text' ||
        /^(?:txt|md|markdown|rtf|odt|epub)$/.test(fileExtension(entry.name))));
  return (
    <div className={styles.document}>
      {hasPreview && (
        <div className={styles.switch}>
          <SegmentedControl
            size="md"
            value={view}
            onChange={setView}
            aria-label={t({ en: 'View', zh: '视图' })}
          >
            <SegmentedControl.Option value="preview">
              {t({ en: 'Preview', zh: '预览' })}
            </SegmentedControl.Option>
            <SegmentedControl.Option value="source">
              {t({ en: 'Source', zh: '源码' })}
            </SegmentedControl.Option>
          </SegmentedControl>
        </div>
      )}
      {extracted && <small>{t({ en: 'Text-only preview', zh: '仅预览正文' })}</small>}
      {hasPreview && view === 'preview' ? (
        markdown ? (
          <MarkdownPreview text={text} t={t} />
        ) : diagram ? (
          <Suspense fallback={<Loading t={t} />}>
            <MermaidDiagram code={text} />
          </Suspense>
        ) : (
          <StaticMarkup name={entry.name} text={text} t={t} contained={contained === true} />
        )
      ) : (
        <pre className={styles.text} data-plain={plain || undefined} dir="auto" tabIndex={0}>
          {text}
        </pre>
      )}
      {truncated && (
        <small>
          {t({
            en: 'Partial preview. Download for the full file.',
            zh: '仅预览部分内容，下载可查看完整文件。',
          })}
        </small>
      )}
    </div>
  );
}

function FileContents(props: FileProps & { localUrl?: string }) {
  const { entry, generated, t, localFile, localUrl, onAnnotate, onQuote } = props;
  if (entry.source === 'artifact' && entry.kind === EXPERIMENT_ARTIFACT_TYPE)
    return <ExperimentPreview {...props} />;
  const kind = generated ? getExecutionPreviewKind(entry) : getPreviewKind(entry);
  const src = localFile ? localUrl : inlineFileUrl(entry.id);
  switch (kind) {
    case 'image':
    case 'audio':
    case 'video':
      return src ? <MediaPreview {...props} kind={kind} src={src} /> : <Loading t={t} media />;
    case 'pdf':
      return src ? (
        <PdfPreview
          url={src}
          revision={entry.updatedAt ?? entry.uploadedAt}
          t={t}
          onQuote={onQuote}
          onAnnotate={
            onAnnotate
              ? (canvas, page, origin) =>
                  onAnnotate(
                    {
                      label: t({
                        en: `${entry.name} · page ${page}`,
                        zh: `${entry.name} · 第 ${page} 页`,
                      }),
                      canvas,
                    },
                    origin,
                  )
              : undefined
          }
        />
      ) : (
        <Loading t={t} />
      );
    case 'docx':
    case 'pptx':
    case 'xlsx':
      return <OfficePreview {...props} kind={kind} />;
    case 'text':
      return <TextPreview {...props} />;
    default:
      return <Unavailable {...props} />;
  }
}

function useDraftPreviewUrl(file?: File) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}

/** Desktop chat and the workbench supply their own title/actions. Other
 * callers use the same renderer inside stable full-screen reading chrome. */
export function FilePreviewModal({
  opened,
  entry,
  t,
  onClose,
  generated,
  embedded,
  localFile,
  focusReturn,
  contained,
  onAnnotate,
  onQuote,
}: FilePreviewModalProps) {
  const localUrl = useDraftPreviewUrl(opened ? localFile : undefined);
  const includeContained = contained ?? !embedded;
  const preview =
    opened && entry ? (
      <div key={entry.key} className={styles.viewer}>
        <FileContents
          entry={entry}
          generated={generated}
          t={t}
          localFile={localFile}
          localUrl={localUrl}
          contained={includeContained}
          onAnnotate={onAnnotate}
          onQuote={onQuote}
        />
      </div>
    ) : null;
  if (embedded) return preview;
  return (
    <FullscreenPreviewFrame
      opened={opened}
      entry={entry}
      t={t}
      onClose={onClose}
      localFile={localFile}
      localUrl={localUrl}
      focusReturn={focusReturn}
    >
      {preview}
    </FullscreenPreviewFrame>
  );
}

export function PdfCitation({
  title,
  page,
  reference,
}: {
  title: string;
  page: number;
  reference: string;
}) {
  const t = useLanguage();
  const quotePdf = useContext(MessageActionsContext)?.quotePdf;
  const readOnly = useContext(TranscriptReadOnlyContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState(false);
  const close = () => {
    setOpened(false);
  };

  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-expanded={opened}
        title={title}
        className={chatStyles.citationLink}
        onClick={() => setOpened((value) => !value)}
      >
        <span>{title}</span> · {t({ en: `page ${page}`, zh: `第 ${page} 页` })}
      </button>
      {opened && (
        <CitationPreviewFrame
          opened={opened}
          onClose={close}
          focusReturn={trigger}
          label={t({ en: `${title} preview`, zh: `${title} 预览` })}
        >
          <span className={styles.citationPreviewHead}>
            <span className={styles.name} title={title}>
              {title} · {t({ en: `page ${page}`, zh: `第 ${page} 页` })}
            </span>
            <IconButton
              className={styles.round}
              tooltip={t({ en: 'Close preview', zh: '关闭预览' })}
              label={t({ en: 'Close preview', zh: '关闭预览' })}
              onClick={close}
            >
              <XmarkIcon size={18} />
            </IconButton>
          </span>
          <span className={styles.citationPreviewBody} tabIndex={-1} data-autofocus>
            <PdfPreview
              url={`/api/v2/files/citation/pdf-bytes#page=${page}`}
              reference={reference}
              onReturnToAnswer={close}
              onQuote={!readOnly && quotePdf ? (actualPage, text) => {
                if (quotePdf(title, actualPage, text)) close();
              } : undefined}
              t={t}
            />
          </span>
        </CitationPreviewFrame>
      )}
    </>
  );
}

function CitationPreviewFrame({
  opened,
  onClose,
  focusReturn,
  label,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  focusReturn?: { current: HTMLElement | null };
  label: string;
  children: React.ReactNode;
}) {
  const trapFocus = useFullscreenDialog(opened, focusReturn, onClose);
  return createPortal(
    <section
      ref={trapFocus}
      tabIndex={-1}
      className={styles.citationPreview}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-fullscreen-file-preview
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </section>,
    document.body,
  );
}

/** Preview chrome for long-form reading: a solid full-screen surface with
 * dialog focus containment, but no floating card or translucent backdrop. */
function FullscreenPreviewFrame({
  opened,
  entry,
  t,
  onClose,
  children,
  localFile,
  localUrl,
  focusReturn,
  title = entry?.name,
}: FilePreviewModalProps & {
  children: React.ReactNode;
  localUrl?: string;
  title?: string;
}) {
  const open = t({ en: 'Open original', zh: '打开原文件' });
  const download = t({ en: 'Download', zh: '下载' });
  const close = t({ en: 'Close preview', zh: '关闭预览' });
  const presentation = entry ? filePresentation(entry, t) : null;
  const KindIcon = presentation?.Icon;
  const trapFocus = useFullscreenDialog(opened, focusReturn, onClose);
  if (!opened || !title) return null;
  return createPortal(
    <section
      ref={trapFocus}
      tabIndex={-1}
      className={styles.fullPreview}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-fullscreen-file-preview
      data-preview-kind={entry ? getPreviewKind(entry) : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={styles.header}>
        {presentation && KindIcon ? (
          <div className={styles.identity}>
            <span
              className={styles.kind}
              style={{ color: presentation.color }}
              aria-hidden="true"
            >
              <KindIcon size={18} />
            </span>
            <span className={styles.titles}>
              <h2 className={styles.name} title={title}>
                {title}
              </h2>
              <span className={styles.meta}>{presentation.metadata}</span>
            </span>
          </div>
        ) : (
          <h2 className={styles.name} title={title}>
            {title}
          </h2>
        )}
        {entry && (
          <div className={styles.actions}>
            {!localFile && canOpenOriginal(entry) && (
              <a
                href={inlineFileUrl(entry.id)}
                target="_blank"
                rel="noopener noreferrer"
                title={open}
                aria-label={open}
              >
                <ExternalLinkIcon size={18} />
              </a>
            )}
            {localFile ? (
              localUrl && (
                <a href={localUrl} download={localFile.name} title={download} aria-label={download}>
                  <DownloadIcon size={19} />
                </a>
              )
            ) : (
              <IconButton
                tooltip={download}
                label={download}
                isDisabled={entry.source === 'artifact' && entry.sourceText == null}
                onClick={() => downloadLibraryEntry(entry)}
              >
                <DownloadIcon size={19} />
              </IconButton>
            )}
          </div>
        )}
        <IconButton className={styles.round} tooltip={close} label={close} onClick={onClose}>
          <XmarkIcon size={18} />
        </IconButton>
      </header>
      <div className={styles.body} tabIndex={-1} data-autofocus>
        {children}
      </div>
    </section>,
    document.body,
  );
}
