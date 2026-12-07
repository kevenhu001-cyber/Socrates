/**
 * @socrates/theme — cross-client design tokens.
 *
 * Socrates Universal uses an original, cross-client neutral theme with product-owned
 * semantic roles. These tokens support the Universal App and shared packages.
 */

export type ThemeMode = 'light' | 'dark';
export type ThemePreference = ThemeMode | 'system';

export interface AccentScale {
  readonly strong: string;
  readonly soft: string;
  readonly surface: string;
}

export interface ThemeBackgrounds {
  readonly page: string;
  readonly raised: string;
  readonly overlay: string;
  readonly hover: string;
  readonly sunken: string;
}

export interface ThemeText {
  readonly primary: string;
  readonly secondary: string;
  readonly tertiary: string;
  readonly muted: string;
  readonly disabled: string;
}

export interface ThemeBorder {
  readonly subtle: string;
  readonly default: string;
  readonly strong: string;
}

export interface ThemePalette {
  readonly mode: ThemeMode;
  readonly accent: AccentScale;
  readonly bg: ThemeBackgrounds;
  readonly text: ThemeText;
  readonly border: ThemeBorder;
  readonly danger: string;
  readonly success: string;
  readonly muted: string;
  readonly onAccent: string;
}

/** Shared foundation metrics for Universal clients. */
export const foundationSpacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  base: 16,
  md: 20,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export type FoundationSpacingToken = keyof typeof foundationSpacing;

export const foundationRadius = {
  xs: 4,
  sm: 6,
  base: 8,
  lg: 12,
} as const;

export type FoundationRadiusToken = keyof typeof foundationRadius;

export const foundationControl = {
  sm: 28,
  base: 36,
  lg: 40,
  interactive: 18,
  outline: 2,
  paddingHorizontal: 12,
  paddingHorizontalSm: 8,
} as const;

export const foundationTypography = {
  fontSize: {
    sm: 12,
    base: 14,
    lg: 16,
    xl: 20,
    heading1: 38,
    heading2: 30,
    heading3: 24,
    heading4: 20,
    heading5: 16,
  },
  lineHeight: {
    sm: 1.6666666666666667,
    base: 1.5714285714285714,
    lg: 1.5,
    heading1: 1.2105263157894737,
    heading2: 1.2666666666666666,
    heading3: 1.3333333333333333,
    heading4: 1.4,
    heading5: 1.5,
  },
  weightStrong: 600,
} as const;

export const foundationMotion = {
  duration: {
    fast: 100,
    mid: 200,
    slow: 300,
  },
  easing: {
    inOut: 'cubic-bezier(0.645, 0.045, 0.355, 1)',
    out: 'cubic-bezier(0.215, 0.61, 0.355, 1)',
    outBack: 'cubic-bezier(0.12, 0.4, 0.29, 1.46)',
    outCirc: 'cubic-bezier(0.08, 0.82, 0.17, 1)',
    outQuint: 'cubic-bezier(0.23, 1, 0.32, 1)',
  },
} as const;

export const foundationBreakpoints = {
  xs: 480,
  sm: 576,
  md: 768,
  lg: 992,
  xl: 1200,
  xxl: 1600,
  xxxl: 1920,
} as const;

/** Existing Socrates product spacing; retained for compatibility. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export type SpacingToken = keyof typeof spacing;

/** Legacy shared product radii; use `foundationRadius` for foundation work. */
export const radius = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  pill: 999,
} as const;

export type RadiusToken = keyof typeof radius;

export const fontSize = {
  xxs: 12,
  xs: 13,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 20,
  xxl: 24,
} as const;

export const fontWeight = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
} as const;

export const lineHeight = {
  tight: 1.2,
  normal: 1.5,
  relaxed: 1.7,
} as const;

export const breakpoints = {
  sm: 480,
  md: 768,
  lg: 1200,
} as const;

export type BreakpointToken = keyof typeof breakpoints;

export const easing = {
  out: [0.2, 0.8, 0.2, 1] as const, // ChatGPT curve (Dembrandt 2026-12-07)
  spring: [0.34, 1.3, 0.64, 1] as const,
};

