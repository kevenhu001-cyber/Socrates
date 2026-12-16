import { PendingFigure } from './PendingFigure';
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Modal, useComputedColorScheme } from '@mantine/core';
import DOMPurify from 'dompurify';
import katexUrl from 'katex/dist/katex.min.css?url';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import { ExpandIcon, ZoomInIcon, ZoomOutIcon } from '../../ui/icons';
import { RichText } from './RichText';
import { FigureCard } from './viz/FigureCard';
import { typesetDrawing } from './viz/typesetMath';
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
  'body{margin:0;font-family:system-ui,sans-serif;color:var(--viz-ink)}main>svg{display:block;width:100%;height:auto;max-height:100vh;overflow:hidden}main>svg:not([fill]){fill:currentColor}';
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

function Drawing({
  source,
  title,
  streaming,
  zoom,
  onExpand,
}: Readonly<{
  source: string;
  title: string;
  streaming: boolean;
  zoom?: number;
  onExpand?: () => void;
}>) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light') === 'dark';
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [failed, setFailed] = useState(false);
  const previous = useRef('');
  useEffect(() => {
    if (!host) return;
    const root = host.ownerDocument.documentElement;
    root.style.cssText = dark
      ? '--viz-ink:#ececec;--viz-muted:#bbb;--viz-line:#666;--viz-accent:#60b5ff;--viz-accent-soft:#21415f'
      : '--viz-ink:#212121;--viz-muted:#666;--viz-line:#aaa;--viz-accent:#1874cc;--viz-accent-soft:#dbeafe';
    root.style.colorScheme = dark ? 'dark' : 'light';
    const frame = host.ownerDocument.defaultView?.frameElement;
    if (frame) {
      const theme = getComputedStyle(frame);
      root.style.setProperty('--viz-ink', theme.color);
      root.style.setProperty('--viz-muted', theme.getPropertyValue('--sc-dimmed'));
      root.style.setProperty('--viz-accent', theme.getPropertyValue('--sc-chart-primary'));
    }
    root.style.backgroundColor = 'transparent';
    previous.current = '';
  }, [host, dark]);
  useEffect(() => {
    if (!host) return;
    const frame = requestAnimationFrame(() => {
      const end = streaming ? source.lastIndexOf('>') + 1 : source.length;
      const complete = source.slice(0, end);
      if (!complete || (streaming && complete === previous.current && host.firstChild)) return;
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
      const box = svg.viewBox.baseVal;
      if (box.width > 0 && box.height > 0) {
        setRatio(box.width / box.height);
        // Preserve the source aspect ratio. Avoid enlarging a small viewBox
        // to fill the desktop column; full-size inspection lives in the viewer.
        if (element instanceof HTMLElement)
          element.style.setProperty('--drawing-measure', Math.max(520, box.width) + 'px');
      }
      // Preserve finished layers on append-only snapshots. Never move
      // untrusted nodes from the source string into the parent document.
      const current = host.querySelector('svg');
      if (streaming && current?.cloneNode(false).isEqualNode(svg.cloneNode(false))) {
        const old = [...current.children];
        const next = [...svg.children];
        let i = 0;
        while (i < old.length && i < next.length && old[i].isEqualNode(next[i])) i++;
        for (const node of old.slice(i)) node.remove();
        current.append(...next.slice(i));
        typesetDrawing(current);
      } else {
        host.replaceChildren(svg);
        typesetDrawing(svg);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [host, source, streaming, dark, title]);
  if (failed) return <pre className={styles.vizFallback}>{source}</pre>;
  return (
    <>
      <iframe
        className={styles.drawing}
        style={{
          aspectRatio: ratio,
          width: zoom ? `calc(min(100cqw, ${ratio * 100}cqh) * ${zoom})` : undefined,
        }}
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
      {onExpand && (
        <button
          className={styles.drawingExpand}
          type="button"
          aria-haspopup="dialog"
          aria-label={t({ en: 'Expand figure', zh: '放大图形' })}
          onClick={onExpand}
        >
          <ExpandIcon size={16} aria-hidden />
        </button>
      )}
    </>
  );
}

function DrawingViewer({ source, title }: Readonly<{ source: string; title: string }>) {
  const t = useLanguage();
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const center = useRef([0.5, 0.5]);

  // Anchor the part the reader is studying, including after a manual pan.
  const resize = (next: number) => {
    const el = viewport.current;
    if (!el) return;
    center.current = [
      (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    ];
    setZoom(next);
  };
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth * center.current[0] - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight * center.current[1] - el.clientHeight / 2;
  }, [zoom]);

  return (
    <>
      <div
        ref={viewport}
        className={styles.drawingViewport}
        role="region"
        aria-label={title}
        tabIndex={0}
      >
        <Drawing source={source} title={title} streaming={false} zoom={zoom} />
      </div>
      <div className={styles.drawingControls}>
        <IconButton
          aria-label={t({ en: 'Zoom out', zh: '缩小' })}
          disabled={zoom <= 1}
          onClick={() => resize(zoom - 0.5)}
        >
          <ZoomOutIcon />
        </IconButton>
        <Button
          variant="subtle"
          title={t({ en: 'Fit to screen', zh: '适应屏幕' })}
          aria-label={t({ en: 'Fit to screen', zh: '适应屏幕' })}
          onClick={() => resize(1)}
        >
          {zoom * 100}%
        </Button>
        <IconButton
          aria-label={t({ en: 'Zoom in', zh: '放大' })}
          disabled={zoom >= 4}
          onClick={() => resize(zoom + 0.5)}
        >
          <ZoomInIcon />
        </IconButton>
      </div>
    </>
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
  const [expanded, setExpanded] = useState(false);
  const name = title || t({ en: 'Diagram', zh: '示意图' });
  if (!/<svg\b[^>]*>/i.test(source) && streaming) return <PendingFigure />;
  const captionNode =
    caption && caption !== name ? (
      typeof caption === 'string' ? (
        <RichText text={caption} />
      ) : (
        caption
      )
    ) : undefined;
  return (
    <div className={styles.liveFigure}>
      <FigureCard title={showTitle ? name : undefined} label={name} caption={captionNode}>
        <div className={styles.drawingFrame}>
          <Drawing
            source={source}
            title={description || name}
            streaming={streaming}
            onExpand={streaming ? undefined : () => setExpanded(true)}
          />
        </div>
      </FigureCard>
      <Modal
        opened={expanded}
        onClose={() => setExpanded(false)}
        size="min(76rem, 96vw)"
        title={<RichText inline text={name} />}
        xOffset="0.5rem"
        yOffset="0.5rem"
        padding="sm"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <DrawingViewer source={source} title={description || name} />
      </Modal>
    </div>
  );
});
