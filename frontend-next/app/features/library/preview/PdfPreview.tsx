import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon } from '../../../ui/icons';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import type { Translate } from '../types';
import styles from './pdfPreview.module.css';

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

type PdfProps = { url: string; t: Translate };

export function PdfPreview(props: PdfProps) {
  const [attempt, retry] = useState(0);
  return (
    <PdfReader key={`${props.url}:${attempt}`} {...props} onRetry={() => retry(attempt + 1)} />
  );
}

function PdfReader({ url, t, onRetry }: PdfProps & { onRetry: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<'password' | 'load' | null>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [zoomIndex, setZoomIndex] = useState(2);
  const [paintedPage, setPaintedPage] = useState(0);
  const [accessiblePage, setAccessiblePage] = useState({ page: 0, text: '' });
  const zoom = zoomSteps[zoomIndex];

  useEffect(() => {
    let disposed = false;
    let task: PDFDocumentLoadingTask | undefined;
    void (async () => {
      const pdf = await import('pdfjs-dist');
      if (disposed) return;
      /* Fixed versioned URL (copied by the pdfRuntimeAssets vite plugin) —
         a .js name so even a stock nginx mime.types serves it as JavaScript;
         module workers fail strict MIME checking otherwise. The version keeps
         immutable caches correct across pdfjs upgrades. */
      pdf.GlobalWorkerOptions.workerSrc = `/assets/pdfjs/pdf.worker.${pdf.version}.js`;
      task = pdf.getDocument({
        url,
        withCredentials: true,
        cMapUrl: '/assets/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
        wasmUrl: '/assets/pdfjs/wasm/',
        iccUrl: '/assets/pdfjs/iccs/',
      });
      const result = await task.promise;
      if (!disposed) setDoc(result);
    })().catch((cause: unknown) => {
      if (!disposed)
        setError(
          cause instanceof Error && cause.name === 'PasswordException' ? 'password' : 'load',
        );
    });
    return () => {
      disposed = true;
      void task?.destroy().catch(() => undefined);
    };
  }, [url]);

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
    if (!doc || !host || width <= 24) return;
    let disposed = false;
    let render: RenderTask | undefined;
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
      canvas.width = Math.max(1, Math.ceil(pixels.width));
      canvas.height = Math.max(1, Math.ceil(pixels.height));
      canvas.style.width = box.width + 'px';
      canvas.style.height = box.height + 'px';
      render = pdfPage.render({ canvas, viewport: pixels });
      await render.promise;
      if (disposed) return;
      host.replaceChildren(canvas);
      setPaintedPage(page);
    })().catch(() => {
      if (!disposed) setError('load');
    });
    return () => {
      disposed = true;
      render?.cancel();
    };
  }, [doc, page, width, zoom]);

  // Canvas alone exposes no document text. Read the current page independently;
  // a scanned or untagged PDF can still paint even if it has no extractable text.
  useEffect(() => {
    if (!doc) return;
    let active = true;
    frame.current?.scrollTo(0, 0);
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
            <Button color="secondary" variant="outline" size="lg" onClick={onRetry}>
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
                title={pageLabel}
                variant="soft"
                size="sm"
                gutterSize="2xs"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={pageDraft ?? String(page)}
                onFocus={(event) => event.currentTarget.select()}
                onBlur={() => setPageDraft(null)}
                onChange={(event) => setPageDraft(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    const destination = Number(pageDraft ?? page);
                    if (Number.isInteger(destination) && destination >= 1 && destination <= pages)
                      setPage(destination);
                    event.currentTarget.blur();
                  }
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
      {busy && (
        <span className={styles.srOnly} role="status">
          {t({ en: 'Loading preview', zh: '正在加载预览' })}
        </span>
      )}
      <div
        ref={frame}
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
          aria-hidden="true"
        />
        {!busy && accessiblePage.page === page && (
          <div className={styles.srOnly}>{accessiblePage.text}</div>
        )}
      </div>
    </section>
  );
}
