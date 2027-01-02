import { Button, Button as HeroButton } from '@heroui/react/button';

import { Alert } from '../../../ui/Alert';
import { Input } from '../../../ui/Fields';

import { useQueryClient } from '@tanstack/react-query';
import { accountQuery } from '../../auth/session';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CollapseIcon,
  ExpandArrowsIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
} from '../../../ui/icons';
import { IconButton } from '../../../ui/IconButton';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { Translate } from '../types';
import styles from './pdfPreview.module.css';

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

type PdfProps = {
  url: string;
  revision?: string;
  t: Translate;
  onAnnotate?: (canvas: HTMLCanvasElement, page: number, origin: Element) => void;
  onQuote?: (page: number, text: string) => void;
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
  )
    return 'load';
  const { status } = cause;
  if (status === 401 || status === 403 || status === 404 || status === 410)
    return 'source-unavailable';
  if (
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  )
    return 'source-temporary';
  return 'load';
}
type FitMode = 'width' | 'page';
type ReadingPlace = {
  page: number;
  zoomIndex: number;
  fitMode?: FitMode;
  x: number;
  y: number;
  atStartY?: boolean;
};

// Keep the visible paper's centre, not pixels from a canvas that changes size on zoom.
function centre(frame: HTMLDivElement, canvas: HTMLCanvasElement) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const box = frame.getBoundingClientRect();
  const x = box.left - left;
  const y = box.top - top;
  const startX = Math.max(x, 0);
  const endX = Math.min(x + frame.clientWidth, width);
  const startY = Math.max(y, 0);
  const endY = Math.min(y + frame.clientHeight, height);
  return {
    x: (startX + endX) / (2 * width),
    y: (startY + endY) / (2 * height),
    atStartY: startY <= 1,
  };
}

export function PdfPreview(props: PdfProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <PdfReader
      key={`${props.url}:${props.revision}:${attempt}`}
      {...props}
      onRetry={() => setAttempt(attempt + 1)}
    />
  );
}

function ReferencePdfErrorView({
  error,
  onRetry,
  onReturnToAnswer,
  t,
}: Readonly<{
  error: PdfFailure;
  onRetry: () => void;
  onReturnToAnswer?: () => void;
  t: Translate;
}>) {
  const unavailable = error === 'source-unavailable';
  const retryable = error === 'source-temporary';
  let title: string;
  if (unavailable) title = t({ en: 'PDF source unavailable', zh: 'PDF 来源不可用' });
  else if (retryable) {
    title = t({ en: 'PDF source temporarily unavailable', zh: 'PDF 来源暂时不可用' });
  } else title = t({ en: 'Couldn’t display the cited page', zh: '无法显示引用的页面' });
  let description: string | undefined;
  if (unavailable) {
    description = t({
      en: 'The cited PDF isn’t available here.',
      zh: '此处无法访问引用的 PDF。',
    });
  } else if (error === 'password') {
    description = t({ en: 'This PDF is password-protected.', zh: '此 PDF 受密码保护。' });
  }
  const action = retryable ? onRetry : onReturnToAnswer;
  return (
    <Alert
      color={unavailable ? 'primary' : 'danger'}
      title={title}
      description={description}
      actions={
        <HeroButton variant="secondary" size="lg" onPress={action}>
          {retryable
            ? t({ en: 'Retry', zh: '重试' })
            : t({ en: 'Return to answer', zh: '返回回答' })}
        </HeroButton>
      }
    />
  );
}

