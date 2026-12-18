import type { Nodes } from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import { mathOptions, mathText } from '../../../lib/mathText';
/**
 * Typeset math inside renderer-owned SVG labels.
 *
 * ECharts, mermaid and the geometry pass all receive labels as plain strings,
 * so a stored spec whose series name is `$|Z_R| = R$` would otherwise show the
 * TeX source. After each render this pass measures a label, hides the original
 * glyphs and lays a KaTeX `foreignObject` over the same box: the engine keeps
 * owning layout and hit-testing, and the overlay follows zoom and resize
 * because it lives in SVG coordinates.
 *
 * Ported from `frontend/src/render/visualizationMath.ts`; the lazy KaTeX
 * loader is gone because the chat bundle already ships KaTeX.
 */
import katex from 'katex';
/* The overlay markup is only meaningful with KaTeX's own metrics stylesheet.
   It used to ride on Markdown's global import; that import is lazy now, so
   the viz path declares the dependency itself — Vite dedupes the CSS across
   the two async chunks. */
import 'katex/dist/katex.min.css';
import { MATH_LABEL_TRIGGER, mathLabelSource } from '../../../lib/latex';

const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';

const SKIP_HTML = 'svg, .katex, [data-viz-math], script, style, textarea, pre, code, option';
/* Mermaid keeps every node and edge label in a <foreignObject>, which the
   `svg` exclusion above would otherwise skip, so those are checked against the
   text-only exclusions instead. */
const SKIP_FOREIGN = '.katex, [data-viz-math], script, style, textarea, pre, code, option';

const labelParser = unified().use(remarkParse).use(remarkMath).use(remarkGfm);

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      (
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<
          string,
          string
        >
      )[char],
  );
}

// Renderer labels are inline. Allow only text formatting from the Markdown
// tree, never model-supplied markup, links, styles or image requests. Opaque
// frames use native MathML because they cannot load the host CSS or fonts.
export function labelMathHtml(
  value: string,
  output: 'htmlAndMathml' | 'mathml' = 'htmlAndMathml',
): string | null {
  if (!MATH_LABEL_TRIGGER.test(value) || value.length > 8_000) return null;
  const source = mathText(mathLabelSource(value) ?? value);
  let formatted = false;
  const render = (node: Nodes): string => {
    switch (node.type) {
      case 'inlineMath':
      case 'math':
        try {
          const math = katex.renderToString(node.value, {
            ...mathOptions(),
            strict: 'ignore',
            output,
          });
          formatted = true;
          return math;
        } catch {
          return escapeHtml(node.value);
        }
      case 'strong':
      case 'emphasis':
      case 'delete': {
        formatted = true;
        const tag = { strong: 'strong', emphasis: 'em', delete: 'del' }[node.type];
        return '<' + tag + '>' + node.children.map(render).join('') + '</' + tag + '>';
      }
      case 'inlineCode':
        formatted = true;
        return '<code>' + escapeHtml(node.value) + '</code>';
      case 'break':
        return ' ';
      case 'image':
        return escapeHtml(node.alt ?? '');
      default:
        if ('children' in node)
          return node.children.map(render).join(node.type === 'root' ? ' ' : '');
        return 'value' in node ? escapeHtml(node.value) : '';
    }
  };
  const result = render(labelParser.parse(source));
  return formatted ? result : null;
}

function skipsText(element: Element | null): boolean {
  if (!element) return false;
  return element.closest(element.closest('foreignObject') ? SKIP_FOREIGN : SKIP_HTML) !== null;
}

type Typeset = (source: string) => string | null;

function elementFor(node: Node): Element | null {
  return node.nodeType === 1 ? (node as Element) : node.parentElement;
}

function attributeChangesText(record: MutationRecord, element: Element | null): boolean {
  if (record.attributeName === 'transform' && !element?.closest('text')) return false;
  return !!(element?.closest('text') || element?.querySelector('text'));
}

