import directory from '../workspace/directory.module.css';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { DownloadIcon, ExternalLinkIcon } from '../../ui/icons';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import {
  Code,
  Group,
  Image,
  Skeleton,
  Modal,
  ScrollArea,
  Stack,
  Text,
  VisuallyHidden,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';

const MermaidDiagram = lazy(() => import('../chat/Mermaid'));
import { fetchFileContent } from './api';
import { fetchExecutionText, getExecutionPreviewKind, isExecutionMarkup } from './preview/executionFile';
import { PdfPreview } from './preview/PdfPreview';
import type { LibraryEntry, Translate } from './types';
import {
  entryTypeLabel,
  formatBytes,
  formatLibraryDate,
  getPreviewKind,
  inlineFileUrl,
  rawFileUrl,
} from './utils';

interface FilePreviewModalProps {
  opened: boolean;
  entry: LibraryEntry | null;
  t: Translate;
  onClose: () => void;
  embedded?: boolean;
  /** Execution-produced files read bounded raw bytes (session-authorized)
      instead of the owner-only extracted-content endpoint. */
  generated?: boolean;
}

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Could not preview this file.', zh: '无法预览此文件。' });
}

const RENDERABLE_ARTIFACT_LANGUAGES = new Set(['html', 'htm', 'svg', 'mermaid']);

function artifactDownload(entry: LibraryEntry) {
  const language = (entry.language || '').toLowerCase();
  const extension = language === 'html' || language === 'htm' ? 'html'
    : language === 'svg' ? 'svg' : language === 'mermaid' ? 'mmd' : 'txt';
  const name = entry.name.includes('.') ? entry.name : `${entry.name}.${extension}`;
  const mime = extension === 'svg' ? 'image/svg+xml' : extension === 'html' ? 'text/html' : 'text/plain';
  return { url: URL.createObjectURL(new Blob([entry.sourceText || ''], { type: mime })), name };
}

type OfficeKind = 'docx' | 'pptx' | 'xlsx';

/** OOXML preview: fetch the file bytes once, then hand them to the matching
    lazy engine (mammoth/fflate stay out of the library list chunk). The
    engine owns its DOM subtree and destroys it on unmount/entry change. */
function OfficePreview({ entry, kind, t }: { entry: LibraryEntry; kind: OfficeKind; t: Translate }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const sheetsLabel = t({ en: 'Sheets', zh: '工作表' });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let engine: { destroy(): void } | null = null;
    setError(null);
    setReady(false);
    void (async () => {
      const response = await fetch(rawFileUrl(entry.id), { credentials: 'include' });
      if (!response.ok) throw new Error(t({ en: 'Could not load this file.', zh: '无法加载此文件。' }));
      const data = await response.arrayBuffer();
      if (cancelled) return;
      const callbacks = {
        onReady: () => { if (!cancelled) setReady(true); },
        onError: (_code: 'load', message?: string) => {
          if (!cancelled) setError(message || t({ en: 'Could not preview this file.', zh: '无法预览此文件。' }));
        },
      };
      if (kind === 'docx') {
        const { loadDocxEngine } = await import('./preview/docxEngine');
        engine = await loadDocxEngine(data, host, callbacks);
      } else if (kind === 'pptx') {
        const { loadPptxEngine } = await import('./preview/pptxEngine');
        engine = await loadPptxEngine(data, host, callbacks);
      } else {
        const { loadXlsxEngine } = await import('./preview/xlsxEngine');
        engine = await loadXlsxEngine(data, host, callbacks, { sheetsLabel });
      }
      if (cancelled) engine?.destroy();
    })().catch((cause: unknown) => {
      if (!cancelled) setError(readableError(cause, t));
    });
    return () => {
      cancelled = true;
      engine?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- entry/kind identity is the reload key; labels are read at load time
  }, [entry.id, kind]);

  if (error) {
    return (
      <Alert color="danger" variant="soft" description={error} />
    );
  }
  return (
    <Stack gap="xs">
      {!ready && (
        <Stack role="status" gap="sm" py="xl">
          <VisuallyHidden>{t({ en: 'Loading preview', zh: '正在加载预览' })}</VisuallyHidden>
          <Skeleton height={12} width="68%" />
          <Skeleton height={10} width="95%" />
          <Skeleton height={10} width="87%" />
        </Stack>
      )}
      <div ref={hostRef} style={{ maxHeight: '65vh', overflow: 'auto' }} hidden={!ready} />
    </Stack>
  );
}

