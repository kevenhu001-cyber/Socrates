/// <reference lib="dom" />

import { JSDOM } from 'jsdom';

const { DOMParser: XmlDomParser, XMLSerializer } = new JSDOM('').window;
const parser: DOMParser = new XmlDomParser();

export function declaredIconUrls(html: string, page: URL): string[] {
  // Inert HTML parsing: do not run scripts, fetch resources or honor an external base URL.
  const document = parser.parseFromString(html, 'text/html');
  const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel][href]'));
  const base = document.head.querySelector('base[href]')?.getAttribute('href');
  let relativeTo = page;
  if (base) {
    const candidate = resolveUrl(base, page);
    if (candidate?.origin === page.origin) relativeTo = candidate;
  }
  const candidates = new Set<string>();
  // Prefer actual icon declarations over larger touch icons and never use a stylesheet,
  // mask-icon, manifest or other arbitrary link tags as a fetch list.
  for (const relation of ['icon', 'apple-touch-icon', 'apple-touch-icon-precomposed']) {
    for (const link of links) {
      if (!link.rel.toLowerCase().split(/\s+/).includes(relation)) continue;
      const href = link.getAttribute('href')?.trim();
      const url = href && resolveUrl(href, relativeTo);
      if (url && /^https?:$/.test(url.protocol)) candidates.add(url.href);
      if (candidates.size === 6) return [...candidates];
    }
  }
  return [...candidates];
}

function resolveUrl(value: string, base: URL): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const shapes = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
]);
const groups = new Set([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'clipPath',
  'mask',
  'linearGradient',
  'radialGradient',
  'stop',
]);
const attributes = new Set(
  `
  id viewBox width height preserveAspectRatio x y x1 x2 y1 y2 cx cy r rx ry fx fy fr d points
  transform fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin
  stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity vector-effect
  clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits gradientUnits gradientTransform
  spreadMethod offset stop-color stop-opacity font-size font-weight text-anchor dominant-baseline
`
    .trim()
    .split(/\s+/),
);
const paints = new Set(['fill', 'stroke', 'clip-path', 'mask', 'stop-color']);
const safePaint = /^(?:url\(#[\w.:-]+\)|#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d\s,%./+-]+\))$/i;

export function safeSvgIcon(bytes: Buffer): Buffer | null {
  const text = bytes.toString('utf8');
  // Quick linear prefilter only. The XML parser below decides what the root is.
  if (!/<svg(?:\s|>)/.test(text) || /<!DOCTYPE|<!ENTITY/i.test(text)) return null;
  const document = parser.parseFromString(text, 'image/svg+xml');
  const root = document.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== SVG_NS) return null;
  let shapeCount = 0;
  let count = 0;
  // Re-serialize only the inert SVG subtree; XML processing instructions are
  // deliberately not copied. No style, events, scripts, animations or external references.
  for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
    if (++count > 1024) return null;
    if (
      element.namespaceURI !== SVG_NS ||
      (!groups.has(element.localName) && !shapes.has(element.localName))
    ) {
      element.remove();
      continue;
    }
    if (
      shapes.has(element.localName) &&
      root.contains(element) &&
      !element.closest('defs, clipPath, mask, title, desc')
    )
      shapeCount++;
    for (const attribute of Array.from(element.attributes)) {
      if (element === root && attribute.name === 'xmlns' && attribute.value === SVG_NS) continue;
      if (
        attribute.namespaceURI ||
        !attributes.has(attribute.name) ||
        (paints.has(attribute.name) && !safePaint.test(attribute.value.trim()))
      ) {
        element.removeAttributeNode(attribute);
      }
    }
  }
  if (!shapeCount) return null;
  const instructions = document.createTreeWalker(root, 64); // SHOW_PROCESSING_INSTRUCTION
  const toRemove: Node[] = [];
  for (let node = instructions.nextNode(); node; node = instructions.nextNode())
    toRemove.push(node);
  for (const node of toRemove) node.parentNode?.removeChild(node);
  return Buffer.from(new XMLSerializer().serializeToString(root));
}