function typesetSvgText(
  text: SVGTextElement,
  labels: Map<SVGTextElement, SVGForeignObjectElement>,
  render: Typeset,
): void {
  const source = (text.textContent || '').trim();
  const html = render(source);
  if (!html) return;
  let box: DOMRect | SVGRect | null = null;
  try {
    box = text.getBBox();
  } catch {
    /* empty-catch: intentional — getBBox throws in headless or detached SVG contexts */
  }
  if (!box || !box.width || !box.height) return;
  const style = text.ownerDocument.defaultView!.getComputedStyle(text);
  const overlay = text.ownerDocument.createElementNS(SVG, 'foreignObject');
  /* The box only anchors the overlay: content is nowrap and may overflow it.
     Sizing it from the label's own font (not a fixed 80 user units) keeps the
     overlay correct in drawings whose viewBox is far from pixel-sized, such as
     the unit-scale geometry pass. */
  const fontSize = parseFloat(style.fontSize) || 12;
  const width = Math.max(box.width, fontSize * 4);
  const height = Math.max(box.height, fontSize * 2);
  const anchor = style.textAnchor || text.getAttribute('text-anchor');
  const alignment = anchor === 'end' ? 1 : anchor === 'middle' ? 0.5 : 0;
  overlay.setAttribute('x', String(box.x + (box.width - width) * alignment));
  overlay.setAttribute('y', String(box.y + box.height / 2 - height / 2));
  overlay.setAttribute('width', String(width));
  overlay.setAttribute('height', String(height));
  if (text.hasAttribute('transform'))
    overlay.setAttribute('transform', text.getAttribute('transform')!);
  overlay.style.pointerEvents = 'none';
  overlay.style.overflow = 'visible';
  overlay.setAttribute('data-viz-math', '');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.setAttribute('data-viz-source-opacity', text.style.opacity);
  const content = text.ownerDocument.createElementNS(HTML, 'div');
  content.style.cssText = 'display:flex;align-items:center;height:100%;white-space:nowrap;';
  content.style.justifyContent = alignment === 1 ? 'flex-end' : alignment ? 'center' : 'flex-start';
  content.style.color = style.fill;
  /* Lay the formula out at a normal CSS size and scale it into the label's
     user units: a 0.09px font (unit-scale geometry viewBox) collapses KaTeX's
     em-based layout to zero width. The origin keeps the anchored edge fixed. */
  content.style.fontSize = '16px';
  content.style.transformOrigin =
    alignment === 1 ? 'right center' : alignment ? 'center' : 'left center';
  content.style.transform = `scale(${fontSize / 16})`;
  const line = text.ownerDocument.createElementNS(HTML, 'span');
  // dom-html: vendor — escaped inline Markdown and KaTeX output only.
  line.innerHTML = html;
  content.append(line);
  overlay.append(content);
  text.after(overlay);
  text.style.opacity = '0';
  labels.set(text, overlay);
}

function typesetTextLeaves(host: Node, render: Typeset): void {
  const walker = host.ownerDocument!.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const leaves: Text[] = [];
  let leaf: Text | null;
  if (host.nodeType === 3) leaves.push(host as Text);
  while ((leaf = walker.nextNode() as Text | null)) {
    if (skipsText(leaf.parentElement)) continue;
    if (MATH_LABEL_TRIGGER.test(leaf.data)) leaves.push(leaf);
  }
  for (const item of leaves) {
    if (skipsText(item.parentElement) || !MATH_LABEL_TRIGGER.test(item.data)) continue;
    const html = render(item.data);
    if (!html) continue;
    const span = host.ownerDocument!.createElement('span');
    span.dataset.vizMath = '';
    // dom-html: vendor — same KaTeX output, injected as a leaf span
    span.innerHTML = html;
    item.replaceWith(span);
  }
}

function collectSvgTexts(roots: Node[], texts: Set<SVGTextElement>) {
  for (const root of roots) {
    const element = elementFor(root);
    const label = element?.closest<SVGTextElement>('text');
    if (label?.namespaceURI === SVG) texts.add(label);
    if (root.nodeType === 1) {
      for (const text of (root as Element).querySelectorAll<SVGTextElement>('text'))
        if (text.namespaceURI === SVG) texts.add(text);
    }
  }
}

