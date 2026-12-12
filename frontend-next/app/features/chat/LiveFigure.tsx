import { PendingFigure } from './PendingFigure';
import { memo, useEffect, useRef, useState } from 'react';
import { Modal, useComputedColorScheme } from '@mantine/core';
import DOMPurify from 'dompurify';
import katexStyles from 'katex/dist/katex.min.css?inline';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { typesetDrawing } from './viz/typesetMath';
import styles from './chat.module.css';

// Only the parent can write this document. Scripts, navigation and remote
// resources remain disabled even during the very first incomplete frame.
const shell = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src \'self\' data:; img-src data:; base-uri \'none\'; form-action \'none\'"><body><main></main>';
const css = 'body{margin:0;font-family:system-ui,sans-serif;color:var(--viz-ink)}main>svg{display:block;width:100%;height:auto;max-height:100vh;overflow:hidden}main>svg:not([fill]){fill:currentColor}';
function artwork(source: string) {
  const fragment = DOMPurify.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
    FORBID_TAGS: ['a', 'foreignObject', 'script', 'animate', 'set', 'animateTransform', 'animateMotion'],
    RETURN_DOM_FRAGMENT: true,
  });
  const svg = fragment?.querySelector('svg');
  if (!svg) return null;
  for (const element of svg.querySelectorAll('[href], [xlink\\:href]')) {
    const link = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '';
    if (!link.startsWith('#') && !(element.localName === 'image' && /^data:image\/(png|jpeg|webp|gif);/i.test(link))) element.remove();
  }
  if (!svg.hasAttribute('viewBox')) {
    const w = parseFloat(svg.getAttribute('width') || '') || 640;
    const h = parseFloat(svg.getAttribute('height') || '') || 360;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  }
  return svg;
}

function Drawing({ source, title, streaming }: { source: string; title: string; streaming: boolean }) {
  const dark = useComputedColorScheme('light') === 'dark';
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [failed, setFailed] = useState(false);
  const previous = useRef('');
  useEffect(() => {
    if (!host) return;
    const root = host.ownerDocument.documentElement;
    root.style.cssText = dark
      ? '--viz-ink:#ececec;--viz-muted:#bbb;--viz-line:#666;--viz-accent:#73baff;--viz-accent-soft:#21415f'
      : '--viz-ink:#212121;--viz-muted:#666;--viz-line:#aaa;--viz-accent:#246ac5;--viz-accent-soft:#dbeafe';
    root.style.colorScheme = dark ? 'dark' : 'light';
    const frame = host.ownerDocument.defaultView?.frameElement;
    root.style.backgroundColor = frame ? getComputedStyle(frame).backgroundColor : 'transparent';
    previous.current = '';
  }, [host, dark]);
  useEffect(() => {
    if (!host) return;
    const frame = requestAnimationFrame(() => {
      const end = streaming ? source.lastIndexOf('>') + 1 : source.length;
      const complete = source.slice(0, end);
      if (!complete || (streaming && complete === previous.current && host.firstChild)) return;
      const svg = artwork(complete);
      if (!svg) { setFailed(!streaming); return; }
      setFailed(false);
      previous.current = complete;
      const box = svg.viewBox.baseVal;
      if (box.width > 0 && box.height > 0) setRatio(box.width / box.height);
      // Preserve finished layers on append-only snapshots. Never move
      // untrusted nodes from the source string into the parent document.
      const current = host.querySelector('svg');
      if (streaming && current && current.cloneNode(false).isEqualNode(svg.cloneNode(false))) {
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
  }, [host, source, streaming, dark]);
  if (failed) return <pre className={styles.vizFallback}>{source}</pre>;
  return <iframe className={styles.drawing} style={{ aspectRatio: ratio }} title={title}
    sandbox="allow-same-origin" srcDoc={shell} onLoad={(event) => {
      const doc = event.currentTarget.contentDocument;
      const main = doc?.querySelector('main');
      if (!doc || !main) return;
      const style = doc.createElement('style');
      style.textContent = katexStyles + css;
      doc.head.append(style);
      setHost(main);
    }} />;
}

export default memo(function LiveFigure({ source, title, streaming = false }: {
  source: string; title?: string; streaming?: boolean;
}) {
  const t = useLanguage();
  const [expanded, expand] = useState(false);
  const [raw, showRaw] = useState(false);
  const { copy, status } = useCopyFeedback();
  const name = title || t({ en: 'Diagram', zh: '示意图' });
  if (!/<svg\b[^>]*>/i.test(source) && streaming) return <PendingFigure />;
  return <div className={styles.inlineFigure}>
    {raw ? <pre className={styles.vizFallback}>{source}</pre> : <Drawing source={source} title={name} streaming={streaming} />}
    {!streaming && <div className={styles.figureActions}>
      <button onClick={() => showRaw(!raw)}>{raw ? t({ en: 'Preview', zh: '预览' }) : 'SVG'}</button>
      <button onClick={() => void copy(source)}>{status === 'copied' ? '✓' : t({ en: 'Copy', zh: '复制' })}</button>
      <button onClick={() => expand(true)}>{t({ en: 'Expand', zh: '展开' })}</button>
    </div>}
    <Modal opened={expanded} onClose={() => expand(false)} title={name} size="95vw" centered>
      <Drawing source={source} title={name} streaming={false} />
    </Modal>
  </div>;
});