export function FilePreviewModal({ opened, entry, t, onClose, generated = false, embedded = false }: FilePreviewModalProps) {
  const kind = entry ? (generated ? getExecutionPreviewKind(entry) : getPreviewKind(entry)) : 'unsupported';
  const markup = Boolean(generated && entry && isExecutionMarkup(entry));
  const isPdf = kind === 'pdf' && entry?.source === 'file';
  const [artifactView, setArtifactView] = useState<'preview' | 'source'>('preview');
  useEffect(() => { setArtifactView('preview'); }, [entry?.id]);
  const artifactLanguage = (entry?.language || '').toLowerCase();
  const artifactRenderable = entry?.source === 'artifact'
    && RENDERABLE_ARTIFACT_LANGUAGES.has(artifactLanguage)
    && Boolean(entry.sourceText);
  const contentQuery = useQuery({
    queryKey: ['library', generated ? 'execution-text' : 'file-content', entry?.id],
    queryFn: ({ signal }) => {
      if (!entry) return Promise.reject(new Error('No file selected'));
      return generated ? fetchExecutionText(entry.id, signal) : fetchFileContent(entry.id);
    },
    enabled: opened && entry?.source === 'file' && (kind === 'text' || markup),
    /* Generated bytes are session-scoped; don't keep derived previews in the
       query cache after the modal closes. */
    gcTime: generated ? 0 : undefined,
  });

  let body = null;
  if (entry) {
    if (entry.source === 'artifact') {
      const sourceBody = (
        <Stack gap="xs">
          <ScrollArea.Autosize style={{ maxHeight: '65vh' }}>
            <Code block style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {entry.sourceText ||
                t({ en: 'This artifact has no source text.', zh: '此产物没有源文本。' })}
            </Code>
          </ScrollArea.Autosize>
          {entry.language ? (
            <Text size="xs" c="dimmed">
              {t({ en: 'Language', zh: '语言' })}: {entry.language}
            </Text>
          ) : null}
        </Stack>
      );
      if (!artifactRenderable || artifactView === 'source') {
        body = sourceBody;
      } else if (artifactLanguage === 'mermaid') {
        body = <Suspense fallback={<Skeleton height={160} />}>
          <MermaidDiagram code={entry.sourceText || ''} />
        </Suspense>;
      } else {
        /* HTML/SVG artifacts render in a sandboxed document, never in the
           app origin — the same isolation chat fences use. SVG gets a
           minimal document shell so it scales to the modal width. */
        const doc = artifactLanguage === 'svg'
          ? `<!doctype html><body style="margin:0;display:grid;place-items:center">${entry.sourceText}</body>`
          : entry.sourceText || '';
        body = <iframe title={entry.name} sandbox="allow-scripts" srcDoc={doc}
          style={{ width: '100%', height: '60vh', border: 0, borderRadius: 8, background: 'var(--mantine-color-body)' }} />;
      }
    } else if (kind === 'image') {
      body = (
        <Image
          src={inlineFileUrl(entry.id)}
          alt={entry.name}
          fit="contain"
          radius="sm"
          style={{ width: '100%', maxHeight: '65vh' }}
        />
      );
    } else if (kind === 'video') {
      body = (
        <video
          controls
          preload="metadata"
          src={inlineFileUrl(entry.id)}
          style={{ width: '100%', maxHeight: '65vh' }}
        >
          {t({ en: 'Your browser cannot play this video.', zh: '你的浏览器无法播放此视频。' })}
        </video>
      );
    } else if (kind === 'audio') {
      body = (
        <audio
          controls
          preload="metadata"
          src={inlineFileUrl(entry.id)}
          style={{ width: '100%' }}
        />
      );
    } else if (kind === 'pdf') {
      body = <PdfPreview url={inlineFileUrl(entry.id)} t={t} />;
    } else if (kind === 'docx' || kind === 'pptx' || kind === 'xlsx') {
      body = <OfficePreview entry={entry} kind={kind} t={t} />;
    } else if (kind === 'text' || markup) {
      if (contentQuery.isPending) {
        body = (
          <Stack role="status" gap="sm" py="xl">
            <VisuallyHidden>{t({ en: 'Loading preview', zh: '正在加载预览' })}</VisuallyHidden>
            <Skeleton height={12} width="68%" />
            <Skeleton height={10} width="95%" />
            <Skeleton height={10} width="87%" />
          </Stack>
        );
      } else if (contentQuery.isError) {
        body = (
          <Alert color="danger" variant="soft" description={readableError(contentQuery.error, t)}
            actions={<Button color="secondary" variant="outline" size="lg" onClick={() => { void contentQuery.refetch(); }}>
              {t({ en: 'Retry', zh: '重试' })}
            </Button>} />
        );
      } else if (contentQuery.data) {
        if (markup && contentQuery.data.text && !contentQuery.data.truncated) {
          /* Generated markup renders static: DOMPurify strips active content
             and the CSP meta blocks every subresource except data: images.
             The iframe sandbox stays fully restricted — no scripts at all. */
          const sanitized = DOMPurify.sanitize(contentQuery.data.text, {
            WHOLE_DOCUMENT: true,
            FORBID_TAGS: ['meta', 'base', 'link', 'iframe', 'frame', 'object', 'embed', 'form', 'script'],
            FORBID_ATTR: ['href', 'xlink:href', 'ping', 'srcset', 'action', 'formaction'],
          });
          const csp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";
          const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
          const doc = `<!doctype html>${/<head(?:\s[^>]*)?>/i.test(sanitized)
            ? sanitized.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${meta}`)
            : `${meta}${sanitized}`}`;
          body = <iframe title={entry.name} sandbox="" referrerPolicy="no-referrer" srcDoc={doc}
            style={{ width: '100%', height: '60vh', border: 0 }} />;
        } else {
          body = (
            <Stack gap="xs">
              <ScrollArea.Autosize style={{ maxHeight: '65vh' }}>
                <Code block style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {contentQuery.data.text ||
                    t({ en: 'This file contains no readable text.', zh: '此文件没有可读文本。' })}
                </Code>
              </ScrollArea.Autosize>
              {contentQuery.data.truncated ? (
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Only the first part of this file is shown. Download the original for everything.',
                    zh: '仅显示文件的前一部分。下载原文件以查看全部内容。',
                  })}
                </Text>
              ) : null}
            </Stack>
          );
        }
      }
    } else {
      body = (
        <Alert color="primary" variant="soft" description={t({
            en: 'This file type cannot be previewed here. Download the original to open it.',
            zh: '此文件类型无法在此预览。请下载原文件后打开。',
          })} />
      );
    }
  }

  const preview = entry ? (
        <Stack gap="md">
          <div className={directory.previewCaption}>
            <span>{entryTypeLabel(entry, t)}</span>
            {entry.source === 'file' && !generated ? <span>{formatBytes(entry.size)}</span>
              : entry.version ? <span>{t({ en: 'Version', zh: '版本' })} {entry.version}</span> : null}
            {!generated && <span>{formatLibraryDate(entry.updatedAt || entry.uploadedAt, t)}</span>}
          </div>
          <div className={directory.previewBody} key={entry.key}>{body}</div>

          <Group justify="space-between" gap="sm">
            <Group gap="sm">
              {entry.source === 'file' ? (
                <ButtonLink as="a" color="secondary" variant="soft" size="lg"
                  href={rawFileUrl(entry.id)}
                  download={entry.name}
                >
                  <DownloadIcon size={16} />
                  {isPdf ? t({ en: 'Download', zh: '下载' }) : t({ en: 'Download original', zh: '下载原文件' })}
                </ButtonLink>
              ) : (
                <Button
                  color="secondary" variant="soft" size="lg"
                  disabled={!entry.sourceText}
                  onClick={() => {
                    const { url, name } = artifactDownload(entry);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = name;
                    link.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                >
                  <DownloadIcon size={16} />
                  {t({ en: 'Download', zh: '下载' })}
                </Button>
              )}
              {isPdf && (
                <ButtonLink as="a" href={inlineFileUrl(entry.id)} target="_blank" rel="noopener noreferrer"
                  color="secondary" variant="ghost" size="lg">
                  <ExternalLinkIcon size={16} />
                  {t({ en: 'Open original', zh: '打开原文件' })}
                </ButtonLink>
              )}
              {artifactRenderable && (
                <SegmentedControl pill size="lg" value={artifactView} onChange={setArtifactView}
                  aria-label={t({ en: 'Artifact view', zh: '产物视图' })}>
                  <SegmentedControl.Option value="preview">{t({ en: 'Preview', zh: '预览' })}</SegmentedControl.Option>
                  <SegmentedControl.Option value="source">{t({ en: 'Source', zh: '源码' })}</SegmentedControl.Option>
                </SegmentedControl>
              )}
            </Group>
            {!embedded && !isPdf && <Button color="secondary" variant="outline" size="lg" onClick={onClose}>
              {t({ en: 'Close', zh: '关闭' })}
            </Button>}
          </Group>
        </Stack>
      ) : null;
  if (embedded) return preview;

  return (
    <Modal
      opened={opened && Boolean(entry)}
      onClose={onClose}
      title={entry?.name ?? t({ en: 'Preview', zh: '预览' })}
      closeButtonProps={{ 'aria-label': t({ en: 'Close preview', zh: '关闭预览' }) }}
      centered
      size="xl"
    >
      {preview}
    </Modal>
  );
}
