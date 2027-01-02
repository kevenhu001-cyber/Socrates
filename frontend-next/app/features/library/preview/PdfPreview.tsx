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
  SidebarIcon,
} from '../../../ui/icons';
import { IconButton } from '../../../ui/IconButton';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Translate } from '../types';
import styles from './pdfPreview.module.css';

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const defaultZoomIndex = 2;
const thumbnailWidth = 96;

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
  scrollLeft?: number;
  scrollTop?: number;
};

function PdfThumbnail({
  doc,
  page,
  active,
  onSelect,
  t,
}: Readonly<{
  doc: PDFDocumentProxy;
  page: number;
  active: boolean;
  onSelect: (page: number) => void;
  t: Translate;
}>) {
  const button = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = button.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '160px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const el = canvas.current;
    if (!el) return;
    let disposed = false;
    let render: RenderTask | undefined;
    void (async () => {
      const pdfPage = await doc.getPage(page);
      if (disposed) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      if (!disposed) setRatio(natural.width / natural.height);
      const box = pdfPage.getViewport({ scale: thumbnailWidth / natural.width });
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const pixels = pdfPage.getViewport({ scale: box.scale * density });
      el.width = Math.max(1, Math.ceil(pixels.width));
      el.height = Math.max(1, Math.ceil(pixels.height));
      render = pdfPage.render({ canvas: el, viewport: pixels });
      await render.promise;
    })().catch(() => undefined);
    return () => {
      disposed = true;
      render?.cancel();
    };
  }, [doc, page, visible]);

  useEffect(() => {
    if (active) button.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <button
      ref={button}
      type="button"
      className={styles.thumb}
      aria-label={t({ en: `Page ${page}`, zh: `第 ${page} 页` })}
      aria-current={active ? 'page' : undefined}
      onClick={() => onSelect(page)}
    >
      <span className={styles.thumbNumber} aria-hidden="true">
        {page}
      </span>
      <span
        className={styles.thumbSheet}
        style={ratio ? { aspectRatio: String(ratio) } : undefined}
        aria-hidden="true"
      >
        <canvas ref={canvas} />
      </span>
    </button>
  );
}

