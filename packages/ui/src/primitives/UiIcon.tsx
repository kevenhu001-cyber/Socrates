/**
 * RN-7 line icons for the shared shell (home shortcuts, composer, top bar,
 * sidebar).
 *
 * The package stays DOM-free and does not depend on an SVG library: each
 * glyph is plain geometry data (24px viewBox, outline only), and the host
 * hands in the renderer through `UiThemeProvider`. The web shell draws an
 * inline `<svg>`; a native client can draw the same data with
 * react-native-svg. Every glyph is rendered with ONE line weight
 * (`UI_ICON_STROKE`, a non-scaling 1.5px on the web), so icons from
 * different sources never mix 1.6 / 1.75 / 2 / 2.2 strokes again.
 * Softened geometric corners use actual arcs; round caps/joins alone do not
 * make a sharp centerline feel round. Keep each contour single-stroked.
 *
 * Shape tuples: p=path, c=circle(cx,cy,r), r=rect(x,y,w,h,rx), l=line.
 * Dots are drawn as tiny stroked circles (the ⋯ of More), never zero-length paths.
 */
import type { ComponentType } from 'react';
import { useUiTheme } from './theme';

export type UiGlyphShape =
  | readonly ['p', string]
  | readonly ['c', number, number, number]
  | readonly ['r', number, number, number, number, number]
  | readonly ['l', number, number, number, number];

export const UI_ICON_STROKE = 1.5;

