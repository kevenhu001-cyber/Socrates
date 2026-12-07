/** React and HTML share these local glyphs. SDK paths use their native grid,
 * inherit the text color, and must not be stroked a second time. */
import { OPENAI_GLYPHS, isOpenAIGlyph, getGlyphViewBox } from './openaiGlyphs.generated';
import { renderFilledGlyph, shapeMarkup, type IconShape } from './iconShape';

export { isOpenAIGlyph } from './openaiGlyphs.generated';
export type { IconShape, ShapeTag } from './iconShape';
export const INTERFACE_ICON_STROKE = 1.5;

const path = (d: string, attrs: Record<string, string | number> = {}): IconShape => [
  'path',
  { d, ...attrs },
];
const circle = (cx: number, cy: number, r: number): IconShape => ['circle', { cx, cy, r }];

const GLYPHS = {
  composerImageArtwork: [
    [
      'rect',
      {
        x: 2,
        y: 2,
        width: 20,
        height: 20,
        rx: 5,
        fill: 'var(--ui-composer-tool-image-sky, currentColor)',
        stroke: 'none',
      },
    ],
    [
      'circle',
      { cx: 16, cy: 8, r: 2.1, fill: 'var(--ui-composer-tool-image-sun, Canvas)', stroke: 'none' },
    ],
    path(
      'M3 16.5 7.8 11a1.4 1.4 0 0 1 2.1 0l3.7 4.4 2.1-2.1a1.4 1.4 0 0 1 2 0L21 17v.5a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 17.5Z',
      {
        fill: 'var(--ui-composer-tool-image-ground, Canvas)',
        stroke: 'none',
      },
    ),
  ],
  // No equivalent bulleted list or activity spinner in the SDK.
  list: [path('M4 6h3M4 12h3M4 18h3'), path('M10 6h10M10 12h10M10 18h10')],
  activitySpinner: [
    path(
      'M12 2v4m0 12v4M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48 2.83 2.83M4.93 19.07l2.83-2.83m8.48-8.48 2.83-2.83',
    ),
  ],
  wechat: [
    path(
      'M10 5.5C6.4 5.5 3.5 7.9 3.5 10.8c0 1.6.8 3 2.1 4l-.6 2.2 2.5-1.2c.8.3 1.6.4 2.5.4 3.6 0 6.5-2.4 6.5-5.4S13.6 5.5 10 5.5Z',
    ),
    circle(8, 10, 0.9),
    circle(12, 10, 0.9),
    path(
      'M16 11.5c-2.8 0-5 1.8-5 4 0 1.2.6 2.3 1.6 3l-.5 1.7 1.9-.9c.6.2 1.3.3 2 .3 2.8 0 5-1.8 5-4s-2.2-4.1-5-4.1Z',
    ),
    circle(14.5, 15, 0.8),
    circle(17.5, 15, 0.8),
  ],
  ...OPENAI_GLYPHS,
} satisfies Record<string, readonly IconShape[]>;

export type InterfaceIconName = keyof typeof GLYPHS;

export function getInterfaceIconViewBox(name: InterfaceIconName): string {
  return getGlyphViewBox(name);
}

export function getInterfaceIconShapes(name: InterfaceIconName): readonly IconShape[] {
  return Object.prototype.hasOwnProperty.call(GLYPHS, name) ? GLYPHS[name] : [];
}

export function interfaceIconInnerHtml(name: InterfaceIconName): string {
  return shapeMarkup(getInterfaceIconShapes(name));
}

export function interfaceIcon(name: InterfaceIconName, size?: number): string {
  if (isOpenAIGlyph(name))
    return renderFilledGlyph(OPENAI_GLYPHS[name], getGlyphViewBox(name), size);
  const body = interfaceIconInnerHtml(name);
  if (!body) return '';
  const dimensions = size === undefined ? '' : ` width="${size}" height="${size}"`;
  const paint = `fill="none" stroke="currentColor" stroke-width="${INTERFACE_ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg viewBox="${getInterfaceIconViewBox(name)}"${dimensions} ${paint} aria-hidden="true" focusable="false">${body}</svg>`;
}
