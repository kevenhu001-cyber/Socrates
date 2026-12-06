/* PDF preview engine — pdf.js rendered page canvases in a continuous scroll.
   Pages render lazily as they approach the viewport, so a 500-page deck never
   paints off-screen pixels; zoom relayouts the placeholders and re-renders the
   visible range at the new scale. */

import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PreviewEngine, PreviewEngineCallbacks } from '../types.ts';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/* Non-embedded CJK fonts need the packed CMaps; standard-font metrics come
   from the package's font files. Both are copied into dist/assets/pdfjs/ by
   the vite plugin (see vite.config.js) and served same-origin, which is also
   what the CSP requires (no third-party host). */
const CMAP_BASE = '/assets/pdfjs/cmaps/';
const STANDARD_FONTS_BASE = '/assets/pdfjs/standard_fonts/';
const WASM_BASE = '/assets/pdfjs/wasm/';
const ICC_BASE = '/assets/pdfjs/iccs/';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_FACTOR = 1.25;
/** How far ahead of the viewport pages start rendering, in px. */
const RENDER_MARGIN = '900px 0px';
const MAX_DPR = 2;
const MAX_FIT_WIDTH = 960;

interface PageSlot {
  el: HTMLDivElement;
  page: pdfjs.PDFPageProxy;
  /** Width at scale 1 — the CSS box derives from it times fit × zoom. */
  baseWidth: number;
  renderedFor: string;
  pending: { key: string; task: pdfjs.RenderTask } | null;
}

function spinnerEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'doc-preview-page-loading skeleton-shimmer';
  return el;
}

async function buildSlots(
  doc: pdfjs.PDFDocumentProxy,
  pagesEl: HTMLDivElement,
): Promise<PageSlot[]> {
  const slots: PageSlot[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const el = document.createElement('div');
    el.className = 'doc-preview-page';
    el.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
    el.appendChild(spinnerEl());
    pagesEl.appendChild(el);
    slots.push({ el, page, baseWidth: viewport.width, renderedFor: '', pending: null });
  }
  return slots;
}

/** Most-visible page drives the toolbar counter. */
function trackCurrentPage(
  container: HTMLElement,
  slots: PageSlot[],
  callbacks: PreviewEngineCallbacks,
): () => void {
  let scrollFrame = 0;
  const reportPage = () => {
    const box = container.getBoundingClientRect();
    const center = box.top + box.height / 2;
    let best = 1;
    let bestDistance = Number.POSITIVE_INFINITY;
    slots.forEach((slot, index) => {
      const rect = slot.el.getBoundingClientRect();
      const distance = Math.abs(rect.top + rect.height / 2 - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index + 1;
      }
    });
    callbacks.onState({ page: best });
  };
  const onScroll = () => {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(reportPage);
  };
  container.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    container.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(scrollFrame);
  };
}