export const UI_GLYPHS = {
  plus: [['p', 'M12 5v14M5 12h14']],
  minus: [['p', 'M5 12h14']],
  close: [['p', 'M18 6 6 18M6 6l12 12']],
  paperclip: [
    [
      'p',
      'm21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48',
    ],
  ],
  image: [
    ['r', 3, 3, 18, 18, 3.5],
    ['c', 8.5, 8.5, 1.5],
    ['p', 'M21 15.5l-4-4a1.5 1.5 0 0 0-2.1 0L5.5 21'],
  ],
  pen: [
    [
      'p',
      'M16.75 3.5a2.65 2.65 0 0 1 3.75 3.75L7.55 20.2a2.2 2.2 0 0 1-1.05.58l-2.45.65a.85.85 0 0 1-1.04-1.04l.65-2.45a2.2 2.2 0 0 1 .58-1.05Z',
    ],
    ['p', 'm14.5 5.75 3.75 3.75'],
  ],
  globe: [
    ['c', 12, 12, 9],
    ['p', 'M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18'],
  ],
  mic: [
    ['r', 9, 2.5, 6, 11, 3],
    ['p', 'M5 10v1a7 7 0 0 0 14 0v-1M12 18.5v3.5M8 22h8'],
  ],
  'arrow-up': [['p', 'M12 19V5.32M5 11.5l5.6-5.6a2 2 0 0 1 2.8 0l5.6 5.6']],
  stop: [['r', 6, 6, 12, 12, 2.5]],
  /* Voice disc glyph: five rounded bars, tallest in the middle. */
  waveform: [['p', 'M4 10.5v3M8 8v8M12 5v14M16 8v8M20 10.5v3']],
  'chevron-down': [['p', 'M6 9l4.8 4.8a1.7 1.7 0 0 0 2.4 0L18 9']],
  'chevron-right': [['p', 'M9 6l4.8 4.8a1.7 1.7 0 0 1 0 2.4L9 18']],
  search: [
    ['c', 11, 11, 7],
    ['p', 'm21 21-4.35-4.35'],
  ],
  'new-chat': [
    ['p', 'M12 3H6.5A3.5 3.5 0 0 0 3 6.5v11A3.5 3.5 0 0 0 6.5 21h11a3.5 3.5 0 0 0 3.5-3.5V12'],
    [
      'p',
      'M17.5 3.5a2.12 2.12 0 0 1 3 3l-8.35 8.35a2 2 0 0 1-.9.5l-2.15.58a.8.8 0 0 1-.98-.98l.58-2.15a2 2 0 0 1 .5-.9Z',
    ],
  ],
  panel: [
    ['r', 3, 3, 18, 18, 4],
    ['p', 'M9 3v18'],
  ],
  share: [
    ['p', 'M4 12v5.5A3.5 3.5 0 0 0 7.5 21h9a3.5 3.5 0 0 0 3.5-3.5V12'],
    ['p', 'M8 6l2.8-2.8a1.7 1.7 0 0 1 2.4 0L16 6M12 3v12'],
  ],
  sliders: [
    ['p', 'M3 8h8M15 8h6M3 16h4M11 16h10'],
    ['c', 13, 8, 2],
    ['c', 9, 16, 2],
  ],
  sparkle: [
    [
      'p',
      'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z',
    ],
  ],
  /* RN-7 sidebar navigation. Same geometry as the web interface set; More
     is the reference ⋯ (three round dots). */
  compose: [
    ['p', 'M12 3H6.5A3.5 3.5 0 0 0 3 6.5v11A3.5 3.5 0 0 0 6.5 21h11a3.5 3.5 0 0 0 3.5-3.5V12'],
    [
      'p',
      'M17.5 3.5a2.12 2.12 0 0 1 3 3l-8.35 8.35a2 2 0 0 1-.9.5l-2.15.58a.8.8 0 0 1-.98-.98l.58-2.15a2 2 0 0 1 .5-.9Z',
    ],
  ],
  library: [
    ['p', 'm16 6 4 14'],
    ['p', 'M12 6v14'],
    ['p', 'M8 8v12'],
    ['p', 'M4 4v16'],
  ],
  folder: [
    [
      'p',
      'M18.75 20.5a3.25 3.25 0 0 0 3.25-3.25v-7A3.25 3.25 0 0 0 18.75 7h-5.2a3 3 0 0 1-2.4-1.2l-.9-1.2A3 3 0 0 0 7.85 3.4h-2.6A3.25 3.25 0 0 0 2 6.65v10.6a3.25 3.25 0 0 0 3.25 3.25Z',
    ],
  ],
  clock: [
    ['c', 12, 12, 9],
    ['p', 'M12 7v4.1a1.7 1.7 0 0 0 .75 1.4L15 14'],
  ],
  puzzle: [
    [
      'p',
      'M19.4 7.85c-.05-.32.06-.65.29-.88l1.57-1.57a1.5 1.5 0 0 0-2.12-2.12l-1.57 1.57a.86.86 0 0 1-.88.29c-.77-.16-1.56.12-2.03.74a2.5 2.5 0 0 0-4 0c-.47-.62-1.26-.9-2.03-.74a.86.86 0 0 1-.88-.29L6.12 3.28a1.5 1.5 0 0 0-2.12 2.12l1.57 1.57c.23.23.34.56.29.88-.16.77.12 1.56.74 2.03a2.5 2.5 0 0 0 0 4c-.62.47-.9 1.26-.74 2.03.05.32-.06.65-.29.88l-1.57 1.57a1.5 1.5 0 0 0 2.12 2.12l1.57-1.57c.23-.23.56-.34.88-.29.77.16 1.56-.12 2.03-.74a2.5 2.5 0 0 0 4 0c.47.62 1.26.9 2.03.74.32.05.65-.06.88-.29l1.57 1.57a1.5 1.5 0 0 0 2.12-2.12l-1.57-1.57a.86.86 0 0 1-.29-.88c.16-.77-.12-1.56-.74-2.03a2.5 2.5 0 0 0 0-4c.62-.47.9-1.26.74-2.03Z',
    ],
  ],
  assistant: [
    ['r', 4, 6, 16, 14, 4],
    ['p', 'M12 2v4M8 12h.01M16 12h.01M9 16c1.5 1 4.5 1 6 0'],
  ],
  site: [
    ['r', 3, 4, 18, 16, 4],
    ['p', 'M3 9h18M7 6.5h.01M10 6.5h.01M13 6.5h.01'],
  ],
  exam: [
    ['r', 4, 3, 16, 18, 3.5],
    ['p', 'M9 12l1.4 1.4a.85.85 0 0 0 1.2 0L15 10'],
  ],
  skills: [
    ['r', 3, 3, 8, 8, 2.8],
    ['c', 17, 7, 4],
    ['r', 13, 13, 8, 8, 2.8],
    ['p', 'M3.8 21a.8.8 0 0 1-.7-1.2l3.2-5.6a.8.8 0 0 1 1.4 0l3.2 5.6a.8.8 0 0 1-.7 1.2Z'],
  ],
  more: [
    ['c', 6, 12, 1.5],
    ['c', 12, 12, 1.5],
    ['c', 18, 12, 1.5],
  ],
  /* Mobile drawer variants: 24px optical grid, rounded contours.
     Keep these distinct from generic image/folder/overflow glyphs. */
  'drawer-images': [
    [
      'p',
      'M8 5.5 9.3 3.7a2.5 2.5 0 0 1 2.6-1l8.2 2.2a2.5 2.5 0 0 1 1.8 3l-2.2 8.2a2.5 2.5 0 0 1-3 1.8l-1.1-.3',
    ],
    [
      'p',
      'M4.4 8.1 12 6.3a2.5 2.5 0 0 1 3 1.9l1.8 7.6a2.5 2.5 0 0 1-1.9 3l-7.6 1.8a2.5 2.5 0 0 1-3-1.9l-1.8-7.6a2.5 2.5 0 0 1 1.9-3Z',
    ],
    ['c', 7.4, 11.7, 1.35],
    ['p', 'm5.2 18.4 3.5-5.2a1.5 1.5 0 0 1 2.2-.3l5 3.7'],
  ],
  'drawer-library': [
    [
      'p',
      'm9 5.1 1.1-1.8a2.5 2.5 0 0 1 2.8-1.1l7.2 2.4a2.5 2.5 0 0 1 1.6 3.2l-2.4 7.1a2.5 2.5 0 0 1-2.8 1.6',
    ],
    [
      'p',
      'M3.1 9.1a2.5 2.5 0 0 1 2.2-2.8l8.1-.9a2.5 2.5 0 0 1 2.8 2.2l1.1 10.2a2.5 2.5 0 0 1-2.2 2.8l-8.1.9a2.5 2.5 0 0 1-2.8-2.2Z',
    ],
  ],
  'drawer-folder': [
    [
      'p',
      'M3 7V6.25A3.25 3.25 0 0 1 6.25 3h2a3 3 0 0 1 2.2 1l1.2 1.3a2 2 0 0 0 1.5.7H17.75A3.25 3.25 0 0 1 21 9.25v8A3.25 3.25 0 0 1 17.75 20.5H6.25A3.25 3.25 0 0 1 3 17.25Z',
    ],
    ['p', 'M3 10h18'],
  ],
  'drawer-sites': [
    ['r', 3.5, 3.5, 8, 8, 1.7],
    ['r', 15.5, 3.5, 5, 5, 1.3],
    ['r', 3.5, 15.5, 5, 5, 1.3],
    ['r', 12.5, 12.5, 8, 8, 1.7],
    ['p', 'M11.5 7.5h1.2M7.5 11.5v1.2'],
  ],
  'drawer-more': [
    ['r', 3, 3.5, 7, 7, 1.5],
    ['p', 'm17.3 2.7 4.5 4.5-4.5 4.5-4.5-4.5Z'],
    ['r', 3, 14, 7, 7, 1.5],
    ['r', 13.5, 14, 7, 7, 1.5],
  ],
  /* RN-10 — the pinned-chat mark in the history rows; an outline pushpin. */
  pin: [
    [
      'p',
      'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4.76z',
    ],
  ],
  /* Incognito (temporary) chat — hat brim and two lenses, all outlines. The
     phone header carries it where the reference keeps its temporary chat. */
  incognito: [
    ['p', 'M4 11h16M7 11l1.15-4.6A1.85 1.85 0 0 1 9.95 5h4.1a1.85 1.85 0 0 1 1.8 1.4L17 11'],
    ['c', 8, 16, 2.8],
    ['c', 16, 16, 2.8],
    ['p', 'M10.8 16h2.4'],
  ],
} as const satisfies Record<string, readonly UiGlyphShape[]>;

export type UiGlyphName = keyof typeof UI_GLYPHS;

export interface UiIconRendererProps {
  name: UiGlyphName;
  shapes: readonly UiGlyphShape[];
  size: number;
  color: string;
  strokeWidth: number;
}

export type UiIconRenderer = ComponentType<UiIconRendererProps>;

export interface UiIconProps {
  name: UiGlyphName;
  size?: number;
  /** Defaults to the theme's ink; pass a palette colour for quieter glyphs. */
  color?: string;
  strokeWidth?: number;
}

/** A decorative line glyph. Accessible names belong on the control around it. */
export function UiIcon({ name, size = 18, color, strokeWidth = UI_ICON_STROKE }: UiIconProps) {
  const { colors, iconRenderer: Renderer } = useUiTheme();
  if (!Renderer) {
    return <span aria-hidden style={{ display: 'inline-block', width: size, height: size }} />;
  }
  return (
    <Renderer
      name={name}
      shapes={UI_GLYPHS[name]}
      size={size}
      color={color ?? colors.ink}
      strokeWidth={strokeWidth}
    />
  );
}
