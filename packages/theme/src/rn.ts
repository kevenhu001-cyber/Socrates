/**
 * RN-native helpers built on top of `@socrates/theme/tokens`.
 *
 * React Native consumes concrete color strings rather than the HSL triplets
 * used by shared tokens. Socrates Universal projects its neutral palette into the native palette shape.
 */

import { type ThemePalette, type ThemeMode } from './tokens';

export interface ThemePaletteHex extends Omit<
  ThemePalette,
  'accent' | 'bg' | 'text' | 'border' | 'danger' | 'success' | 'muted' | 'onAccent'
> {
  readonly accent: {
    readonly strong: string;
    readonly soft: string;
    readonly surface: string;
  };
  readonly bg: {
    readonly page: string;
    readonly raised: string;
    readonly overlay: string;
    readonly hover: string;
    readonly sunken: string;
  };
  readonly text: {
    readonly primary: string;
    readonly secondary: string;
    readonly tertiary: string;
    readonly muted: string;
    readonly disabled: string;
  };
  readonly border: {
    readonly subtle: string;
    readonly default: string;
    readonly strong: string;
  };
  readonly danger: string;
  readonly success: string;
  readonly muted: string;
  readonly onAccent: string;
}

const darkHex: ThemePaletteHex = {
  mode: 'dark',
  accent: {
    strong: '#ededed',
    soft: '#1f1f1f',
    surface: '#1f1f1f',
  },
  bg: {
    /* Four-step ladder, projected from four consecutive steps of the Geist
     * surface ramp: L1 #0d0d0d → L2 #171717 → L3 #212121 → L4 #2a2a2a (ChatGPT).
     * The canvas is a near-black, never pure #000. */
    page: '#0d0d0d',
    raised: '#212121',
    overlay: '#2a2a2a',
    hover: '#363636',
    sunken: '#0d0d0d',
  },
  text: {
    primary: '#ededed',
    secondary: '#afafaf',
    tertiary: '#999999',
    muted: '#999999',
    disabled: '#999999',
  },
  border: {
    subtle: '#292929',
    default: '#2e2e2e',
    strong: '#454545',
  },
  danger: '#f87272',
  success: '#4ade80',
  muted: '#999999',
  onAccent: '#0a0a0a',
};

const lightHex: ThemePaletteHex = {
  mode: 'light',
  accent: {
    strong: '#171717',
    soft: '#ebebeb',
    surface: '#ebebeb',
  },
  bg: {
    /* The canvas is the paper (#ffffff) that raised and overlay surfaces
     * share (lifted by hairline + soft shadow); the rail is #fafafa and
     * inset wells #f2f2f2, so the shell separates by tone alone. */
    page: '#ffffff',
    raised: '#ffffff',
    overlay: '#ffffff',
    hover: '#e0e0e0',
    sunken: '#f3f3f3',
  },
  text: {
    primary: '#0d0d0d',
    secondary: '#5d5d5d',
    tertiary: '#666666',
    muted: '#666666',
    disabled: '#8f8f8f',
  },
  border: {
    subtle: '#ebebeb',
    default: '#eaeaea',
    strong: '#c9c9c9',
  },
  danger: '#b02d1c',
  success: '#0c6e33',
  muted: '#666666',
  onAccent: '#ffffff',
};

export const palettesHex: Readonly<Record<ThemeMode, ThemePaletteHex>> = {
  dark: darkHex,
  light: lightHex,
};

export function getThemePaletteHex(mode: ThemeMode): ThemePaletteHex {
  return palettesHex[mode];
}

/**
 * Web surface roles mirrored for React Native. These remain product-level
 * roles even though their values derive from the Universal neutral foundation.
 */
export interface UiSurfaceHex {
  readonly sidebar: string;
  readonly bubble: string;
  readonly bubbleStrong: string;
  readonly composer: string;
  readonly composerBorder: string;
  readonly composerBorderCompact: string;
  readonly control: string;
  readonly controlCompact: string;
  readonly surface: string;
  readonly hoverGhost: string;
  readonly chip: string;
  readonly avatar: string;
  readonly placeholder: string;
}

const darkSurfaces: UiSurfaceHex = {
  sidebar: '#171717',
  bubble: '#173e75',
  bubbleStrong: '#454545',
  composer: '#212121',
  composerBorder: '#2e2e2e',
  composerBorderCompact: '#2e2e2e',
  control: '#303030',
  controlCompact: '#303030',
  surface: '#2a2a2a',
  hoverGhost: 'rgba(255, 255, 255, 0.06)',
  chip: 'rgba(255, 255, 255, 0.06)',
  avatar: '#303030',
  placeholder: '#999999',
};

const lightSurfaces: UiSurfaceHex = {
  sidebar: '#f9f9f9',
  bubble: '#f3f3f3',
  bubbleStrong: '#e6e6e6',
  composer: '#ffffff',
  composerBorder: '#c9c9c9',
  composerBorderCompact: '#c9c9c9',
  control: '#f3f3f3',
  controlCompact: '#f3f3f3',
  surface: '#ffffff',
  hoverGhost: 'rgba(0, 0, 0, 0.05)',
  chip: 'rgba(0, 0, 0, 0.05)',
  avatar: '#666666',
  placeholder: '#8f8f8f',
};

const surfacesHex: Readonly<Record<ThemeMode, UiSurfaceHex>> = {
  dark: darkSurfaces,
  light: lightSurfaces,
};

export function getUiSurfaceHex(mode: ThemeMode): UiSurfaceHex {
  return surfacesHex[mode];
}

export interface MappedPalette extends ThemePaletteHex {
  readonly statusBarStyle: 'light' | 'dark';
  readonly white: string;
  readonly black: string;
  readonly scrollbar: string;
  readonly overlay: string;
  readonly reasoningBg: string;
  readonly reasoningFg: string;
  readonly codeBg: string;
  readonly codeFg: string;
  readonly codeBorder: string;
  readonly toolCardBg: string;
  readonly toolCardBgHover: string;
  readonly toolCardBgSunken: string;
  readonly toolCardBorder: string;
  readonly toolCardBorderStrong: string;
  readonly toolCardFocus: string;
}

export function buildMappedPalette(mode: ThemeMode): MappedPalette {
  const base = palettesHex[mode];
  const isDark = mode === 'dark';
  return {
    ...base,
    statusBarStyle: isDark ? 'light' : 'dark',
    white: '#ffffff',
    black: '#000000',
    scrollbar: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)',
    overlay: 'rgba(0,0,0,0.44)',
    reasoningBg: isDark ? '#1c1c1c' : '#f2f2f2',
    reasoningFg: isDark ? '#a1a1a1' : '#4d4d4d',
    codeBg: isDark ? '#232323' : '#ffffff',
    codeFg: isDark ? '#ededed' : '#171717',
    codeBorder: isDark ? '#2e2e2e' : '#eaeaea',
    toolCardBg: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)',
    toolCardBgHover: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)',
    toolCardBgSunken: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)',
    toolCardBorder: isDark ? '#2e2e2e' : '#eaeaea',
    toolCardBorderStrong: isDark ? '#454545' : '#c9c9c9',
    toolCardFocus: isDark ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.32)',
  };
}
