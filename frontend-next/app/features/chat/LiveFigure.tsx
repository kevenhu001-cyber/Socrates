import { PendingFigure } from './PendingFigure';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { useResolvedAppearance } from '../../lib/display';
import DOMPurify from 'dompurify';
import katexUrl from 'katex/dist/katex.min.css?url';
import { useLanguage } from '../../lib/language';
import { RichText } from './RichText';
import { FigureCard } from './viz/FigureCard';
import { typesetDrawing } from './viz/typesetMath';
import { vizVars } from './viz/themeColors';
import styles from './chat.module.css';

// Only the parent can write this document. Scripts, navigation and remote
// resources remain disabled even during the very first incomplete frame.
// Use the same cached stylesheet as prose. Keep the frame script-free
// and allow only the build-owned stylesheet URL alongside inline styles.
function drawingShell() {
  const stylesheet = new URL(katexUrl, document.baseURI);
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' ${stylesheet.origin}${stylesheet.pathname}; font-src 'self' data:; img-src data:; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="${stylesheet.href}"><body><main></main>`;
}
const css =
  'body{margin:0;font-family:system-ui,sans-serif;color:var(--viz-ink)}main>svg{display:block;width:100%!important;height:auto!important;max-height:100vh;overflow:hidden}main>svg text{font-family:inherit!important}main>svg:not([fill]){fill:currentColor}';
function artwork(source: string) {
  const fragment = DOMPurify.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
    FORBID_TAGS: [
      'a',
      'foreignObject',
      'script',
      'animate',
      'set',
      'animateTransform',
      'animateMotion',
    ],
    RETURN_DOM_FRAGMENT: true,
  });
  const svg = fragment?.querySelector('svg');
  if (!svg) return null;
  for (const element of svg.querySelectorAll(String.raw`[href], [xlink\:href]`)) {
    const link = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '';
    if (
      !link.startsWith('#') &&
      !(element.localName === 'image' && /^data:image\/(png|jpeg|webp|gif);/i.test(link))
    )
      element.remove();
  }
  if (!svg.hasAttribute('viewBox')) {
    const w = Number.parseFloat(svg.getAttribute('width') || '') || 640;
    const h = Number.parseFloat(svg.getAttribute('height') || '') || 360;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  }
  return svg;
}

type DrawingRefs = {
  previous: { current: string };
  measured: { current: string };
};

/* The drawing is right-sized by its own labels: the display width puts the
   median <text> at transcript-reading size (~15px) instead of stretching
   every viewBox to a fixed measure. Artwork without text keeps the old
   natural size, capped so a huge canvas does not force the full column. */
const TARGET_LABEL_PX = 15;
const MIN_MEASURE = 280;
const MAX_MEASURE = 780;

function medianLabelUnits(svg: SVGSVGElement): number | null {
  const sizes: number[] = [];
  for (const text of svg.querySelectorAll('text')) {
    const raw = text.getAttribute('font-size') ?? text.style.fontSize;
    const size = raw ? Number.parseFloat(raw) : Number.NaN;
    // Sub-4-unit values are almost always em/keyword noise, not real labels.
    if (Number.isFinite(size) && size >= 4) sizes.push(size);
  }
  if (!sizes.length) return null;
  sizes.sort((a, b) => a - b);
  return sizes[sizes.length >> 1]!;
}

function applySvgBox(svg: SVGSVGElement, element: Element | null, setRatio: (ratio: number) => void) {
  const box = svg.viewBox.baseVal;
  if (!box.width || !box.height) return;
  setRatio(box.width / box.height);
  if (element instanceof HTMLElement) {
    const label = medianLabelUnits(svg);
    const measure = label
      ? (box.width * TARGET_LABEL_PX) / label
      : Math.min(Math.max(520, box.width), MAX_MEASURE);
    element.style.setProperty(
      '--drawing-measure',
      Math.round(Math.min(Math.max(measure, MIN_MEASURE), MAX_MEASURE)) + 'px',
    );
  }
}

// Preserve finished layers on append-only snapshots. Never move untrusted
// nodes from the source string into the parent document.
function syncDrawing(
  host: HTMLElement,
  svg: SVGSVGElement,
  streaming: boolean,
  resized: boolean,
  dark: boolean,
) {
  const current = host.querySelector('svg');
  if (!streaming || resized || !current?.cloneNode(false).isEqualNode(svg.cloneNode(false))) {
    host.replaceChildren(svg);
    typesetDrawing(svg, dark);
    return;
  }
  const old = [...current.children];
  const next = [...svg.children];
  let index = 0;
  while (
    index < old.length &&
    index < next.length &&
    old[index].isEqualNode(next[index])
  ) {
    index++;
  }
  for (const node of old.slice(index)) node.remove();
  current.append(...next.slice(index));
  typesetDrawing(current, dark);
}

