import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { useQueryClient } from '@tanstack/react-query';
import { accountQuery } from '../../auth/session';
import { ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon } from '../../../ui/icons';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import { useEffect, useId, useRef, useState } from 'react';
import type { Translate } from '../types';
import styles from './pdfPreview.module.css';

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

type PdfSelection = { page: number; text: string };
type PdfProps = { url: string; revision?: string; t: Translate;
  onAskSelection?: (selection: PdfSelection) => void;
} & (
  | { reference: string; onReturnToAnswer: () => void }
  | { reference?: undefined; onReturnToAnswer?: undefined }
);
type PdfFailure = 'password' | 'load' | 'source-unavailable' | 'source-temporary';

function loadFailure(cause: unknown, citation: boolean): PdfFailure {
  if (cause instanceof Error && cause.name === 'PasswordException') return 'password';
  // PDF.js keeps the original request status, including on a range failure.
  // Do not probe the private endpoint or expose its error or locator.
  if (
    !citation ||
    !(cause instanceof Error) ||
    cause.name !== 'ResponseException' ||
    !('status' in cause)
  ) return 'load';
  const { status } = cause;
  if (status === 401 || status === 403 || status === 404 || status === 410)
    return 'source-unavailable';
  if (status === 408 || status === 429 || status === 500 || status === 502 ||
      status === 503 || status === 504) return 'source-temporary';
  return 'load';
}
type ReadingPlace = { page: number; zoomIndex: number; x: number; y: number };

// Keep the visible paper's centre, not pixels from a canvas that changes size on zoom.
function centre(frame: HTMLDivElement, canvas: HTMLCanvasElement) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const box = frame.getBoundingClientRect();
  const x = box.left - left;
  const y = box.top - top;
  return {
    x: (Math.max(x, 0) + Math.min(x + frame.clientWidth, width)) / (2 * width),
    y: (Math.max(y, 0) + Math.min(y + frame.clientHeight, height)) / (2 * height),
  };
}

export function PdfPreview(props: PdfProps) {
  const [attempt, retry] = useState(0);
  return (
    <PdfReader key={`${props.url}:${props.revision}:${attempt}`} {...props} onRetry={() => retry(attempt + 1)} />
  );
}