function PdfOverview({
  doc,
  pages,
  page,
  open,
  setOpen,
  onSelect,
  t,
}: Readonly<{
  doc: PDFDocumentProxy;
  pages: number;
  page: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  onSelect: (page: number) => void;
  t: Translate;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  const show = t({ en: 'Show page overview', zh: '显示页面概览' });
  const hide = t({ en: 'Hide page overview', zh: '隐藏页面概览' });

  useEffect(() => {
    if (open) close.current?.focus({ preventScroll: true });
    else if (wasOpen.current) trigger.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  return (
    <div className={styles.overviewRail}>
      {!open && (
        <button
          ref={trigger}
          type="button"
          className={styles.overviewTrigger}
          aria-expanded={false}
          aria-label={show}
          title={show}
          onClick={() => setOpen(true)}
        >
          {Array.from({ length: pages }, (_, index) => (
            <span
              key={index}
              className={styles.overviewBar}
              data-active={page === index + 1 || undefined}
              aria-hidden="true"
            />
          ))}
        </button>
      )}
      {open && (
        <nav className={styles.overview} aria-label={t({ en: 'Page overview', zh: '页面概览' })}>
          <div className={styles.overviewHead}>
            <span>{t({ en: `${pages} pages`, zh: `共 ${pages} 页` })}</span>
            <IconButton
              ref={close}
              compact
              label={hide}
              tooltip={hide}
              aria-pressed
              onPress={() => setOpen(false)}
            >
              <SidebarIcon size={15} />
            </IconButton>
          </div>
          <ol>
            {Array.from({ length: pages }, (_, index) => (
              <li key={index}>
                <PdfThumbnail
                  doc={doc}
                  page={index + 1}
                  active={page === index + 1}
                  onSelect={onSelect}
                  t={t}
                />
              </li>
            ))}
          </ol>
        </nav>
      )}
    </div>
  );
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
          <HeroButton
            variant="ghost"
            size="sm"
            className={styles.zoomReset}
            aria-label={t({
              en: `${Math.round(100 * zoom)}% zoom. Reset zoom`,
              zh: `缩放 ${Math.round(100 * zoom)}%。重置缩放`,
            })}
            onClick={() => setZoomIndex(defaultZoomIndex)}
          >
            <span aria-live="polite">{Math.round(100 * zoom)}%</span>
          </HeroButton>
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
                const canvas = frame.current?.querySelector<HTMLCanvasElement>(
                  `[data-pdf-page="${page}"] canvas`,
                );
                if (canvas) onAnnotate(canvas, page, event.target);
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

type PageSize = { width: number; height: number };

function PdfPage({
  doc,
  page,
  width,
  height,
  registerPage,
  onPainted,
  t,
}: Readonly<{
  doc: PDFDocumentProxy;
  page: number;
  width: number;
  height: number;
  registerPage: (page: number, element: HTMLDivElement | null) => void;
  onPainted: (page: number) => void;
  t: Translate;
}>) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  const [painted, setPainted] = useState(false);
  const [fallback, setFallback] = useState('');
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      host.current = element;
      registerPage(page, element);
    },
    [page, registerPage],
  );

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    const hostEl = host.current;
    const canvasEl = canvas.current;
    if (!hostEl || !canvasEl) return;
    let disposed = false;
    let render: RenderTask | undefined;
    let textRender: TextLayer | undefined;
    layer.current?.remove();
    layer.current = null;
    setFallback('');
    void (async () => {
      const pdfPage = await doc.getPage(page);
      if (disposed) return;
      // Extract text in parallel with the bitmap, but never block the paint.
      const textContent = pdfPage.getTextContent().catch(() => null);
      const natural = pdfPage.getViewport({ scale: 1 });
      const cssScale = width / natural.width;
      const css = pdfPage.getViewport({ scale: cssScale });
      const density = Math.min(
        window.devicePixelRatio || 1,
        3,
        Math.sqrt(12_000_000 / (width * height)),
        8192 / Math.max(width, height),
      );
      const pixels = pdfPage.getViewport({ scale: cssScale * density });
      canvasEl.width = Math.max(1, Math.ceil(pixels.width));
      canvasEl.height = Math.max(1, Math.ceil(pixels.height));
      render = pdfPage.render({ canvas: canvasEl, viewport: pixels });
      await render.promise;
      if (disposed) return;
      setPainted(true);
      onPainted(page);

      // The bitmap is already visible. PDF.js lays out the real text at the
      // CSS viewport, not the higher-density raster viewport. If extraction
      // fails (or a scanned page has no text), keep the painted page intact.
      let text = '';
      try {
        const content = await textContent;
        if (disposed || !content) return;
        text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
        if (!text.trim()) return;
        const { TextLayer } = await import('pdfjs-dist');
        if (disposed) return;
        const textLayer = document.createElement('div');
        textLayer.className = styles.textLayer;
        textLayer.dataset.pdfTextLayer = '';
        const totalScale = css.scale * css.userUnit;
        textLayer.style.setProperty('--total-scale-factor', String(totalScale));
        textRender = new TextLayer({ textContentSource: content, container: textLayer, viewport: css });
        // Match the unrounded paper dimensions, including rotated/user-unit
        // pages. PDF.js supplies the text transforms and rotation attribute.
        const quarterTurn = css.rotation % 180 !== 0;
        textLayer.style.width = (quarterTurn ? css.height : css.width) + 'px';
        textLayer.style.height = (quarterTurn ? css.width : css.height) + 'px';
        await textRender.render();
        textRender = undefined;
        if (!disposed) {
          layer.current = textLayer;
          hostEl.append(textLayer);
        }
      } catch {
        // Only use the screen-reader text when the positioned layer failed;
        // exposing both would read the page twice.
        if (!disposed) setFallback(text);
      }
    })().catch(() => {
      if (!disposed) setFallback('');
    });
    return () => {
      disposed = true;
      render?.cancel();
      textRender?.cancel();
      layer.current?.remove();
      layer.current = null;
    };
  }, [doc, page, width, height, near, onPainted]);

  return (
    <div
      ref={attach}
      className={styles.paper}
      data-pdf-page={page}
      data-page-number={page}
      data-painted={painted || undefined}
      role="group"
      aria-label={t({ en: `Page ${page}`, zh: `第 ${page} 页` })}
      style={{ width, height }}
    >
      {!painted && (
        <div className={styles.pageLoading} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <canvas ref={canvas} aria-hidden="true" hidden={!painted} />
      {fallback && <div className={styles.srOnly}>{fallback}</div>}
    </div>
  );
}

type ReadingLanding = { page: number; scrollLeft?: number; scrollTop?: number };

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
  const frame = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<Record<number, PageSize> | null>(null);
  const [error, setError] = useState<PdfFailure | null>(null);
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [pageInvalid, setPageInvalid] = useState(false);
  const pageRangeId = useId();
  const [zoomIndex, setZoomIndex] = useState(defaultZoomIndex);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [overview, setOverview] = useState(false);
  const [painted, setPainted] = useState<Set<number>>(() => new Set());
  const [selection, setSelection] = useState<{ page: number; text: string } | null>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const scrollPos = useRef({ left: 0, top: 0 });
  const landing = useRef<ReadingLanding | null>(null);
  const pendingCentre = useRef<{ page: number; x: number; y: number; atStartY: boolean } | null>(
    null,
  );
  const persistence = useRef<{ owner: string; key: readonly unknown[] } | null>(null);
  const live = useRef({ page, zoomIndex, fitMode });
  live.current = { page, zoomIndex, fitMode };
  const zoom = zoomSteps[zoomIndex];
  const pages = doc?.numPages ?? 0;

  useEffect(() => {
    if (!onQuote) return;
    const update = () => {
      const range = document.getSelection();
      if (!range || range.isCollapsed) {
        setSelection(null);
        return;
      }
      const anchor = range.anchorNode;
      const focus = range.focusNode;
      const start = anchor instanceof Element ? anchor : anchor?.parentElement;
      const layer = start?.closest<HTMLElement>('[data-pdf-text-layer]');
      if (!layer || !focus || !layer.contains(focus)) {
        setSelection(null);
        return;
      }
      const host = layer.closest<HTMLElement>('[data-pdf-page]');
      const selectedPage = Number(host?.dataset.pdfPage);
      const text = range.toString();
      setSelection(
        text.trim() && Number.isInteger(selectedPage)
          ? { page: selectedPage, text }
          : null,
      );
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, [onQuote]);

  useEffect(() => {
    let disposed = false;
    let task: PDFDocumentLoadingTask | undefined;
    const owner = client.getQueryData(accountQuery.queryKey)?.id;
    persistence.current = null;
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
      if (reference && Number(target) > result.numPages) {
        setError('load');
        return;
      }
      const requested = Number(target);
      const hasTarget =
        Number.isInteger(requested) && requested > 0 && requested <= result.numPages;
      let saved: ReadingPlace | undefined;
      if (owner && source.startsWith('/api/v2/files/')) {
        const key = ['pdf-reading-place', owner, source, revision, result.fingerprints];
        persistence.current = { owner, key };
        saved = client.getQueryData<ReadingPlace>(key);
        if (saved && (saved.page < 1 || saved.page > result.numPages)) saved = undefined;
      }
      if (hasTarget) {
        setPage(requested);
        landing.current = { page: requested };
      } else if (saved) {
        const restoredZoom = Math.min(
          Math.max(saved.zoomIndex ?? defaultZoomIndex, 0),
          zoomSteps.length - 1,
        );
        setPage(saved.page);
        setZoomIndex(restoredZoom);
        if (saved.fitMode) setFitMode(saved.fitMode);
        landing.current = {
          page: saved.page,
          scrollLeft: saved.scrollLeft,
          scrollTop: saved.scrollTop,
        };
      }
      setDoc(result);
    })().catch((cause: unknown) => {
      if (!disposed) setError(loadFailure(cause, Boolean(reference)));
    });
    return () => {
      disposed = true;
      // Same in-memory lifetime and sign-out clearing as other account data.
      const saved = persistence.current;
      if (saved && client.getQueryData(accountQuery.queryKey)?.id === saved.owner) {
        client.setQueryData(saved.key, {
          page: live.current.page,
          zoomIndex: live.current.zoomIndex,
          fitMode: live.current.fitMode,
          scrollLeft: scrollPos.current.left,
          scrollTop: scrollPos.current.top,
        } satisfies ReadingPlace);
      }
      void task?.destroy().catch(() => undefined);
    };
  }, [client, url, revision, reference]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    void Promise.all(
      Array.from({ length: doc.numPages }, async (_, index) => {
        const pdfPage = await doc.getPage(index + 1);
        const viewport = pdfPage.getViewport({ scale: 1 });
        return [index + 1, { width: viewport.width, height: viewport.height }] as const;
      }),
    )
      .then((entries) => {
        if (!cancelled) setSizes(Object.fromEntries(entries));
      })
      .catch(() => {
        if (!cancelled) setSizes({});
      });
    return () => {
      cancelled = true;
    };
  }, [doc]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setSurface({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const registerPage = useCallback((number: number, element: HTMLDivElement | null) => {
    if (element) pageRefs.current.set(number, element);
    else pageRefs.current.delete(number);
  }, []);

  const markPainted = useCallback((number: number) => {
    setPainted((current) => {
      if (current.has(number)) return current;
      const next = new Set(current);
      next.add(number);
      return next;
    });
  }, []);

  const goToPage = useCallback(
    (destination: number) => {
      const total = doc?.numPages ?? 0;
      if (!Number.isInteger(destination) || destination < 1 || destination > total) return;
      setPage(destination);
      const frameEl = frame.current;
      const host = pageRefs.current.get(destination);
      if (!frameEl || !host) return;
      const frameRect = frameEl.getBoundingClientRect();
      const pageRect = host.getBoundingClientRect();
      frameEl.scrollTo({
        top: Math.max(0, frameEl.scrollTop + pageRect.top - frameRect.top),
      });
    },
    [doc],
  );

  const captureCentre = () => {
    const frameEl = frame.current;
    const host = pageRefs.current.get(page);
    if (!frameEl || !host) {
      pendingCentre.current = null;
      return;
    }
    const view = frameEl.getBoundingClientRect();
    const paper = host.getBoundingClientRect();
    const left = Math.max(view.left, paper.left);
    const right = Math.min(view.right, paper.right);
    const top = Math.max(view.top, paper.top);
    const bottom = Math.min(view.bottom, paper.bottom);
    if (right <= left || bottom <= top) {
      pendingCentre.current = null;
      return;
    }
    pendingCentre.current = {
      page,
      x: ((left + right) / 2 - paper.left) / paper.width,
      y: ((top + bottom) / 2 - paper.top) / paper.height,
      atStartY: top - paper.top <= 1,
    };
  };

  const changeZoom = (index: number) => {
    const bounded = Math.min(Math.max(index, 0), zoomSteps.length - 1);
    if (bounded === zoomIndex) return;
    captureCentre();
    setZoomIndex(bounded);
  };

  const changeFit = (mode: FitMode) => {
    if (mode === fitMode) return;
    captureCentre();
    setFitMode(mode);
  };

  // The visible paper's centre survives a zoom or fit change, matching a
  // reader keeping their place rather than jumping to the page corner.
  useLayoutEffect(() => {
    const saved = pendingCentre.current;
    if (!saved) return;
    const frameEl = frame.current;
    const host = pageRefs.current.get(saved.page);
    if (!frameEl || !host) return;
    const view = frameEl.getBoundingClientRect();
    const paper = host.getBoundingClientRect();
    const centreX = frameEl.scrollLeft + (paper.left - view.left) + saved.x * paper.width;
    const centreY = frameEl.scrollTop + (paper.top - view.top) + saved.y * paper.height;
    frameEl.scrollTo({
      left: Math.max(0, centreX - frameEl.clientWidth / 2),
      top: saved.atStartY
        ? Math.max(0, frameEl.scrollTop + (paper.top - view.top))
        : Math.max(0, centreY - frameEl.clientHeight / 2),
    });
    pendingCentre.current = null;
  }, [zoomIndex, fitMode, surface.width, surface.height]);

  // Restore a saved position or a deep-linked citation page once the page
  // papers have their real dimensions.
  useLayoutEffect(() => {
    const target = landing.current;
    if (!target || !doc || !sizes) return;
    const frameEl = frame.current;
    const host = pageRefs.current.get(target.page);
    if (!frameEl || !host) return;
    const view = frameEl.getBoundingClientRect();
    const paper = host.getBoundingClientRect();
    frameEl.scrollTo({
      left: target.scrollLeft ?? 0,
      top: target.scrollTop ?? Math.max(0, frameEl.scrollTop + paper.top - view.top),
    });
    landing.current = null;
  }, [doc, sizes, zoomIndex, fitMode, surface.width, surface.height]);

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

  const busy = !doc || !sizes || !painted.has(page);
  const zoomIn = () => changeZoom(zoomIndex + 1);
  const zoomOut = () => changeZoom(zoomIndex - 1);
  const resetZoom = () => changeZoom(defaultZoomIndex);
  const maxWidth = Math.max(120, Math.min(surface.width - 48, 960));
  const maxHeight = Math.max(120, surface.height - 48);

  return (
    <section className={styles.reader}>
      <div className={styles.workspace}>
        {doc && pages > 1 && (
          <PdfOverview
            doc={doc}
            pages={pages}
            page={page}
            open={overview}
            setOpen={setOverview}
            onSelect={goToPage}
            t={t}
          />
        )}
        <div className={styles.stage}>
          {busy && (
            <output className={styles.srOnly}>
              {t({ en: 'Loading preview', zh: '正在加载预览' })}
            </output>
          )}
          <div
            ref={frame}
            className={styles.frame}
            role="region"
            aria-label={t({ en: 'PDF page', zh: 'PDF 页面' })}
            aria-busy={busy}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.defaultPrevented || event.nativeEvent.isComposing) return;
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              const { key } = event;
              if (key === '+' || key === '=') {
                event.preventDefault();
                zoomIn();
                return;
              }
              if (key === '-' || key === '_') {
                event.preventDefault();
                zoomOut();
                return;
              }
              if (key === '0') {
                event.preventDefault();
                resetZoom();
                return;
              }
              // Page turning with the arrow keys when there is nothing to
              // scroll horizontally and the reader is not extending a
              // text selection.
              if (event.shiftKey) return;
              if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
              const activeSelection = document.getSelection();
              if (activeSelection && !activeSelection.isCollapsed) return;
              if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth + 1) return;
              if (key === 'ArrowLeft' && page > 1) {
                event.preventDefault();
                goToPage(page - 1);
              } else if (key === 'ArrowRight' && page < pages) {
                event.preventDefault();
                goToPage(page + 1);
              }
            }}
            onScroll={({ currentTarget }) => {
              scrollPos.current = {
                left: currentTarget.scrollLeft,
                top: currentTarget.scrollTop,
              };
              const view = currentTarget.getBoundingClientRect();
              const middle = view.top + view.height / 2;
              let best = page;
              let bestDistance = Infinity;
              for (const [number, element] of pageRefs.current) {
                const rect = element.getBoundingClientRect();
                const distance = Math.abs((rect.top + rect.bottom) / 2 - middle);
                if (distance < bestDistance) {
                  bestDistance = distance;
                  best = number;
                }
              }
              if (best !== page) setPage(best);
            }}
          >
            {!doc || !sizes || surface.width <= 24 ? (
              <div className={styles.skeleton} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </div>
            ) : (
              <div className={styles.sheet}>
                {Array.from({ length: pages }, (_, index) => {
                  const number = index + 1;
                  const size = sizes[number] ?? { width: 612, height: 792 };
                  const fit =
                    fitMode === 'page'
                      ? Math.min(maxWidth / size.width, maxHeight / size.height)
                      : maxWidth / size.width;
                  return (
                    <PdfPage
                      key={number}
                      doc={doc}
                      page={number}
                      width={Math.max(1, size.width * fit * zoom)}
                      height={Math.max(1, size.height * fit * zoom)}
                      registerPage={registerPage}
                      onPainted={markPainted}
                      t={t}
                    />
                  );
                })}
              </div>
            )}
          </div>
          {onQuote && selection && (
            <div className={styles.quoteAction}>
              <HeroButton
                variant="secondary"
                size="md"
                onPointerDown={(event) => {
                  // Keep the browser's selection until the command is activated.
                  if (event.pointerType === 'mouse') event.preventDefault();
                }}
                onPress={() => onQuote(selection.page, selection.text)}
              >
                {t({ en: 'Ask about selection', zh: '追问选中文本' })}
              </HeroButton>
            </div>
          )}
        </div>
      </div>
      <PdfToolbar
        t={t}
        pages={pages}
        page={page}
        setPage={goToPage}
        pageDraft={pageDraft}
        setPageDraft={setPageDraft}
        pageInvalid={pageInvalid}
        setPageInvalid={setPageInvalid}
        frame={frame}
        zoom={zoom}
        zoomIndex={zoomIndex}
        setZoomIndex={changeZoom}
        fitMode={fitMode}
        setFitMode={changeFit}
        pageRangeId={pageRangeId}
        busy={busy}
        onAnnotate={onAnnotate}
      />
    </section>
  );
}