/** Owns zoom/fit and the lazy render queue. */
function createLayoutController(
  container: HTMLElement,
  pagesEl: HTMLElement,
  slots: PageSlot[],
  callbacks: PreviewEngineCallbacks,
) {
  let zoom = 1;
  let fit = 1;
  let stopPageTracking: () => void = () => undefined;
  let renderFrame = 0;
  let destroyed = false;
  let firstPaint = false;
  const renderQueue = new Set<PageSlot>();
  const slotsByElement = new Map<Element, PageSlot>(slots.map((slot) => [slot.el, slot]));
  const widest = slots.reduce((max, slot) => Math.max(max, slot.baseWidth), 1);

  const scaleKey = () => `${Math.round(fit * zoom * 1000)}`;
  const cssWidth = (slot: PageSlot) => slot.baseWidth * fit * zoom;

  const computeFit = () => {
    const { paddingLeft, paddingRight } = getComputedStyle(container);
    const available = container.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    if (available > 0) fit = Math.min(available, MAX_FIT_WIDTH) / widest;
  };

  const scheduleRender = () => {
    if (destroyed || renderFrame || !renderQueue.size) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      for (const slot of renderQueue) void renderSlot(slot);
    });
  };

  const relayout = () => {
    // Let the inner strip grow past the viewport when zoomed. Centering the
    // pages inside this strip keeps their left edges horizontally reachable.
    pagesEl.style.minWidth = `${widest * fit * zoom}px`;
    for (const slot of slots) slot.el.style.width = `${cssWidth(slot)}px`;
    scheduleRender();
  };

  const renderSlot = async (slot: PageSlot): Promise<void> => {
    const key = scaleKey();
    if (destroyed || slot.renderedFor === key || slot.pending?.key === key) return;
    const width = cssWidth(slot);
    if (width <= 0 || !slot.el.isConnected) return;
    slot.pending?.task.cancel();
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const viewport = slot.page.getViewport({ scale: (width * dpr) / slot.baseWidth });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    canvas.className = 'doc-preview-page-canvas';
    let pending: PageSlot['pending'] = null;
    try {
      pending = { key, task: slot.page.render({ canvas, viewport }) };
      slot.pending = pending;
      await pending.task.promise;
      if (destroyed || slot.pending !== pending || key !== scaleKey()) return;
      // Keep the previous page in view until the replacement is ready.
      slot.el.replaceChildren(canvas);
      slot.renderedFor = key;
      if (!firstPaint) {
        firstPaint = true;
        callbacks.onReady();
      }
    } catch (error) {
      if (destroyed || key !== scaleKey() || error instanceof pdfjs.RenderingCancelledException)
        return;
      callbacks.onError('load');
    } finally {
      if (slot.pending === pending) slot.pending = null;
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const slot = slotsByElement.get(entry.target);
        if (!slot) continue;
        if (entry.isIntersecting) renderQueue.add(slot);
        else {
          renderQueue.delete(slot);
          // Do not leave a now-offscreen render busy during rapid navigation.
          slot.pending?.task.cancel();
          slot.pending = null;
        }
      }
      scheduleRender();
    },
    { root: container, rootMargin: RENDER_MARGIN },
  );

  const resizeObserver = new ResizeObserver(() => {
    computeFit();
    relayout();
  });

  return {
    start() {
      computeFit();
      relayout();
      for (const slot of slots) observer.observe(slot.el);
      stopPageTracking = trackCurrentPage(container, slots, callbacks);
      resizeObserver.observe(container);
    },
    goToPage(page: number) {
      const slot = slots[Math.max(1, Math.min(slots.length, page)) - 1];
      slot?.el.scrollIntoView({ block: 'start', inline: 'nearest' });
    },
    zoomStep(direction: 1 | -1) {
      zoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, zoom * (direction === 1 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR)),
      );
      relayout();
      callbacks.onState({ zoomLabel: `${Math.round(zoom * 100)}%` });
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(renderFrame);
      observer.disconnect();
      resizeObserver.disconnect();
      stopPageTracking();
      for (const slot of slots) slot.pending?.task.cancel();
      renderQueue.clear();
    },
  };
}

export async function loadPdfEngine(
  data: ArrayBuffer,
  container: HTMLElement,
  callbacks: PreviewEngineCallbacks,
): Promise<PreviewEngine> {
  const loadingTask = pdfjs.getDocument({
    data,
    cMapUrl: CMAP_BASE,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONTS_BASE,
    wasmUrl: WASM_BASE,
    iccUrl: ICC_BASE,
  });
  const pagesEl = document.createElement('div');
  pagesEl.className = 'doc-preview-pages';
  const host = document.createElement('div');
  host.className = 'doc-preview-pdf';
  host.appendChild(pagesEl);
  let doc: pdfjs.PDFDocumentProxy;
  let slots: PageSlot[];
  try {
    doc = await loadingTask.promise;
    slots = await buildSlots(doc, pagesEl);
  } catch (error) {
    void loadingTask.destroy().catch(() => undefined);
    if (error instanceof pdfjs.PasswordException) callbacks.onError('password');
    else callbacks.onError('load');
    throw error;
  }

  container.replaceChildren(host);
  const layout = createLayoutController(container, pagesEl, slots, callbacks);
  layout.start();
  callbacks.onState({ pages: doc.numPages, page: 1, zoomLabel: '100%' });

  return {
    goToPage: (page: number) => layout.goToPage(page),
    zoomStep: (direction: 1 | -1) => layout.zoomStep(direction),
    destroy() {
      layout.destroy();
      void loadingTask.destroy().catch(() => undefined);
      host.remove();
    },
  };
}
