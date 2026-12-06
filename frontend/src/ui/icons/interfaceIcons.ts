/** Shared interface glyphs for React and the remaining string renderers.
 * 24px grid, 1.5px round strokes, generous counters and quiet rounded shells.
 * Keep brand marks and user-created SVG content outside this collection.
 */
import { OPENAI_GLYPHS, isOpenAIGlyph } from './openaiGlyphs';
import type { IconShape } from './iconShape';

export { isOpenAIGlyph } from './openaiGlyphs';
export type { IconShape, ShapeTag } from './iconShape';
export const INTERFACE_ICON_STROKE = 1.5;

const path = (d: string, attrs: Record<string, string | number> = {}): IconShape => [
  'path',
  { d, ...attrs },
];
const rect = (x: number, y: number, width: number, height: number, rx: number): IconShape => [
  'rect',
  { x, y, width, height, rx },
];
const circle = (cx: number, cy: number, r: number): IconShape => ['circle', { cx, cy, r }];

const DOCUMENT = [
  path('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'),
  path('M14 2v6h6'),
];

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
  // Socrates chrome: optical 24px grid, open counters and a consistent light
  // stroke. Brand marks and licensed SDK artwork retain their own geometry.
  chromeCompose: [
    path('M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'),
    path('m11 13 1-4L18 3l3 3-6 6-4 1Z'),
  ],
  chromeSearch: [circle(10.5, 10.5, 6.5), path('m15.3 15.3 4.7 4.7')],
  chromeFolder: [path('M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z')],
  chromeLibrary: [path('M4 5h4v14H4zM11 5h3v14h-3zM16 6l3-1 4 13-3 1z')],
  chromeClock: [circle(12, 12, 8.5), path('M12 7v5l3 2')],
  chromePanel: [rect(3.5, 4, 17, 16, 3), path('M9 4v16')],
  chromeApps: [
    rect(4, 4, 6, 6, 1.5),
    rect(14, 4, 6, 6, 1.5),
    rect(4, 14, 6, 6, 1.5),
    path('M17 14v6m-3-3h6'),
  ],
  chromeDisplay: [rect(3.5, 4.5, 17, 12, 2), path('M12 16.5v3m-4 0h8')],
  chromeSliders: [path('M4 7h4m4 0h8M4 17h8m4 0h4'), circle(10, 7, 2), circle(14, 17, 2)],
  chromeBell: [path('M5 16h14l-2-3V9a5 5 0 0 0-10 0v4l-2 3Zm5 3a2 2 0 0 0 4 0')],
  chromeSparkle: [
    path('m11 3 2.3 6.7L20 12l-6.7 2.3L11 21l-2.3-6.7L2 12l6.7-2.3L11 3Zm8-1v5m-2.5-2.5h5'),
  ],
  chromeModel: [path('m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9')],
  chromeData: [
    path(
      'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v12c0 1.7 3.6 3 8 3m-8-9c0 1.7 3.6 3 8 3m8-9v5',
    ),
    path('M16 16h5m-2.5-2.5v5'),
  ],
  chromeUser: [circle(12, 8, 3.5), path('M4.5 20v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1')],
  // Transcript actions share the chrome family's optical weight, rather
  // than applying strokes to filled SDK geometry.
  chromeCopy: [
    rect(8, 8, 12, 12, 2.5),
    path('M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2'),
  ],
  chromeCopyCheck: [
    rect(8, 8, 12, 12, 2.5),
    path('M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2m3 0 2 2 4-5'),
  ],
  chromeSpeaker: [path('M4 9h4l5-4v14l-5-4H4Zm12-1a6 6 0 0 1 0 8m3-10a9 9 0 0 1 0 12')],
  chromeThumbUp: [
    path(
      'M8 10h-4v10h4m0-10 4-7c2 0 3 1.5 2 5l-.5 2H19a2 2 0 0 1 2 2.5l-1.4 5.5a2.5 2.5 0 0 1-2.4 2H8Zm0 0v10',
    ),
  ],
  chromeThumbDown: [
    path(
      'M8 14h-4V4h4m0 10 4 7c2 0 3-1.5 2-5l-.5-2H19a2 2 0 0 0 2-2.5L19.6 6a2.5 2.5 0 0 0-2.4-2H8Zm0 0V4',
    ),
  ],
  chromeRegenerate: [
    path('M20 10a8 8 0 0 0-13.6-4.1L4 8m0-5v5h5m-5 6a8 8 0 0 0 13.6 4.1L20 16m0 5v-5h-5'),
  ],
  chromeShare: [path('M12 15V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7')],
  chromeEdit: [path('m5 15 11-11a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19l-5 1Zm9-9 4 4')],
  chromeTrash: [
    path('M4 7h16M10 7V4h4v3M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12m-8 4v6m4-6v6'),
  ],
  // Two-line conversation menu from the supplied phone reference.
  menuCompact: [path('M4 8h16'), path('M4 16h11')],
  audioWaves: [path('M4 10v4m5-10v16m5-13v10m5-8v6')],
  appsGrid: [circle(7, 7, 3), circle(17, 7, 3), circle(7, 17, 3), circle(17, 17, 3)],
  // Phone drawer rail home (2026-11-29 reference): pitched roof, rounded base.
  home: [
    path(
      'M4.5 10.2 12 4l7.5 6.2V19a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5.5h-5v5.5H6A1.5 1.5 0 0 1 4.5 19Z',
    ),
  ],
  knowledge: [
    circle(6, 6, 2.5),
    circle(18, 8, 2.5),
    circle(11, 18, 2.5),
    path('m8.5 6.4 7 1.2M7.2 8.3l2.8 7.4M16.5 10l-4 6'),
  ],
  bookmark: [path('M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z')],
  list: [path('M4 6h3M4 12h3M4 18h3'), path('M10 6h10M10 12h10M10 18h10')],
  grid: [
    rect(4, 4, 7, 7, 1.5),
    rect(13, 4, 7, 7, 1.5),
    rect(4, 13, 7, 7, 1.5),
    rect(13, 13, 7, 7, 1.5),
  ],
  calendar: [rect(4, 5.5, 16, 14.5, 2.5), path('M8 3.5v4M16 3.5v4M4 10h16')],
  play: [path('M9 5.5 19 12 9 18.5Z')],
  pause: [path('M9 5.5v13M15 5.5v13')],
  compass: [circle(12, 12, 8.5), path('m15.9 8.1-2.2 5.6-5.6 2.2 2.2-5.6 5.6-2.2Z')],
  analyze: [path('M5 19.5v-6M12 19.5v-15M19 19.5v-10')],
  arrowUp: [path('M12 19V5M5 12l7-7 7 7')],
  arrowDown: [path('M12 5v14M5 12l7 7 7-7')],
  check: [path('m5 12 5 5L20 7')],
  activitySpinner: [
    path(
      'M12 2v4m0 12v4M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48 2.83 2.83M4.93 19.07l2.83-2.83m8.48-8.48 2.83-2.83',
    ),
  ],
  branch: [path('M6 4v11.5M18 8.5A9.5 9.5 0 0 1 8.5 18'), circle(6, 18, 2.5), circle(18, 6, 2.5)],
  bulb: [
    path('M9 16c0-1.5-.8-2.5-1.8-3.5a6 6 0 1 1 9.6 0C15.8 13.5 15 14.5 15 16M9 17h6M10 20.5h4'),
  ],
  document: DOCUMENT,
  read: [...DOCUMENT, path('M8.5 13.5h7M8.5 17h4')],
  code: [path('m8 8-4 4 4 4m8-8 4 4-4 4M14 5l-4 14')],
  agent: [
    rect(4, 7, 16, 13, 5),
    path('M12 7V3.5M2 13.5h2M20 13.5h2'),
    path('M8.5 11.5v2M15.5 11.5v2'),
    path('M9 16h6'),
  ],
  upload: [rect(4, 4, 16, 16, 3), path('M12 16V8m-3.5 3.5 3.5-3.5 3.5 3.5')],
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
  plug: [
    path(
      'm19 5-3-3m-6 6L7.5 5.5M12 12l2.5 2.5M6 18l3-3m-1-4 5.5-5.5a2.5 2.5 0 0 1 3.5 3.5L8.5 14a2.5 2.5 0 0 1-3.5-3.5Z',
    ),
  ],
  ...OPENAI_GLYPHS,
} satisfies Record<string, readonly IconShape[]>;