function PdfErrorView({
  error,
  reference,
  onRetry,
  onReturnToAnswer,
  t,
}: Readonly<{
  error: PdfFailure;
  reference?: string;
  onRetry: () => void;
  onReturnToAnswer?: () => void;
  t: Translate;
}>) {
  if (reference) {
    return (
      <ReferencePdfErrorView
        error={error}
        onRetry={onRetry}
        onReturnToAnswer={onReturnToAnswer}
        t={t}
      />
    );
  }
  const isPassword = error === 'password';
  let description: string;
  if (isPassword) {
    description = t({
      en: 'Open the original in your PDF reader to enter its password.',
      zh: '请在 PDF 阅读器中打开原文件并输入密码。',
    });
  } else {
    description = t({ en: 'Try again, or open the original file.', zh: '请重试，或打开原文件。' });
  }
  return (
    <Alert
      color={isPassword ? 'primary' : 'danger'}
      title={
        isPassword
          ? t({ en: 'Password-protected PDF', zh: 'PDF 已加密' })
          : t({ en: 'Couldn’t display this PDF', zh: '无法显示此 PDF' })
      }
      description={description}
      actions={
        error === 'load' && (
          <HeroButton variant="secondary" size="lg" onPress={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        )
      }
    />
  );
}

function PdfToolbar({
  t,
  pages,
  page,
  setPage,
  pageDraft,
  setPageDraft,
  pageInvalid,
  setPageInvalid,
  frame,
  zoom,
  zoomIndex,
  setZoomIndex,
  fitMode,
  setFitMode,
  pageRangeId,
  busy,
  sheet,
  paintedPage,
  onAnnotate,
}: Readonly<{
  t: Translate;
  pages: number;
  page: number;
  setPage: (page: number) => void;
  pageDraft: string | null;
  setPageDraft: (value: string | null) => void;
  pageInvalid: boolean;
  setPageInvalid: (invalid: boolean) => void;
  frame: RefObject<HTMLDivElement | null>;
  zoom: number;
  zoomIndex: number;
  setZoomIndex: (index: number) => void;
  fitMode: FitMode;
  setFitMode: (mode: FitMode) => void;
  pageRangeId: string;
  busy: boolean;
  sheet: RefObject<HTMLDivElement | null>;
  paintedPage: number;
  onAnnotate?: (canvas: HTMLCanvasElement, page: number, origin: Element) => void;
}>) {
  const pageLabel = t({ en: 'Go to page', zh: '跳转到页码' });
  const previous = t({ en: 'Previous page', zh: '上一页' });
  const next = t({ en: 'Next page', zh: '下一页' });
  const zoomOut = t({ en: 'Zoom out', zh: '缩小' });
  const zoomIn = t({ en: 'Zoom in', zh: '放大' });
  const annotate = t({ en: 'Annotate page', zh: '标注页面' });
  const fitLabel =
    fitMode === 'page'
      ? t({ en: 'Fit width', zh: '适应宽度' })
      : t({ en: 'Fit page', zh: '适应页面' });
  return (
    <>
      <fieldset
        aria-label={t({ en: 'PDF controls', zh: 'PDF 阅读工具' })}
        className={styles.toolbar}
      >
        <div className={styles.group}>
          <Button
            variant="ghost"
            size="lg"
            isIconOnly
            aria-label={previous}
            isDisabled={page <= 1}
            onClick={() => setPage(page - 1)}
            render={(attributes) => <button {...attributes} title={previous} />}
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
            <output className={styles.srOnly}>
              {t({ en: `Page ${page} of ${pages}`, zh: `第 ${page} 页，共 ${pages} 页` })}
            </output>
          )}
          <Button
            variant="ghost"
            size="lg"
            isIconOnly
            aria-label={next}
            isDisabled={page >= pages}
            onClick={() => setPage(page + 1)}
            render={(attributes) => <button {...attributes} title={next} />}
          >
            <ChevronRightIcon size={18} />
          </Button>
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.group}>
          <Button
            variant="ghost"
            size="lg"
            isIconOnly
            aria-label={zoomOut}
            isDisabled={!pages || !zoomIndex}
            onClick={() => setZoomIndex(zoomIndex - 1)}
            render={(attributes) => <button {...attributes} title={zoomOut} />}
          >
            <MinusIcon size={18} />
          </Button>
          <span aria-live="polite" className={styles.counter}>
            {Math.round(100 * zoom)}%
          </span>
          <Button
            variant="ghost"
            size="lg"
            isIconOnly
            aria-label={zoomIn}
            isDisabled={!pages || zoomIndex === zoomSteps.length - 1}
            onClick={() => setZoomIndex(zoomIndex + 1)}
            render={(attributes) => <button {...attributes} title={zoomIn} />}
          >
            <PlusIcon size={18} />
          </Button>
          <IconButton
            label={fitLabel}
            tooltip={fitLabel}
            isDisabled={!pages}
            onPress={() => setFitMode(fitMode === 'page' ? 'width' : 'page')}
          >
            {fitMode === 'page' ? (
              <CollapseIcon size={18} />
            ) : (
              <ExpandArrowsIcon size={18} />
            )}
          </IconButton>
          {onAnnotate && (
            <IconButton
              label={annotate}
              tooltip={annotate}
              isDisabled={busy || !pages}
              onPress={(event) => {
                const canvas = sheet.current?.querySelector('canvas');
                if (canvas && paintedPage === page) onAnnotate(canvas, page, event.target);
              }}
            >
              <PencilIcon size={18} />
            </IconButton>
          )}
        </div>
      </fieldset>
      {pageInvalid && (
        <div id={pageRangeId} role="alert" className={styles.pageTotal}>
          {t({
            en: `Enter a page number from 1 to ${pages}.`,
            zh: `请输入 1 到 ${pages} 之间的页码。`,
          })}
        </div>
      )}
    </>
  );
}