function PdfReader({
  url, revision, reference, t, onRetry, onReturnToAnswer, onAskSelection,
}: PdfProps & { onRetry: () => void }) {
  const client = useQueryClient();
  const place = useRef<ReadingPlace | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<PdfFailure | null>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [pageInvalid, setPageInvalid] = useState(false);
  const pageRangeId = useId();
  const [zoomIndex, setZoomIndex] = useState(2);
  const [paintedPage, setPaintedPage] = useState(0);
  const [selectablePage, setSelectablePage] = useState(0);
  const [selection, setSelection] = useState<PdfSelection | null>(null);
  const [accessiblePage, setAccessiblePage] = useState({ page: 0, text: '' });
  const zoom = zoomSteps[zoomIndex];

  useEffect(() => {
    let disposed = false;
    let task: PDFDocumentLoadingTask | undefined;
    const owner = client.getQueryData(accountQuery.queryKey)?.id;
    let key: readonly unknown[] | undefined;
    void (async () => {
      const pdf = await import('pdfjs-dist');
      if (disposed) return;
      /* Fixed versioned URL (copied by the pdfRuntimeAssets vite plugin) —
         a .js name so even a stock nginx mime.types serves it as JavaScript;
         module workers fail strict MIME checking otherwise. The version keeps
         immutable caches correct across pdfjs upgrades. */
      pdf.GlobalWorkerOptions.workerSrc = `/assets/pdfjs/pdf.worker.${pdf.version}.js`;
      const [source, hash] = url.split('#');
      const target = new URLSearchParams(hash).get('page');
      task = pdf.getDocument({
        url: reference ? source : url,
        ...(reference && { httpHeaders: { 'X-Pdf-Reference': reference, 'X-Pdf-Page': target || '' } }),
        withCredentials: true,
        cMapUrl: '/assets/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
        wasmUrl: '/assets/pdfjs/wasm/',
        iccUrl: '/assets/pdfjs/iccs/',
      });
      const result = await task.promise;
      if (disposed) return;
      // Only authenticated uploads resume. Draft blob URLs are short-lived and
      // an explicit page link must always take precedence over an old bookmark.
      if (reference && Number(target) > result.numPages) { setError('load'); return; }
      if (owner && source.startsWith('/api/v2/files/')) {
        key = ['pdf-reading-place', owner, source, revision, result.fingerprints];
        const saved = client.getQueryData<ReadingPlace>(key);
        if (target === null && saved && saved.page <= result.numPages) {
          place.current = saved;
          setPage(saved.page);
          setZoomIndex(saved.zoomIndex);
        }
      }
      const requested = Number(target);
      if (Number.isInteger(requested) && requested > 0 && requested <= result.numPages)
        setPage(requested);
      setDoc(result);
    })().catch((cause: unknown) => {
      if (!disposed) setError(loadFailure(cause, Boolean(reference)));
    });
    return () => {
      disposed = true;
      // Same in-memory lifetime and sign-out clearing as other account data.
      if (key && place.current && client.getQueryData(accountQuery.queryKey)?.id === owner)
        client.setQueryData(key, place.current);
      void task?.destroy().catch(() => undefined);
    };
  }, [client, url, revision, reference]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Only allocate the visible page. Render offscreen so a resize or a zoom never
  // erases the previous frame while its replacement is still being painted.
  useEffect(() => {
    const host = sheet.current;
    const viewport = frame.current;
    if (!doc || !host || !viewport || width <= 24) return;
    let disposed = false;
    let render: RenderTask | undefined;
    let textLayer: TextLayer | undefined;
    void (async () => {
      const pdfPage = await doc.getPage(page);
      if (disposed) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      const scale = (Math.min(width - 24, 960) / natural.width) * zoom;
      const box = pdfPage.getViewport({ scale });
      // Match up to 3× screens at fit-to-page, without allocating an
      // unbounded bitmap as the user zooms or opens an oversized page.
      const density = Math.min(
        window.devicePixelRatio || 1,
        3,
        Math.sqrt(12_000_000 / (box.width * box.height)),
        8192 / Math.max(box.width, box.height),
      );
      const pixels = pdfPage.getViewport({ scale: scale * density });
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = Math.max(1, Math.ceil(pixels.width));
      canvas.height = Math.max(1, Math.ceil(pixels.height));
      canvas.style.width = box.width + 'px';
      canvas.style.height = box.height + 'px';
      render = pdfPage.render({ canvas, viewport: pixels });
      await render.promise;
      if (disposed) return;
      const paper = document.createElement('div');
      paper.className = styles.paper;
      paper.style.width = box.width + 'px';
      paper.style.height = box.height + 'px';
      paper.append(canvas);
      host.replaceChildren(paper);
      setSelectablePage(0);
      setSelection(null);
      const saved = place.current;
      if (saved?.page === page) {
        viewport.scrollTo(
          paper.offsetLeft + saved.x * canvas.clientWidth - viewport.clientWidth / 2,
          paper.offsetTop + saved.y * canvas.clientHeight - viewport.clientHeight / 2,
        );
      } else {
        viewport.scrollTo(0, 0);
      }
      place.current = { page, zoomIndex, ...centre(viewport, canvas) };
      setPaintedPage(page);

      // A selectable layer must use CSS pixels, not the bitmap's DPR.
      // Paint remains usable when PDF.js cannot extract text on this page.
      void import('pdfjs-dist').then(async ({ TextLayer }) => {
        if (disposed) return;
        const container = document.createElement('div');
        container.className = styles.selectionLayer;
        container.style.setProperty('--total-scale-factor', String(box.scale * box.userUnit));
        container.style.setProperty('--scale-round-x', '1px');
        container.style.setProperty('--scale-round-y', '1px');
        textLayer = new TextLayer({ container, viewport: box, textContentSource: pdfPage.streamTextContent() });
        await textLayer.render();
        if (disposed || textLayer.textDivs.length === 0) return;
        paper.append(container);
        setSelectablePage(page);
      }).catch(() => undefined);
    })().catch(() => {
      if (!disposed) setError('load');
    });
    return () => {
      disposed = true;
      render?.cancel();
      textLayer?.cancel();
    };
  }, [doc, page, width, zoom, zoomIndex]);

  // Canvas alone exposes no document text. Read the current page independently;
  // a scanned or untagged PDF can still paint even if it has no extractable text.
  useEffect(() => {
    if (!doc) return;
    let active = true;
    void doc
      .getPage(page)
      .then((p) => p.getTextContent())
      .then(({ items }) => {
        if (active)
          setAccessiblePage({ page, text: items.map((i) => ('str' in i ? i.str : '')).join(' ') });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [doc, page]);

  useEffect(() => {
    if (!onAskSelection || selectablePage !== page) return;
    const readSelection = () => {
      const selection = document.getSelection();
      const layer = sheet.current?.querySelector(`.${styles.selectionLayer}`);
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      if (!range || range.collapsed ||
          !layer?.contains(range.startContainer) || !layer.contains(range.endContainer)) {
        setSelection(null);
        return;
      }
      const text = range.toString().trim();
      setSelection(text && text.length <= 4_000 ? { page, text } : null);
    };
    document.addEventListener('selectionchange', readSelection);
    return () => document.removeEventListener('selectionchange', readSelection);
  }, [onAskSelection, page, selectablePage]);

  if (error && reference) {
    const unavailable = error === 'source-unavailable';
    const retryable = error === 'source-temporary';
    return (
      <Alert
        color={unavailable ? 'primary' : 'danger'}
        variant="soft"
        title={
          unavailable
            ? t({ en: 'PDF source unavailable', zh: 'PDF 来源不可用' })
            : retryable
              ? t({ en: 'PDF source temporarily unavailable', zh: 'PDF 来源暂时不可用' })
              : t({ en: 'Couldn’t display the cited page', zh: '无法显示引用的页面' })
        }
        description={
          unavailable
            ? t({ en: 'The cited PDF isn’t available here.', zh: '此处无法访问引用的 PDF。' })
            : error === 'password'
              ? t({ en: 'This PDF is password-protected.', zh: '此 PDF 受密码保护。' })
              : undefined
        }
        actions={
          <Button color="secondary" variant="outline" size="lg"
            onClick={retryable ? onRetry : onReturnToAnswer}>
            {retryable
              ? t({ en: 'Retry', zh: '重试' })
              : t({ en: 'Return to answer', zh: '返回回答' })}
          </Button>
        }
      />
    );
  }

  if (error)
    return (
      <Alert
        color={error === 'password' ? 'primary' : 'danger'}
        variant="soft"
        title={
          error === 'password'
            ? t({ en: 'Password-protected PDF', zh: 'PDF 已加密' })
            : t({ en: 'Couldn’t display this PDF', zh: '无法显示此 PDF' })
        }
        description={
          error === 'password'
            ? t({
                en: 'Open the original in your PDF reader to enter its password.',
                zh: '请在 PDF 阅读器中打开原文件并输入密码。',
              })
            : t({ en: 'Try again, or open the original file.', zh: '请重试，或打开原文件。' })
        }
        actions={
          error === 'load' && (
            <Button color="secondary" variant="soft" size="lg" onClick={onRetry}>
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
          )
        }
      />
    );

  const busy = paintedPage !== page;
  const pageLabel = t({ en: 'Go to page', zh: '跳转到页码' });
  const previous = t({ en: 'Previous page', zh: '上一页' });
  const next = t({ en: 'Next page', zh: '下一页' });
  const zoomOut = t({ en: 'Zoom out', zh: '缩小' });
  const zoomIn = t({ en: 'Zoom in', zh: '放大' });
  const pages = doc?.numPages ?? 0;

  return (
    <section className={styles.reader}>
      <div
        role="group"
        aria-label={t({ en: 'PDF controls', zh: 'PDF 阅读工具' })}
        className={styles.toolbar}
      >
        <div className={styles.group}>
          <Button
            color="secondary"
            variant="ghost"
            size="lg"
            uniform
            title={previous}
            aria-label={previous}
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeftIcon size={18} />
          </Button>
          {pages > 1 ? (
            <span className={styles.pageNumber}>
              <Input
                aria-label={pageLabel}
                aria-describedby={pageInvalid ? pageRangeId : undefined}
                aria-invalid={pageInvalid || undefined}
                invalid={pageInvalid}
                title={pageLabel}
                variant="soft"
                size="sm"
                gutterSize="2xs"
                inputMode="numeric"
                enterKeyHint="go"
                autoComplete="off"
                spellCheck={false}
                value={pageDraft ?? String(page)}
                onFocus={(event) => event.currentTarget.select()}
                onBlur={() => {
                  setPageDraft(null);
                  setPageInvalid(false);
                }}
                onChange={(event) => {
                  setPageDraft(event.currentTarget.value);
                  setPageInvalid(false);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  const destination = Number(pageDraft ?? page);
                  if (!Number.isInteger(destination) || destination < 1 || destination > pages) {
                    setPageInvalid(true);
                    event.currentTarget.select();
                    return;
                  }
                  setPage(destination);
                  frame.current?.focus({ preventScroll: true });
                }}
              />
              <span className={styles.pageTotal}>/ {pages}</span>
            </span>
          ) : (
            <span className={styles.counter}>{pages ? '1 / 1' : '– / –'}</span>
          )}
          {pages > 0 && (
            <span className={styles.srOnly} role="status">
              {t({ en: `Page ${page} of ${pages}`, zh: `第 ${page} 页，共 ${pages} 页` })}
            </span>
          )}
          <Button
            color="secondary"
            variant="ghost"
            size="lg"
            uniform
            title={next}
            aria-label={next}
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRightIcon size={18} />
          </Button>
        </div>
        <div className={styles.group}>
          <Button
            color="secondary"
            variant="ghost"
            size="lg"
            uniform
            title={zoomOut}
            aria-label={zoomOut}
            disabled={!pages || !zoomIndex}
            onClick={() => setZoomIndex(zoomIndex - 1)}
          >
            <MinusIcon size={18} />
          </Button>
          <span aria-live="polite" className={styles.counter}>
            {Math.round(100 * zoom)}%
          </span>
          <Button
            color="secondary"
            variant="ghost"
            size="lg"
            uniform
            title={zoomIn}
            aria-label={zoomIn}
            disabled={!pages || zoomIndex === zoomSteps.length - 1}
            onClick={() => setZoomIndex(zoomIndex + 1)}
          >
            <PlusIcon size={18} />
          </Button>
        </div>
      </div>
      {pageInvalid && (
        <div id={pageRangeId} role="alert" className={styles.pageTotal}>
          {t({ en: `Enter a page number from 1 to ${pages}.`, zh: `请输入 1 到 ${pages} 之间的页码。` })}
        </div>
      )}
      {busy && (
        <span className={styles.srOnly} role="status">
          {t({ en: 'Loading preview', zh: '正在加载预览' })}
        </span>
      )}
      <div
        ref={frame}
        onScroll={({ currentTarget }) => {
          const canvas = sheet.current?.querySelector('canvas');
          if (!busy && canvas && place.current)
            place.current = { ...place.current, ...centre(currentTarget, canvas) };
        }}
        className={styles.frame}
        role="region"
        aria-label={t({ en: 'PDF page', zh: 'PDF 页面' })}
        aria-busy={busy}
        tabIndex={0}
        onKeyDown={(e) => {
          if (
            e.altKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.currentTarget.scrollWidth > e.currentTarget.clientWidth + 1
          )
            return;
          if (e.key === 'ArrowRight' && page < pages) {
            e.preventDefault();
            setPage(page + 1);
          }
          if (e.key === 'ArrowLeft' && page > 1) {
            e.preventDefault();
            setPage(page - 1);
          }
        }}
      >
        {busy && (
          <div className={styles.skeleton} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
        <div
          ref={sheet}
          className={styles.sheet}
          style={{ visibility: busy ? 'hidden' : 'visible' }}
          aria-hidden={busy || undefined}
        />
        {!busy && selectablePage !== page && accessiblePage.page === page && (
          <div className={styles.srOnly}>{accessiblePage.text}</div>
        )}
      </div>
      {onAskSelection && selection?.page === page && selectablePage === page && (
        <div className={styles.selectionAction}>
          <Button
            color="secondary"
            variant="solid"
            size="md"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onAskSelection(selection)}
          >
            {t({ en: 'Ask about selection', zh: '追问所选文字' })}
          </Button>
        </div>
      )}
    </section>
  );
}
