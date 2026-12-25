/* Pure helpers shared by the simulation worker, the parameter scan card and
   its heatmap. Keeping axis generation and color mapping here makes the
   numeric grid and its visual encoding agree exactly and lets the worker
   stay DOM-free. */

export type HeatmapScale =
  | { kind: 'sequential'; min: number; max: number }
  | { kind: 'diverging'; min: number; max: number; bound: number };

export type HeatPalette = {
  sequential: readonly string[];
  negative: readonly string[];
  positive: readonly string[];
};

/* Sequential ramps use one blue hue, light -> dark in light mode and
   dark -> light on the dark surface. Diverging ramps share a neutral gray
   midpoint and two opposite arms with matched step counts. Values are the
   documented blue/red chart ramps; label contrast is checked per cell. */
export const HEAT_PALETTES: Readonly<Record<'light' | 'dark', HeatPalette>> = {
  light: {
    sequential: ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'],
    negative: ['#efefef', '#9dc8f7', '#519ced', '#1b64be', '#0e3d7e'],
    positive: ['#efefef', '#f4b1b1', '#e46666', '#bf2f2f', '#8f1d1d'],
  },
  dark: {
    sequential: ['#10233d', '#1757ac', '#257de0', '#519ced', '#84b9f3', '#cce3fd'],
    negative: ['#383838', '#1b4f8f', '#257de0', '#6aabf1', '#b6d5f8'],
    positive: ['#383838', '#7a2b2b', '#bf3d3d', '#ec6666', '#ffb3b3'],
  },
};

/** Evenly spaced grid values including both exact endpoints. */
export function scanAxis(min: number, max: number, count: number): number[] {
  if (
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !(min < max) ||
    !Number.isInteger(count) ||
    count < 2
  )
    return [];
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? max : min + ((max - min) * index) / (count - 1),
  );
}

export function heatmapScale(values: readonly (number | null)[]): HeatmapScale | null {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue;
    if (value < low) low = value;
    if (value > high) high = value;
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  if (low < 0 && high > 0) {
    const bound = Math.max(Math.abs(low), Math.abs(high));
    return { kind: 'diverging', min: -bound, max: bound, bound };
  }
  return { kind: 'sequential', min: low, max: high };
}

function hexChannels(hex: string): [number, number, number] {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function toHex(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
}

function interpolate(ramp: readonly string[], position: number) {
  const clamped = Math.max(0, Math.min(1, position));
  const scaled = clamped * (ramp.length - 1);
  const index = Math.min(ramp.length - 2, Math.floor(scaled));
  const weight = scaled - index;
  const from = hexChannels(ramp[index]!);
  const to = hexChannels(ramp[index + 1]!);
  return (
    '#' +
    [0, 1, 2]
      .map((channel) => toHex(from[channel]! + (to[channel]! - from[channel]!) * weight))
      .join('')
  );
}

export function heatColor(value: number, scale: HeatmapScale, dark: boolean): string {
  const palette = HEAT_PALETTES[dark ? 'dark' : 'light'];
  if (scale.kind === 'diverging') {
    const magnitude = Math.max(0, Math.min(1, Math.abs(value) / scale.bound));
    return interpolate(value < 0 ? palette.negative : palette.positive, magnitude);
  }
  const position = scale.max === scale.min ? 0.5 : (value - scale.min) / (scale.max - scale.min);
  return interpolate(palette.sequential, position);
}

export function heatLegendStops(scale: HeatmapScale, dark: boolean): string[] {
  const palette = HEAT_PALETTES[dark ? 'dark' : 'light'];
  if (scale.kind !== 'diverging') return [...palette.sequential];
  return [...[...palette.negative].reverse(), ...palette.positive.slice(1)];
}

export function heatLegendTicks(scale: HeatmapScale): number[] {
  return scale.kind === 'diverging' ? [scale.min, 0, scale.max] : [scale.min, scale.max];
}

function relativeLuminance(hex: string) {
  const channels = hexChannels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

export function contrastRatio(a: string, b: string) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Pick the readable in-cell ink for a heat color. */
export function heatLabelInk(background: string) {
  const white = contrastRatio(background, '#ffffff');
  const dark = contrastRatio(background, '#0b0b0b');
  return white >= dark ? '#ffffff' : '#0b0b0b';
}