export type InterfaceIconName = keyof typeof GLYPHS;

export function getInterfaceIconViewBox(name: InterfaceIconName): string {
  // The Apps SDK Folder glyph is authored on a 20px grid.
  return name === 'folder' ? '0 0 20 20' : '0 0 24 24';
}

export function getInterfaceIconShapes(name: InterfaceIconName): readonly IconShape[] {
  const shapes = Object.prototype.hasOwnProperty.call(GLYPHS, name) ? GLYPHS[name] : [];
  return name.startsWith('chrome')
    ? shapes.map(([tag, attrs]) => [tag, { ...attrs, vectorEffect: 'non-scaling-stroke' }])
    : shapes;
}

/** Only the static, trusted shape attributes above are serialized. */
export function interfaceIconInnerHtml(name: InterfaceIconName): string {
  return getInterfaceIconShapes(name)
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([key, value]) => {
          const attribute =
            key === 'fillRule'
              ? 'fill-rule'
              : key === 'clipRule'
                ? 'clip-rule'
                : key === 'vectorEffect'
                  ? 'vector-effect'
                  : key;
          return `${attribute}="${value}"`;
        })
        .join(' ');
      return `<${tag} ${attributes}/>`;
    })
    .join('');
}

export function interfaceIcon(name: InterfaceIconName, size?: number): string {
  const body = interfaceIconInnerHtml(name);
  if (!body) return '';
  const dimensions = size === undefined ? '' : ` width="${size}" height="${size}"`;
  const paint = isOpenAIGlyph(name)
    ? 'fill="currentColor" stroke="none" data-icon-source="openai-apps-sdk"'
    : `fill="none" stroke="currentColor" stroke-width="${INTERFACE_ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg viewBox="${getInterfaceIconViewBox(name)}"${dimensions} ${paint} aria-hidden="true" focusable="false">${body}</svg>`;
}