function PdfPageFrame({
  t,
  busy,
  frameRef,
  sheetRef,
  placeRef,
  page,
  pages,
  onPage,
  accessiblePage,
}: Readonly<{
  t: Translate;
  busy: boolean;
  frameRef: RefObject<HTMLDivElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
  placeRef: RefObject<ReadingPlace | null>;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  accessiblePage: { page: number; text: string };
}>) {
  return (
    <>
      {busy && (
        <output className={styles.srOnly}>
          {t({ en: 'Loading preview', zh: '正在加载预览' })}
        </output>
      )}
      <div
        ref={frameRef}
        onKeyDown={(event) => {
          // Page turning with the arrow keys when there is nothing to scroll
          // horizontally and the reader is not extending a text selection.
          if (
            event.defaultPrevented ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          )
            return;
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          const selection = document.getSelection();
          if (selection && !selection.isCollapsed) return;
          if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth + 1) return;
          if (event.key === 'ArrowLeft' && page > 1) {
            event.preventDefault();
            onPage(page - 1);
          } else if (event.key === 'ArrowRight' && page < pages) {
            event.preventDefault();
            onPage(page + 1);
          }
        }}
        onScroll={({ currentTarget }) => {
          const canvas = sheetRef.current?.querySelector('canvas');
          if (!busy && canvas && placeRef.current) {
            placeRef.current = {
              ...placeRef.current,
              ...centre(currentTarget, canvas),
            };
          }
        }}
        className={styles.frame}
        role="region"
        aria-label={t({ en: 'PDF page', zh: 'PDF 页面' })}
        tabIndex={0}
        aria-busy={busy}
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
          ref={sheetRef}
          className={styles.sheet}
          style={{ visibility: busy ? 'hidden' : 'visible' }}
        />
        {!busy && accessiblePage.page === page && accessiblePage.text && (
          <div className={styles.srOnly}>{accessiblePage.text}</div>
        )}
      </div>
    </>
  );
}

