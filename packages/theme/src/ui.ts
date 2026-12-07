/**
 * New UI tokens — the white / grey minimal system shared by `packages/ui`
 * React Native primitives and, through the generated stylesheet, by the web
 * shell (`frontend/src/styles/foundations/tokens.generated.css`).
 *
 * Direction (RN-1): white canvas, pale grey fills, hairline borders, pill
 * buttons, rounded cards, Inter + native CJK / Noto Sans SC. Blue actions and teal
 * identity accents sit on neutral surfaces; no dotted decoration.
 *
 * This file is the single source: `scripts/gen-ui-tokens.mjs` reads the
 * exported objects below and writes CSS custom properties. Never hand-edit
 * the generated CSS; change the values here and re-run the generator.
 *
 * RN-7: cards and overlays are the white paper, separated from the canvas
 * by a 1px hairline plus a very soft shadow. The light canvas itself is a
 * one-percent tint under the paper (#fcfcfc), as the phone reference measures.
 *
 * The background ladder (page / rail / panel / elevated) is not redefined
 * here: canvas and card reuse the ladder rungs in `rn.ts` / `tokens.ts`, so
 * the surface-ladder guard keeps holding the web palette and the shared
 * package in step.
 */

import { getThemePaletteHex } from './rn.ts';
import type { ThemeMode } from './tokens';

/** Colour roles the new primitives paint with. */
export interface UiColors {
  /** Page background (ladder `page`). */
  readonly canvas: string;
  /** Raised card surface (ladder: light `elevated`, dark `panel`). */
  readonly card: string;
  /** Pale grey fill for secondary buttons, pills and quiet cards. */
  readonly fill: string;
  readonly fillHover: string;
  readonly fillPressed: string;
  /** Hairline borders and dividers. */
  readonly hairline: string;
  readonly hairlineStrong: string;
  /** Text. `ink` is also the accent: black in light mode, near-white in dark. */
  readonly ink: string;
  readonly inkSecondary: string;
  readonly inkTertiary: string;
  readonly inkHover: string;
  /** Foreground on an `ink` fill (primary button label). */
  readonly onInk: string;
  /** Primary composer action; independent from neutral text ink. The phone
   *  measured CTA blue is #3a83f7 (Dembrandt, chatgpt.com filled 新聊天). */
  readonly action: string;
  readonly onAction: string;
  /** RN-7 (site `--site-color-copy`): long-form body copy, one step under ink. */
  readonly copy: string;
  /** RN-7 (site `--site-color-subtle`): the quietest tinted sheet (rail, insight). */
  readonly subtle: string;
  /** RN-7 (site `--site-color-surface`): grey sheet behind white cards. */
  readonly surface: string;
  /** RN-7 (site ask-box focus ring): the deepened hairline of a focused field. */
  readonly hairlineFocus: string;
}

export const uiColors: Readonly<Record<ThemeMode, UiColors>> = {
  light: {
    canvas: getThemePaletteHex('light').bg.page,
    card: getThemePaletteHex('light').bg.raised,
    fill: 'rgba(0, 0, 0, 0.04)',
    fillHover: 'rgba(0, 0, 0, 0.07)',
    fillPressed: 'rgba(0, 0, 0, 0.10)',
    hairline: 'rgba(0, 0, 0, 0.08)',
    hairlineStrong: 'rgba(0, 0, 0, 0.14)',
    ink: '#0d0d0d',
    inkSecondary: '#5d5d5d',
    inkTertiary: '#767676',
    inkHover: '#303030',
    onInk: '#ffffff',
    action: '#3a83f7',
    onAction: '#ffffff',
    copy: '#303030',
    subtle: '#f9f9f9',
    surface: '#f3f3f3',
    hairlineFocus: 'rgba(0, 0, 0, 0.28)',
  },
  dark: {
    canvas: getThemePaletteHex('dark').bg.page,
    card: getThemePaletteHex('dark').bg.raised,
    fill: 'rgba(255, 255, 255, 0.06)',
    fillHover: 'rgba(255, 255, 255, 0.10)',
    fillPressed: 'rgba(255, 255, 255, 0.14)',
    hairline: 'rgba(255, 255, 255, 0.10)',
    hairlineStrong: 'rgba(255, 255, 255, 0.16)',
    ink: '#ededed',
    inkSecondary: '#cdcdcd',
    inkTertiary: '#8f8f8f',
    inkHover: '#ffffff',
    onInk: '#0a0a0a',
    action: '#3a83f7',
    onAction: '#ffffff',
    copy: '#d6d6d6',
    subtle: '#141414',
    surface: '#1c1c1c',
    hairlineFocus: 'rgba(255, 255, 255, 0.32)',
  },
};