function paintDrawing(
  host: HTMLElement,
  {
    source,
    streaming,
    size,
    title,
    dark,
    previous,
    measured,
    setFailed,
    setRatio,
  }: DrawingRefs & {
    source: string;
    streaming: boolean;
    size: string;
    title: string;
    dark: boolean;
    setFailed: (failed: boolean) => void;
    setRatio: (ratio: number) => void;
  },
) {
  const end = streaming ? source.lastIndexOf('>') + 1 : source.length;
  const complete = source.slice(0, end);
  const resized = measured.current !== size;
  measured.current = size;
  if (!complete || (streaming && !resized && complete === previous.current && host.firstChild))
    return;
  const svg = artwork(complete);
  if (!svg) {
    setFailed(!streaming);
    return;
  }
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  setFailed(false);
  const element = host.ownerDocument.defaultView?.frameElement;
  element?.setAttribute('data-painted', '');
  previous.current = complete;
  applySvgBox(svg, element ?? null, setRatio);
  syncDrawing(host, svg, streaming, resized, dark);
}

function Drawing({
  source,
  title,
  streaming,
}: Readonly<{
  source: string;
  title: string;
  streaming: boolean;
}>) {
  const dark = useResolvedAppearance() === 'dark';
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [size, setSize] = useState('');
  useEffect(() => {
    const frame = host?.ownerDocument.defaultView?.frameElement;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width && height) setSize(Math.round(width) + 'x' + Math.round(height));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [host]);
  const [failed, setFailed] = useState(false);
  const previous = useRef('');
  const measured = useRef('');
  useEffect(() => {
    if (!host) return;
    const root = host.ownerDocument.documentElement;
    root.style.cssText = vizVars(dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    const frame = host.ownerDocument.defaultView?.frameElement;
    if (frame) {
      const theme = getComputedStyle(frame);
      root.style.setProperty('--viz-ink', theme.color);
      root.style.setProperty('--drawing-paper', theme.getPropertyValue('--background'));
      root.style.setProperty('--viz-muted', theme.getPropertyValue('--muted'));
      root.style.setProperty('--viz-line', theme.getPropertyValue('--border'));
      root.style.setProperty('--viz-accent', theme.getPropertyValue('--sc-chart-primary'));
    }
    root.style.backgroundColor = 'transparent';
    previous.current = '';
  }, [host, dark]);
  useEffect(() => {
    if (!host) return;
    const frame = requestAnimationFrame(() => {
      paintDrawing(host, {
        source,
        streaming,
        size,
        title,
        dark,
        previous,
        measured,
        setFailed,
        setRatio,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [host, source, streaming, dark, title, size]);
  if (failed) return <pre className={styles.vizFallback}>{source}</pre>;
  return (
    <iframe
      className={styles.drawing}
      style={{ aspectRatio: ratio }}
      title={title}
      tabIndex={-1}
      sandbox="allow-same-origin"
      srcDoc={drawingShell()}
      onLoad={(event) => {
        const doc = event.currentTarget.contentDocument;
        const main = doc?.querySelector('main');
        if (!doc || !main) return;
        const style = doc.createElement('style');
        style.textContent = css;
        doc.head.append(style);
        setHost(main);
      }}
    />
  );
}

export default memo(function LiveFigure({
  source,
  title,
  description,
  caption,
  showTitle = false,
  streaming = false,
}: Readonly<{
  source: string;
  title?: string;
  description?: string;
  caption?: ReactNode;
  showTitle?: boolean;
  streaming?: boolean;
}>) {
  const t = useLanguage();
  const name = title || t({ en: 'Diagram', zh: '示意图' });
  if (!/<svg\b[^>]*>/i.test(source) && streaming) return <PendingFigure />;
  let captionNode: ReactNode;
  if (caption && caption !== name) {
    captionNode = typeof caption === 'string' ? <RichText text={caption} /> : caption;
  }
  return (
    <div className={styles.liveFigure}>
      <FigureCard title={showTitle ? name : undefined} label={name} caption={captionNode}>
        <Drawing source={source} title={description || name} streaming={streaming} />
      </FigureCard>
    </div>
  );
});