function PdfReader({
  url,
  revision,
  reference,
  t,
  onRetry,
  onReturnToAnswer,
  onAnnotate,
  onQuote,
}: PdfProps & { onRetry: () => void }) {
  const client = useQueryClient();
  const place = useRef<ReadingPlace | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<PdfFailure | null>(null);
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [pageInvalid, setPageInvalid] = useState(false);
  const pageRangeId = useId();
  const [zoomIndex, setZoomIndex] = useState(2);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [paintedPage, setPaintedPage] = useState(0);
  const [accessiblePage, setAccessiblePage] = useState({ page: 0, text: '' });
  const zoom = zoomSteps[zoomIndex];
  // Height only participates in layout while the whole page is fitted.
  const fittedHeight = fitMode === 'page' ? surface.height : 0;
  const activeTextLayer = useRef<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState<{ layer: HTMLElement; page: number; text: string } | null>(null);

  useEffect(() => {
    if (!onQuote) return;
    const update = () => {
      const layer = activeTextLayer.current;
      const range = document.getSelection();
      if (!layer || !range || range.isCollapsed ||
          !layer.contains(range.anchorNode) || !layer.contains(range.focusNode)) {
        setSelection(null);
        return;
      }
      const text = range.toString();
      setSelection(text.trim() ? { layer, page, text } : null);
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, [onQuote, page]);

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
        ...(reference && {
          httpHeaders: { 'X-Pdf-Reference': reference, 'X-Pdf-Page': target || '' },
        }),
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
      if (reference && Number(target) > result.numPages) {
        setError('load');
        return;
      }
      if (owner && source.startsWith('/api/v2/files/')) {
        key = ['pdf-reading-place', owner, source, revision, result.fingerprints];
        const saved = client.getQueryData<ReadingPlace>(key);
        if (target === null && saved && saved.page <= result.numPages) {
          place.current = saved;
          setPage(saved.page);
          setZoomIndex(saved.zoomIndex);
          if (saved.fitMode) setFitMode(saved.fitMode);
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
    const observer = new ResizeObserver(() =>
      setSurface({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Only allocate the visible page. Render offscreen so a resize or a zoom never
  // erases the previous frame while its replacement is still being painted.
  useEffect(() => {
    const host = sheet.current;
    const viewport = frame.current;
    if (!doc || !host || !viewport || surface.width <= 24) return;
    if (fitMode === 'page' && fittedHeight <= 24) return;
    activeTextLayer.current = null;
    setSelection(null);
    let disposed = false;
    let render: RenderTask | undefined;
    let textRender: TextLayer | undefined;
    void (async () => {
      const pdfPage = await doc.getPage(page);
      if (disposed) return;
      // Extract text in parallel with the bitmap, but never block the paint.
      const textContent = pdfPage.getTextContent().catch(() => null);
      const natural = pdfPage.getViewport({ scale: 1 });
      // Width-fit keeps a comfortable reading measure on wide screens. Page-fit
      // shows the whole sheet, matching the browser's PDF viewer.
      const fitScale =
        fitMode === 'page'
          ? Math.min(
              (surface.width - 24) / natural.width,
              (fittedHeight - 24) / natural.height,
            )
          : Math.min(surface.width - 24, 960) / natural.width;
      const scale = fitScale * zoom;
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
      canvas.width = Math.max(1, Math.ceil(pixels.width));
      canvas.height = Math.max(1, Math.ceil(pixels.height));
      canvas.style.width = box.width + 'px';
      canvas.style.height = box.height + 'px';
      canvas.setAttribute('aria-hidden', 'true');
      const paper = document.createElement('div');
      paper.className = styles.paper;
      paper.style.width = box.width + 'px';
      paper.style.height = box.height + 'px';
      paper.append(canvas);
      render = pdfPage.render({ canvas, viewport: pixels });
      await render.promise;
      if (disposed) return;
      host.replaceChildren(paper);
      setAccessiblePage({ page, text: '' });
      const saved = place.current;
      if (saved?.page === page) {
        const centerX = paper.offsetLeft + saved.x * canvas.clientWidth - viewport.clientWidth / 2;
        const centerY =
          paper.offsetTop + saved.y * canvas.clientHeight - viewport.clientHeight / 2;
        /* A resize can turn a top-aligned page into one taller than the viewport.
           Being at the top is a reading position in its own right, not a
           request to centre the enlarged page, so keep the reading start
           visible. Intentional zooms still preserve the centre the user was
           inspecting. */
        const y = saved.atStartY && saved.zoomIndex === zoomIndex ? 0 : centerY;
        viewport.scrollTo(centerX, y);
      } else {
        viewport.scrollTo(0, 0);
      }
      place.current = { page, zoomIndex, fitMode, ...centre(viewport, canvas) };
      setPaintedPage(page);

      // The bitmap is already visible. PDF.js lays out the real text at the
      // CSS viewport, not the higher-density raster viewport. If extraction
      // fails (or a scanned page has no text), keep the painted page intact.
      let fallback = '';
      try {
        const content = await textContent;
        if (disposed || !content) return;
        fallback = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
        if (!fallback.trim()) return;
        const { TextLayer } = await import('pdfjs-dist');
        if (disposed) return;
        const layer = document.createElement('div');
        layer.className = styles.textLayer;
        const totalScale = box.scale * box.userUnit;
        layer.style.setProperty('--total-scale-factor', String(totalScale));
        textRender = new TextLayer({ textContentSource: content, container: layer, viewport: box });
        // Match the unrounded paper dimensions, including rotated/user-unit
        // pages. PDF.js supplies the text transforms and rotation attribute.
        const quarterTurn = box.rotation % 180 !== 0;
        layer.style.width = (quarterTurn ? box.height : box.width) + 'px';
        layer.style.height = (quarterTurn ? box.width : box.height) + 'px';
        await textRender.render();
        textRender = undefined;
        if (!disposed) {
          paper.append(layer);
          activeTextLayer.current = layer;
        }
      } catch {
        // Only use the screen-reader text when the positioned layer failed;
        // exposing both would read the page twice.
        if (!disposed) setAccessiblePage({ page, text: fallback });
      }
    })().catch(() => {
      if (!disposed) setError('load');
    });
    return () => {
      disposed = true;
      activeTextLayer.current = null;
      render?.cancel();
      textRender?.cancel();
    };
  }, [doc, page, surface.width, fittedHeight, zoom, zoomIndex, fitMode]);

  if (error) {
    return (
      <PdfErrorView
        error={error}
        reference={reference}
        onRetry={onRetry}
        onReturnToAnswer={onReturnToAnswer}
        t={t}
      />
    );
  }

  const busy = paintedPage !== page;
  const pages = doc?.numPages ?? 0;

  return (
    <section className={styles.reader}>
      <div className={styles.stage}>
        <PdfPageFrame
          t={t}
          busy={busy}
          frameRef={frame}
          sheetRef={sheet}
          placeRef={place}
          page={page}
          pages={pages}
          onPage={setPage}
          accessiblePage={accessiblePage}
        />
        {onQuote && !busy && selection?.page === page && (
          <div className={styles.quoteAction}>
            <HeroButton
              variant="secondary"
              size="md"
              onPointerDown={(event) => {
                // Keep the browser's selection until the command is activated.
                if (event.pointerType === 'mouse') event.preventDefault();
              }}
              onPress={() => {
                if (activeTextLayer.current === selection.layer) onQuote(page, selection.text);
              }}
            >
              {t({ en: 'Ask about selection', zh: '追问选中文本' })}
            </HeroButton>
          </div>
        )}
      </div>
      <PdfToolbar
        t={t}
        pages={pages}
        page={page}
        setPage={setPage}
        pageDraft={pageDraft}
        setPageDraft={setPageDraft}
        pageInvalid={pageInvalid}
        setPageInvalid={setPageInvalid}
        frame={frame}
        zoom={zoom}
        zoomIndex={zoomIndex}
        setZoomIndex={setZoomIndex}
        fitMode={fitMode}
        setFitMode={setFitMode}
        pageRangeId={pageRangeId}
        busy={busy}
        sheet={sheet}
        paintedPage={paintedPage}
        onAnnotate={onAnnotate}
      />
    </section>
  );
}
