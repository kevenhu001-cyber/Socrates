import { useEffect, useRef, useState, type RefObject } from 'react';
import { apiFetch } from '../../util/api/index.ts';
import { i18n } from '../../ui/legacyI18n.ts';
import { Button } from '../ui/Button';
import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  LockKeyHole,
  Minus,
  Plus,
} from '@openai/apps-sdk-ui/components/Icon';
import type {
  DocumentPreviewSource,
  PreviewEngine,
  PreviewEngineCallbacks,
  PreviewEngineState,
  PreviewKind,
} from './types.ts';

type PreviewPhase =
  'loading' | 'ready' | 'text' | 'fallback' | 'error' | 'unavailable' | 'password';

interface TextPayload {
  text: string;
  truncated: boolean;
}

interface PdfCounter {
  page: number;
  pages: number;
  zoomLabel: string;
}

function PdfToolbar({
  counter,
  engineRef,
  pending,
}: {
  counter: PdfCounter;
  engineRef: React.RefObject<PreviewEngine | null>;
  pending: boolean;
}) {
  const pageAria =
    i18n('docPreview.pageAriaPrefix', 'Page') + ` ${counter.page} / ${counter.pages}`;
  return (
    <div
      className="doc-preview-toolbar"
      role="toolbar"
      aria-label="PDF"
      data-pending={pending || undefined}
      aria-hidden={pending || undefined}
      inert={pending}
    >
      <div className="doc-preview-control-group">
        <Button
          variant="ghost"
          size="sm"
          className="doc-preview-toolbar-btn"
          aria-label={i18n('docPreview.prevPage', 'Previous page')}
          disabled={counter.page <= 1}
          onClick={() => engineRef.current?.goToPage?.(counter.page - 1)}
        >
          <ChevronLeft width={16} height={16} aria-hidden="true" />
        </Button>
        <span className="doc-preview-toolbar-page" aria-label={pageAria}>
          {counter.page} / {counter.pages}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="doc-preview-toolbar-btn"
          aria-label={i18n('docPreview.nextPage', 'Next page')}
          disabled={counter.page >= counter.pages}
          onClick={() => engineRef.current?.goToPage?.(counter.page + 1)}
        >
          <ChevronRight width={16} height={16} aria-hidden="true" />
        </Button>
      </div>
      <div className="doc-preview-control-group">
        <Button
          variant="ghost"
          size="sm"
          className="doc-preview-toolbar-btn"
          aria-label={i18n('docPreview.zoomOut', 'Zoom out')}
          onClick={() => engineRef.current?.zoomStep?.(-1)}
        >
          <Minus width={16} height={16} aria-hidden="true" />
        </Button>
        <span className="doc-preview-toolbar-zoom">{counter.zoomLabel}</span>
        <Button
          variant="ghost"
          size="sm"
          className="doc-preview-toolbar-btn"
          aria-label={i18n('docPreview.zoomIn', 'Zoom in')}
          onClick={() => engineRef.current?.zoomStep?.(1)}
        >
          <Plus width={16} height={16} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function PreviewSkeleton({ kind, loading }: { kind: PreviewKind; loading: boolean }) {
  return (
    <div
      className="doc-preview-skeleton"
      data-kind={kind}
      data-loading={loading}
      aria-hidden="true"
    >
      <div className="doc-preview-skeleton-paper">
        {Array.from({ length: 6 }, (_, index) => (
          <span key={index} className="doc-preview-skeleton-bar skeleton-shimmer" />
        ))}
      </div>
    </div>
  );
}

function PreviewStatus({
  phase,
  statusText,
  onRetry,
}: {
  phase: PreviewPhase;
  statusText: string;
  onRetry?: () => void;
}) {
  const message =
    phase === 'password'
      ? i18n(
          'docPreview.pdfPassword',
          'This PDF is password-protected, so it cannot be previewed here.',
        )
      : statusText || i18n('docPreview.loadFailed', 'Could not load this file for preview.');
  return (
    <div className="doc-preview-status" role={phase === 'error' ? 'alert' : 'status'}>
      <Alert
        color={phase === 'error' ? 'danger' : 'primary'}
        variant="soft"
        description={message}
        indicator={phase === 'password' ? <LockKeyHole aria-hidden="true" /> : undefined}
        actionsPlacement="bottom"
        actions={
          onRetry ? (
            <Button type="button" variant="outline" onClick={onRetry}>
              {i18n('common.retry', 'Retry')}
            </Button>
          ) : null
        }
      />
    </div>
  );
}

/** Server-extracted text for the formats no engine renders (.doc/.ppt/.rtf…). */
async function loadServerText(fileId: string, signal: AbortSignal): Promise<TextPayload> {
  const result = await apiFetch<{
    ok?: boolean;
    error?: string;
    text?: string;
    truncated?: boolean;
  }>('/api/files/' + encodeURIComponent(fileId) + '/content', { signal });
  if (!result || result.ok === false) throw new Error(result?.error || 'unavailable');
  return { text: result.text ?? '', truncated: Boolean(result.truncated) };
}

function isCloudStorageUnavailable(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'code' in value &&
    value.code === 'CLOUD_FEATURE_UNAVAILABLE',
  );
}

/**
 * The drawer body for a chat attachment: routes to the lazy engine for
 * pdf/docx/pptx/xlsx, to the server text reader for the parsed formats, or
 * to a failure notice that keeps the download action reachable.
 */
function useDocumentPreviewEngine(
  source: DocumentPreviewSource,
  kind: PreviewKind,
  inlineUrl: string,
  containerRef: RefObject<HTMLDivElement | null>,
  attempt: number,
) {
  const engineRef = useRef<PreviewEngine | null>(null);
  const [phase, setPhase] = useState<PreviewPhase>('loading');
  const [statusText, setStatusText] = useState('');
  const [text, setText] = useState<TextPayload | null>(null);
  const [counter, setCounter] = useState<PdfCounter>({ page: 1, pages: 0, zoomLabel: '100%' });

  useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    let handled = false;

    const fail = (message: string) => {
      if (cancelled || handled) return;
      handled = true;
      setStatusText(message);
      setPhase('error');
    };

    const unavailable = () => {
      if (cancelled) return;
      handled = true;
      setStatusText(
        i18n(
          'docPreview.cloudStorageUnavailable',
          'This deployment cannot access the original file. Open the Library on a server with file storage enabled to preview it.',
        ),
      );
      setPhase('unavailable');
    };

    const showFallback = async () => {
      if (cancelled || handled) return;
      handled = true;
      if (kind === 'pdf' || kind === 'docx') {
        try {
          const payload = await loadServerText(source.fileId, abort.signal);
          if (cancelled) return;
          if (payload.text.trim()) {
            engineRef.current?.destroy();
            engineRef.current = null;
            setText(payload);
            setPhase('fallback');
            return;
          }
        } catch (error) {
          if (cancelled) return;
          if (isCloudStorageUnavailable(error)) {
            unavailable();
            return;
          }
        }
      }
      if (cancelled) return;
      setStatusText(i18n('docPreview.loadFailed', 'Could not load this file for preview.'));
      setPhase('error');
    };

    const run = async () => {
      if (kind === 'unsupported') {
        fail(
          i18n(
            'docPreview.unsupported',
            'This file type cannot be previewed here. Download the original instead.',
          ),
        );
        return;
      }
      if (!source.fileId) {
        fail(i18n('docPreview.loadFailed', 'Could not load this file for preview.'));
        return;
      }
      if (kind === 'text') {
        try {
          const payload = await loadServerText(source.fileId, abort.signal);
          if (cancelled) return;
          setText(payload);
          setPhase('text');
        } catch (error) {
          if (isCloudStorageUnavailable(error)) unavailable();
          else fail(i18n('docPreview.loadFailed', 'Could not load this file for preview.'));
        }
        return;
      }

      const container = containerRef.current;
      if (!container) return;
      try {
        const response = await fetch(inlineUrl, { signal: abort.signal });
        if (cancelled) return;
        if (!response.ok) {
          if (
            response.status === 501 &&
            isCloudStorageUnavailable(await response.json().catch(() => null))
          ) {
            unavailable();
            return;
          }
          throw new Error('HTTP ' + response.status);
        }
        const data = await response.arrayBuffer();
        if (cancelled) return;
        const callbacks: PreviewEngineCallbacks = {
          onReady: () => {
            if (!cancelled && !handled) setPhase('ready');
          },
          onState: (patch: PreviewEngineState) => {
            if (cancelled) return;
            setCounter((previous) => ({
              page: patch.page ?? previous.page,
              pages: patch.pages ?? previous.pages,
              zoomLabel: patch.zoomLabel ?? previous.zoomLabel,
            }));
          },
          onError: (code) => {
            if (cancelled || handled) return;
            if (code === 'password') {
              handled = true;
              setPhase('password');
            } else {
              void showFallback();
            }
          },
        };
        const { loadEngine } = await import('./engines/loader');
        const engine = await loadEngine(kind, data, container, callbacks);
        if (cancelled || handled) {
          engine.destroy();
          return;
        }
        engineRef.current = engine;
      } catch {
        void showFallback();
      }
    };

    setPhase('loading');
    setStatusText('');
    setText(null);
    setCounter({ page: 1, pages: 0, zoomLabel: '100%' });
    void run();
    return () => {
      cancelled = true;
      abort.abort();
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, [source.fileId, kind, inlineUrl, containerRef, attempt]);

  return { engineRef, phase, statusText, text, counter };
}

export function DocumentPreviewView({
  source,
  kind,
  showDownload = true,
}: {
  source: DocumentPreviewSource;
  kind: PreviewKind;
  showDownload?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const inlineUrl = '/api/v2/files/' + encodeURIComponent(source.fileId) + '/raw?inline=1';
  const downloadUrl = '/api/v2/files/' + encodeURIComponent(source.fileId) + '/raw';
  const { engineRef, phase, statusText, text, counter } = useDocumentPreviewEngine(
    source,
    kind,
    inlineUrl,
    containerRef,
    attempt,
  );

  const loading = phase === 'loading';
  const failure = phase === 'error' || phase === 'unavailable' || phase === 'password';
  const showPdfControls = kind === 'pdf' && (loading || (phase === 'ready' && counter.pages > 0));
  const canDownload = Boolean(source.fileId && showDownload);
  const downloadLabel = i18n('library.download', 'Download original');
  return (
    <div className="doc-preview-body">
      {showPdfControls || canDownload ? (
        <div className="doc-preview-actions">
          {showPdfControls && <PdfToolbar counter={counter} engineRef={engineRef} pending={loading} />}
          {canDownload && (
            <ButtonLink
              color="secondary"
              variant="ghost"
              size="md"
              uniform={showPdfControls}
              className="doc-preview-open-original"
              href={downloadUrl}
              download={source.name}
              aria-label={downloadLabel}
              title={downloadLabel}
            >
              <Download width={16} height={16} aria-hidden="true" />
              {!showPdfControls && downloadLabel}
            </ButtonLink>
          )}
        </div>
      ) : null}
      {loading ? (
        <span className="sr-only" role="status">
          {i18n('docPreview.loading', 'Loading preview…')}
        </span>
      ) : null}
      <div className="doc-preview-stage" aria-busy={loading} data-preview-phase={phase}>
        {text && (phase === 'text' || phase === 'fallback') ? (
          <div className="doc-preview-content doc-preview-content--text">
            {phase === 'fallback' ? (
              <p className="doc-preview-note" role="status">
                {i18n(
                  'docPreview.textFallback',
                  'Page layout could not be rendered. Showing extracted text instead.',
                )}
              </p>
            ) : null}
            <pre className="doc-preview-text">{text.text}</pre>
            {text.truncated ? (
              <p className="doc-preview-note">
                {i18n('library.preview.truncated', 'Only the first part of this file is shown.')}
              </p>
            ) : null}
          </div>
        ) : kind === 'text' ? null : (
          <div ref={containerRef} className={'doc-preview-content doc-preview-content--' + kind} />
        )}
        {!failure && <PreviewSkeleton kind={kind} loading={loading} />}
        {failure ? (
          <PreviewStatus
            phase={phase}
            statusText={statusText}
            onRetry={
              phase === 'error' && kind !== 'unsupported'
                ? () => setAttempt((value) => value + 1)
                : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
}