/** Role → CSS custom property name in the generated stylesheet. */
export const uiColorVar: Readonly<Record<keyof UiColors, string>> = {
  canvas: '--ui-canvas',
  card: '--ui-card',
  fill: '--ui-fill',
  fillHover: '--ui-fill-hover',
  fillPressed: '--ui-fill-pressed',
  hairline: '--ui-hairline',
  hairlineStrong: '--ui-hairline-strong',
  ink: '--ui-ink',
  inkSecondary: '--ui-ink-secondary',
  inkTertiary: '--ui-ink-tertiary',
  inkHover: '--ui-ink-hover',
  onInk: '--ui-on-ink',
  action: '--ui-action',
  onAction: '--ui-on-action',
  copy: '--ui-copy',
  subtle: '--ui-subtle',
  surface: '--ui-surface',
  hairlineFocus: '--ui-hairline-focus',
};

/**
 * The same roles expressed as `var(--…)` references. React Native Web passes
 * CSS variables through untouched, so a web host can hand this palette to
 * the primitives and let the active `[data-mode]` decide the colour —
 * a theme switch repaints without re-rendering React.
 */
export const uiColorsCssVars: UiColors = Object.freeze(
  Object.fromEntries(
    (Object.keys(uiColorVar) as (keyof UiColors)[]).map((role) => [
      role,
      `var(${uiColorVar[role]})`,
    ]),
  ) as unknown as UiColors,
);

/**
 * Font stacks — ChatGPT's own system stack (chatgpt.com computed
 * `font-family`, Dembrandt 2026-12-07: `-apple-system-body, ui-sans-serif,
 * -apple-system, system-ui, "Segoe UI", Helvetica, "Apple Color Emoji",
 * Arial, sans-serif`). No web font is downloaded for Latin UI text; CJK
 * uses bundled Noto Sans SC first, with CJK-only unicode ranges; PingFang
 * and YaHei remain fallbacks. Latin glyphs still use the system UI stack.
 * Code uses ChatGPT's `ui-monospace` stack.
 */
export const uiFont = {
  sans: '"Noto Sans SC", ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, "PingFang SC", "Microsoft YaHei", "Noto Sans SC Symbols", "Apple Color Emoji", Arial, sans-serif, "Segoe UI Emoji", "Segoe UI Symbol"',
  mono: '"Noto Sans SC", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", "PingFang SC", "Microsoft YaHei", "Noto Sans SC Symbols", monospace',
} as const;

export interface UiTypeStep {
  readonly size: number;
  readonly lineHeight: number;
  readonly weight: '400' | '500' | '600';
  /** Letter spacing in px (negative tracking on display sizes). */
  readonly tracking: number;
}

/**
 * Type ladder. Display steps are larger and tighter than the previous app
 * scale: the hierarchy is carried by size and weight, never by colour.
 */
export const uiType = {
  display: { size: 52, lineHeight: 56, weight: '500', tracking: -1.82 },
  displayCompact: { size: 34, lineHeight: 40, weight: '500', tracking: -0.85 },
  /** Home greeting: the reference measures 28/36 at regular weight. Size
   *  carries the moment; the regular weight keeps the composer, not the
   *  headline, as the page's strongest object. */
  /* ChatGPT home greeting, desktop and phone: 24 / 28 @400, +0.07px. */
  greeting: { size: 24, lineHeight: 28, weight: '400', tracking: 0.07 },
  greetingCompact: { size: 24, lineHeight: 28, weight: '400', tracking: 0.07 },
  title: { size: 20, lineHeight: 28, weight: '500', tracking: -0.3 },
  titleSm: { size: 17, lineHeight: 24, weight: '500', tracking: -0.17 },
  body: { size: 16, lineHeight: 28, weight: '400', tracking: -0.1 },
  /* ChatGPT UI text (sidebar rows, buttons): 14 / 20. */
  bodySm: { size: 14, lineHeight: 20, weight: '400', tracking: 0 },
  label: { size: 15, lineHeight: 22, weight: '500', tracking: 0 },
  labelSm: { size: 13, lineHeight: 18, weight: '500', tracking: 0 },
  eyebrow: { size: 12, lineHeight: 16, weight: '500', tracking: 0.6 },
} as const satisfies Record<string, UiTypeStep>;