export const borderAlpha = 0.25;

/** Universal dark neutral palette, projected from the Geist scale. */
export const darkPalette: ThemePalette = {
  mode: 'dark',
  accent: {
    strong: '0 0% 92.94%',
    soft: '0 0% 12.16%',
    surface: '0 0% 12.16%',
  },
  bg: {
    /* Four-step ladder, projected from four consecutive steps of the Geist
     * surface ramp: the ChatGPT canvas (#0d0d0d) →
     * gray-100 → gray-200 → gray-300. */
    page: '0 0% 5.1%', // #0d0d0d  L1 — ChatGPT canvas
    raised: '0 0% 12.94%', // #212121  L3 — cards on the canvas
    overlay: '0 0% 16.47%', // #2a2a2a  L4 — floating bars, menus
    hover: '0 0% 21.18%', // #363636  selected/hover tint (off-ladder)
    sunken: '0 0% 5.1%', // #0d0d0d  L1 — inset wells ride the canvas
  },
  text: {
    primary: '0 0% 92.94%',
    /* #cdcdcd — the Dembrandt-measured dark secondary text (DESIGN.md §3.1),
     * and already what the native hex projection (rn.ts) and the Web palette
     * (themes.css) paint. This HSL source sat a step behind at 68.63%
     * (#afafaf), which is exactly the drift themePalette.test.mjs exists to
     * catch: the shared projection and the Web shell showed two different
     * "secondary" greys. */
    secondary: '0 0% 80.39%',
    tertiary: '0 0% 60%',
    muted: '0 0% 60%',
    disabled: '0 0% 60%',
  },
  border: {
    subtle: '0 0% 16.08%',
    default: '0 0% 18.04%',
    strong: '0 0% 27.06%',
  },
  danger: '0 91% 71%',
  success: '142 69% 58%',
  muted: '0 0% 60%',
  onAccent: '0 0% 3.92%',
};

export const lightPalette: ThemePalette = {
  mode: 'light',
  accent: {
    strong: '0 0% 9.02%',
    soft: '0 0% 92.16%',
    surface: '0 0% 92.16%',
  },
  bg: {
    /* The canvas is the paper (#ffffff) that raised / overlay surfaces
     * share; those are lifted by a hairline and a soft shadow. The pale
     * greys below carry the rail (background-200) and the inset wells
     * (gray-100): background-100 → background-200 → gray-100. */
    page: '0 0% 100%', // #ffffff  the canvas: the paper itself
    raised: '0 0% 100%', // #ffffff  cards on the canvas
    overlay: '0 0% 100%', // #ffffff  floating bars, menus
    hover: '0 0% 87.84%', // #e0e0e0  selected/hover tint (off-ladder)
    sunken: '0 0% 95.29%', // #f3f3f3  inset wells
  },
  text: {
    primary: '0 0% 5.1%',
    secondary: '0 0% 36.47%',
    tertiary: '0 0% 40%',
    muted: '0 0% 40%',
    disabled: '0 0% 56.08%',
  },
  border: {
    subtle: '0 0% 92.16%',
    default: '0 0% 91.76%',
    strong: '0 0% 78.82%',
  },
  /* The semantic tones are text colours. These values match the web palette
     in themes.css, which had already been re-tuned to clear AA on the light
     ladder; the shared package still carried the older, brighter pair, so the
     Universal app painted its danger text at 3.2:1 on the light canvas. */
  danger: '7 73% 40%',
  success: '144 80% 24%',
  muted: '0 0% 40%',
  onAccent: '0 0% 100%',
};

export const palettes: Readonly<Record<ThemeMode, ThemePalette>> = {
  dark: darkPalette,
  light: lightPalette,
};

export function getThemePalette(mode: ThemeMode): ThemePalette {
  return palettes[mode];
}

/** Background color used for first paint by each theme mode. */
export function resolveBackground(mode: ThemeMode): string {
  return mode === 'light' ? '#ffffff' : '#0d0d0d';
}