// Bare textbook labels are common in generated SVGs. Keep the inference local
// to drawings so numbers, prices, chart categories and filenames stay literal.
export function drawingLabelHtml(source: string) {
  if (/[\x60$]|\\[([]|\*\*|__/.test(source)) return labelMathHtml(source);
  const value = source.trim();
  const formula =
    /^(?:d[xyzStArθφ](?:\s*d[xyzStArθφ])*|[α-ωΑ-Ω]|[A-Za-z][₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/u.test(value) ||
    (/[=≈∝∫∂∇√]|[_^].*[_^]/u.test(value) &&
      /[a-zA-Zα-ωΑ-Ω]/u.test(value) &&
      !/[^\dA-Za-zα-ωΑ-Ω\s=±+−*/.,:(){}^_\\∫∂∇√≈∝·×π²³₀-₉-]|[A-Za-z]{4,}/u.test(value));
  if (!formula) {
    const mixed = value.replace(
      /([A-Za-z])([₀-₉]+)/gu,
      (_, base, digits: string) => base + '_{' + digits.normalize('NFKC') + '}',
    );
    return labelMathHtml(mixed);
  }
  const tex = value
    .replace(/[₀-₉]+/gu, (s) => '_{' + s.normalize('NFKC') + '}')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu, (s) => '^{' + s.normalize('NFKC') + '}')
    .replace(/√\(([^()]+)\)/gu, '\\sqrt{$1}')
    .replace(/(?<![a-zA-Z\\])(sin|cos|tan|log|ln)\b/g, '\\$1 ')
    .replace(/\s*·\s*/gu, '\\cdot ')
    .replace(/(d[xyzStArθφ])\s*(?=d[xyzStArθφ])/gu, '$1\\,');
  return labelMathHtml('$' + tex + '$');
}

function luminance(color: string) {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  if (!rgb) return undefined;
  const linear = (channel: string) => {
    const v = Number(channel) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb[1]!) + 0.7152 * linear(rgb[2]!) + 0.0722 * linear(rgb[3]!);
}

// Measure after the SVG has been fitted. A 16-unit label on a 540-unit
// drawing can be smaller than 10 CSS pixels on a phone.
function fitDrawingLabels(svg: SVGSVGElement, dark: boolean) {
  const win = svg.ownerDocument.defaultView!;
  const frame = win.frameElement;
  if (!frame) return;
  const canvas = win.getComputedStyle(svg);
  const panel = frame.closest('[data-figure-kind]') ?? frame.parentElement;
  const canvasLight =
    luminance(canvas.backgroundColor) ??
    (panel && luminance(getComputedStyle(panel).backgroundColor)) ??
    (dark ? 0.015 : 1);
  const bounds = svg.getBoundingClientRect();
  const labels = Array.from(svg.querySelectorAll('text'), (text) => {
    const style = win.getComputedStyle(text);
    const matrix = text.getScreenCTM();
    const scale = matrix ? Math.hypot(matrix.c, matrix.d) : 0;
    const size = parseFloat(style.fontSize);
    const box = text.getBoundingClientRect();
    const anchor = style.textAnchor;
    const room =
      anchor === 'end'
        ? box.right - bounds.left
        : anchor === 'middle'
          ? Math.min(box.right - bounds.left, bounds.right - box.left) * 2 - box.width
          : bounds.right - box.left;
    // Respect a solid label backing, such as white circuit boxes on dark
    // canvas. Skip translucent paths and grids whose colour is blended.
    const backing = svg.ownerDocument
      .elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      .find(
        (el) =>
          el.localName === 'rect' &&
          !!(text.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING),
      );
    const backingStyle = backing && win.getComputedStyle(backing);
    const background =
      (backingStyle?.fillOpacity === '1' && backingStyle.opacity === '1'
        ? luminance(backingStyle.fill)
        : undefined) ?? canvasLight;
    const ink = luminance(style.fill);
    const contrast =
      ink === undefined
        ? Infinity
        : (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05);
    return { text, contrast, size, scale, room, width: box.width, background };
  });
  for (const { text, contrast, size, scale, room, width, background } of labels) {
    if (text.nextElementSibling?.hasAttribute('data-viz-math')) continue;
    if (contrast < 4.5) {
      const useTheme = background < 0.179 === dark;
      text.style.setProperty(
        'fill',
        useTheme ? 'var(--viz-ink)' : 'var(--drawing-paper)',
        'important',
      );
    }
    if (scale && width && room > 2) {
      const fitted = Math.min(Math.max(size, 14 / scale), 22 / scale, (size * (room - 2)) / width);
      if (Math.abs(fitted - size) > 0.01)
        text.style.setProperty('font-size', fitted + 'px', 'important');
    }
  }
}

// A scriptless drawing frame has no running event loop of its own.
// Typeset the already sanitized, attached nodes in the parent's paint.
export function typesetDrawing(svg: SVGSVGElement, dark: boolean) {
  fitDrawingLabels(svg, dark);
  const labels = new Map<SVGTextElement, SVGForeignObjectElement>();
  for (const text of svg.querySelectorAll('text')) {
    const next = text.nextElementSibling;
    const alreadyTypeset =
      next?.namespaceURI === SVG &&
      next.localName === 'foreignObject' &&
      next.hasAttribute('data-viz-math');
    if (!alreadyTypeset) typesetSvgText(text, labels, drawingLabelHtml);
  }
}

/** Typeset renderer-owned labels under `host` without rebuilding the plot or
 *  its state. Returns the cleanup that removes every overlay it added. */
export function installVisualizationMath(host: HTMLElement | SVGSVGElement): () => void {
  if (typeof requestAnimationFrame !== 'function') return () => undefined;
  const Observer = host.ownerDocument.defaultView!.MutationObserver;
  const labels = new Map<SVGTextElement, SVGForeignObjectElement>();
  const cache = new Map<string, string>();
  const render: Typeset = (source) => {
    const cached = cache.get(source);
    if (cached) return cached;
    const html = labelMathHtml(source);
    if (html) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(source, html);
    }
    return html;
  };
  let frame = 0;
  let disposed = false;
  let visible = true;
  // A moving path or cursor must not invalidate every formula in the chart.
  // Retain unchanged overlays and examine only changed text/subtrees.
  const dirty = new Set<Node>([host]);
  const observe = () =>
    observer.observe(host, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        'transform',
        'x',
        'y',
        'dx',
        'dy',
        'style',
        'fill',
        'font-size',
        'text-anchor',
        'class',
      ],
    });
  function pruneStaleLabels(texts: Set<SVGTextElement>) {
    for (const [text, overlay] of labels) {
      if (!host.contains(text) || texts.has(text)) {
        overlay.remove();
        text.style.removeProperty('opacity');
        labels.delete(text);
      }
    }
  }
  const paint = () => {
    frame = 0;
    if (!visible || disposed) return;
    observer.disconnect();
    const roots = [...dirty].filter((node) => host.contains(node));
    dirty.clear();
    const texts = new Set<SVGTextElement>();
    collectSvgTexts(roots, texts);
    pruneStaleLabels(texts);
    try {
      for (const text of texts) typesetSvgText(text, labels, render);
      for (const root of roots) typesetTextLeaves(root, render);
    } catch {
      /* empty-catch: intentional — a label that cannot be measured stays as the
         renderer drew it; the next mutation retries the rest of the batch. */
    }
    observe();
  };
  const schedule = () => {
    if (!disposed && visible && !frame && dirty.size) frame = requestAnimationFrame(paint);
  };
  const observer = new Observer((records) => {
    for (const record of records) {
      const element = elementFor(record.target);
      /* Our own overlays carry [data-viz-math] and KaTeX carries .katex, so
         both are inert. `foreignObject` is deliberately not excluded: that is
         where mermaid keeps its labels, and those must be typeset too. */
      if (element?.closest('.katex, [data-viz-math]')) continue;
      if (record.type === 'attributes') {
        // Ancestor transforms move labels and overlays together. Geometry and
        // colour on a text or its ancestor can affect formulas; attributes on
        // paths, circles and animated shapes cannot.
        if (attributeChangesText(record, element)) dirty.add(record.target);
      } else if (record.type === 'characterData' || element?.closest('text')) {
        dirty.add(record.target);
      } else {
        for (const node of record.addedNodes) dirty.add(node);
        if (labels.size) for (const node of record.removedNodes) dirty.add(node);
      }
    }
    schedule();
  });
  const visibility =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          ([entry]) => {
            visible = !!entry?.isIntersecting;
            if (visible) schedule();
          },
          { rootMargin: '320px' },
        )
      : null;
  visibility?.observe(host);
  observe();
  schedule();
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    visibility?.disconnect();
    for (const [text, overlay] of labels) {
      text.style.removeProperty('opacity');
      overlay.remove();
    }
    labels.clear();
    dirty.clear();
    cache.clear();
  };
}