export type UiTypeToken = keyof typeof uiType;

/**
 * Corner radii — the marketing site's 4 / 8 / 12 / 16 / 20 / 24 scale
 * (site public.css `--radius-*`). Controls are pills; list rows and inset
 * panels take 12; cards 16; the composer and large sheets 24.
 */
export const uiRadius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  card: 24,
  /** The question box: 28px desktop, 26px on the phone composition. */
  composer: 28,
  pill: 999,
} as const;

/** Spacing scale (4px base, wider top end for generous whitespace). */
export const uiSpace = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 24,
  6: 32,
  7: 48,
  8: 64,
  9: 96,
} as const;

export type UiSpaceToken = keyof typeof uiSpace;

/**
 * RN-7 — the site's named spacing ladder (public.css `--space-25 … 900`),
 * kept under its own names so chrome written against the site reads 1:1.
 */
export const uiStep = {
  25: 2,
  50: 4,
  75: 8,
  100: 12,
  200: 16,
  300: 24,
  400: 32,
  500: 40,
  600: 48,
  700: 64,
  800: 80,
  900: 96,
} as const;

/**
 * RN-7 — control geometry from the site (chrome.css / home-refresh.css):
 * nav pills and header buttons are 36px tall inside a 44px hit area, page
 * buttons 40px, the question box sits at 52px minimum with a 36px send disc
 * inset 8px. Horizontal padding: nav pill 12, button 16, chip 14.
 */
export const uiControl = {
  pill: 36,
  button: 40,
  hit: 44,
  row: 36,
  composerMin: 52,
  composerDisc: 36,
  padNav: 12,
  padButton: 16,
  padChip: 14,
} as const;

/**
 * Shadows — the site's elevation recipe (public.css `--site-shadow-1/2/3`,
 * home-refresh.css `.ask-box`): every lift is a 1px hairline ring plus a
 * contact shadow plus a wide, very soft ambient one. Never a colour.
 *   ring      hairline only (inputs, quiet cards)
 *   raised    shadow-1: cards, the white canvas sheet
 *   overlay   shadow-2: menus, popovers
 *   dialog    shadow-3: dialogs, drawers
 *   field / fieldHover / fieldFocus   the question box at rest / hover / focus
 *
 * RN-9 — a sheet's *material* is a light source, not a colour. The three
 * `lit*` recipes layer a 1px inset highlight along the top edge (the surface
 * catching light from above) over the matching outward shadow, so a panel
 * reads as a raised object instead of a flat rectangle cut out of the canvas.
 * Below the top edge the inset highlight fades to a hairline, which is what
 * keeps the bottom edge from glowing. The gradient stays inside the sheet:
 * an inset shadow never paints outside the border box, so no control can
 * grow a box on focus.
 */
export interface UiShadowSet {
  readonly ring: string;
  readonly raised: string;
  readonly overlay: string;
  readonly dialog: string;
  readonly field: string;
  readonly fieldHover: string;
  readonly fieldFocus: string;
  /** `raised` + a 1px top-edge highlight (cards that should read as material). */
  readonly litRaised: string;
  /** `field` + a 1px top-edge highlight (the question box at rest). */
  readonly litField: string;
  /** `fieldHover` + the same highlight, brighter. */
  readonly litFieldHover: string;
  /** `fieldFocus` + the same highlight, brightest. */
  readonly litFieldFocus: string;
}

