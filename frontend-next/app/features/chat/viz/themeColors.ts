import type { VizColors } from './options';

/* One source for resolving HeroUI theme roles into engines and sandboxed
   documents. The literals below are first-paint/SSR fallbacks only; every
   runtime read prefers the CSS custom properties so light and dark palettes
   stay aligned. */

export type VizFrameColors = {
  bg: string;
  fg: string;
  muted: string;
  line: string;
  grid: string;
  accent: string;
  accentSoft: string;
  link: string;
  danger: string;
  gutter: string;
};

type Fallback = { light: string; dark: string };

const FALLBACK = {
  text: { light: '#111111', dark: '#f5f5f5' },
  muted: { light: '#5c5c5c', dark: '#b3b3b3' },
  line: { light: 'rgba(0, 0, 0, 0.12)', dark: 'rgba(255, 255, 255, 0.16)' },
  grid: { light: 'rgba(0, 0, 0, 0.05)', dark: 'rgba(255, 255, 255, 0.07)' },
  primary: { light: '#1874cc', dark: '#60b5ff' },
  secondary: { light: '#00a240', dark: '#04b84c' },
  comparison: { light: '#8046d9', dark: '#ad7bf9' },
  highlight: { light: '#e25507', dark: '#fb6a22' },
  neutral: { light: '#8f8f8f', dark: '#8f8f8f' },
  danger: { light: '#e02e2a', dark: '#fa423e' },
  axis: { light: '#8a8a8a', dark: '#777777' },
  axisLabel: { light: '#666666', dark: '#aaaaaa' },
  link: { light: '#2563eb', dark: '#7cb7ff' },
} satisfies Record<string, Fallback>;

function pick(entry: Fallback, dark: boolean) {
  return dark ? entry.dark : entry.light;
}

let colorContext: CanvasRenderingContext2D | null | undefined;

export function readThemeColor(name: string, fallback: string) {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) return fallback;
  if (!/^(?:oklch|oklab|color|color-mix)\(/.test(value)) return value;
  if (colorContext === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    colorContext = canvas.getContext('2d', { willReadFrequently: true });
  }
  const context = colorContext;
  if (!context) return fallback;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = fallback;
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
}

function panelFallback(dark: boolean) {
  return dark ? '#212121' : '#ffffff';
}

export function chartPalette(dark: boolean): VizColors {
  return {
    text: readThemeColor('--foreground', pick(FALLBACK.text, dark)),
    muted: readThemeColor('--muted', pick(FALLBACK.muted, dark)),
    line: readThemeColor('--border', pick(FALLBACK.line, dark)),
    grid: readThemeColor('--separator', pick(FALLBACK.grid, dark)),
    surface: readThemeColor('--surface', panelFallback(dark)),
    primary: readThemeColor('--sc-chart-primary', pick(FALLBACK.primary, dark)),
    secondary: readThemeColor('--sc-data-2', pick(FALLBACK.secondary, dark)),
    comparison: readThemeColor('--sc-data-3', pick(FALLBACK.comparison, dark)),
    highlight: readThemeColor('--sc-data-4', pick(FALLBACK.highlight, dark)),
    baseline: readThemeColor('--default', pick(FALLBACK.neutral, dark)),
    success: readThemeColor('--sc-data-2', pick(FALLBACK.secondary, dark)),
    danger: readThemeColor('--sc-data-5', pick(FALLBACK.danger, dark)),
    axis: readThemeColor('--sc-chart-axis', pick(FALLBACK.axis, dark)),
    axisLabel: readThemeColor('--sc-chart-axis-label', pick(FALLBACK.axisLabel, dark)),
  };
}

export function frameColors(dark: boolean): VizFrameColors {
  const palette = chartPalette(dark);
  return {
    bg: palette.surface,
    fg: palette.text,
    muted: palette.muted,
    line: palette.line,
    grid: palette.grid,
    accent: readThemeColor('--sc-chart-primary', pick(FALLBACK.primary, dark)),
    accentSoft: `color-mix(in srgb, ${palette.primary} 14%, transparent)`,
    link: readThemeColor('--link', pick(FALLBACK.link, dark)),
    danger: palette.danger,
    gutter: readThemeColor('--sc-figure-gutter', 'clamp(0.75rem, 2.4vw, 1.125rem)'),
  };
}

/** Custom properties baked into sandboxed documents and drawing frames. */
export function vizVars(dark: boolean): string {
  const colors = frameColors(dark);
  return (
    `--viz-ink:${colors.fg};--viz-muted:${colors.muted};--viz-line:${colors.line};` +
    `--viz-accent:${colors.accent};--viz-accent-soft:${colors.accentSoft}`
  );
}