export const uiShadow: Readonly<Record<ThemeMode, UiShadowSet>> = {
  light: {
    ring: '0 0 0 1px rgb(0 0 0 / 8%)',
    raised: '0 0 0 1px rgb(0 0 0 / 5%), 0 1px 2px rgb(0 0 0 / 4%), 0 4px 12px -4px rgb(0 0 0 / 5%)',
    overlay:
      '0 0 0 1px rgb(0 0 0 / 5%), 0 1px 2px rgb(0 0 0 / 4%), 0 12px 32px -12px rgb(0 0 0 / 12%)',
    dialog:
      '0 0 0 1px rgb(0 0 0 / 6%), 0 2px 4px rgb(0 0 0 / 4%), 0 24px 56px -20px rgb(0 0 0 / 18%)',
    field:
      '0 0 0 1px rgb(0 0 0 / 8%), 0 1px 2px rgb(0 0 0 / 4%), 0 12px 40px -12px rgb(0 0 0 / 14%)',
    fieldHover:
      '0 0 0 1px rgb(0 0 0 / 12%), 0 1px 2px rgb(0 0 0 / 5%), 0 16px 48px -14px rgb(0 0 0 / 16%)',
    fieldFocus:
      '0 0 0 1px rgb(0 0 0 / 28%), 0 0 0 4px rgb(0 0 0 / 5%), 0 16px 48px -14px rgb(0 0 0 / 16%)',
    /* On paper the highlight is a white line, which only reads against the
       hairline ring above it — the effect is a seam of light, not a glow. */
    litRaised:
      'inset 0 1px 0 0 rgb(255 255 255 / 90%), 0 0 0 1px rgb(0 0 0 / 5%), 0 1px 2px rgb(0 0 0 / 4%), 0 4px 12px -4px rgb(0 0 0 / 5%)',
    litField:
      'inset 0 1px 0 0 rgb(255 255 255 / 95%), 0 0 0 1px rgb(0 0 0 / 8%), 0 1px 2px rgb(0 0 0 / 4%), 0 12px 40px -12px rgb(0 0 0 / 14%)',
    litFieldHover:
      'inset 0 1px 0 0 rgb(255 255 255 / 95%), 0 0 0 1px rgb(0 0 0 / 12%), 0 1px 2px rgb(0 0 0 / 5%), 0 16px 48px -14px rgb(0 0 0 / 16%)',
    litFieldFocus:
      'inset 0 1px 0 0 rgb(255 255 255 / 95%), 0 0 0 1px rgb(0 0 0 / 28%), 0 0 0 4px rgb(0 0 0 / 5%), 0 16px 48px -14px rgb(0 0 0 / 16%)',
  },
  dark: {
    ring: '0 0 0 1px rgb(255 255 255 / 10%)',
    raised: '0 0 0 1px rgb(255 255 255 / 8%), 0 1px 2px rgb(0 0 0 / 40%)',
    overlay: '0 0 0 1px rgb(255 255 255 / 8%), 0 12px 32px -4px rgb(0 0 0 / 45%)',
    dialog: '0 0 0 1px rgb(255 255 255 / 10%), 0 24px 56px -20px rgb(0 0 0 / 60%)',
    field: '0 0 0 1px rgb(255 255 255 / 10%), 0 12px 40px -12px rgb(0 0 0 / 50%)',
    fieldHover: '0 0 0 1px rgb(255 255 255 / 16%), 0 16px 48px -14px rgb(0 0 0 / 55%)',
    fieldFocus:
      '0 0 0 1px rgb(255 255 255 / 32%), 0 0 0 4px rgb(255 255 255 / 6%), 0 16px 48px -14px rgb(0 0 0 / 55%)',
    /* Dark surfaces are lit the same way, but the highlight has to be dimmer
       than white to stay a sheen rather than an edge: 12% on a #1f1f1f sheet
       is the point where the top line reads as light catching a chamfer. */
    litRaised:
      'inset 0 1px 0 0 rgb(255 255 255 / 12%), 0 0 0 1px rgb(255 255 255 / 8%), 0 1px 2px rgb(0 0 0 / 40%)',
    litField:
      'inset 0 1px 0 0 rgb(255 255 255 / 14%), 0 0 0 1px rgb(255 255 255 / 10%), 0 12px 40px -12px rgb(0 0 0 / 50%)',
    litFieldHover:
      'inset 0 1px 0 0 rgb(255 255 255 / 20%), 0 0 0 1px rgb(255 255 255 / 16%), 0 16px 48px -14px rgb(0 0 0 / 55%)',
    litFieldFocus:
      'inset 0 1px 0 0 rgb(255 255 255 / 26%), 0 0 0 1px rgb(255 255 255 / 32%), 0 0 0 4px rgb(255 255 255 / 6%), 0 16px 48px -14px rgb(0 0 0 / 55%)',
  },
};

/** Focus: the site's 2px ink outline, offset 2px on pills (chrome.css). */
export const uiFocus = { width: 2, offset: 2 } as const;

/**
 * Motion (site public.css): colour changes 150ms, small moves 200ms, slow
 * 400ms, entrances ~500ms; one ease. Press feedback is a 0.98 scale.
 * Everything collapses to 0 under reduced motion.
 */
export const uiMotion = {
  fast: 150,
  /* ChatGPT: 0.22s for layout moves, 0.24s for block-size / drawers. */
  medium: 220,
  slow: 400,
  enter: 500,
  press: 0.98,
  /* ChatGPT's custom curve (chatgpt.com motion, Dembrandt 2026-12-07). */
  easeOut: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
} as const;
