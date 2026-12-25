import { describe, expect, it } from 'vitest';
import {
  HEAT_PALETTES,
  contrastRatio,
  heatColor,
  heatLabelInk,
  heatLegendStops,
  heatLegendTicks,
  heatmapScale,
  scanAxis,
} from './scanMath';

function luminance(hex: string) {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

describe('scanAxis', () => {
  it('includes exact endpoints at evenly spaced positions', () => {
    expect(scanAxis(1, 3, 5)).toEqual([1, 1.5, 2, 2.5, 3]);
    expect(scanAxis(0, 1, 3)).toEqual([0, 0.5, 1]);
    expect(scanAxis(0, 1, 3).at(-1)).toBe(1);
    expect(scanAxis(0, 1, 9)).toHaveLength(9);
  });

  it('rejects non-increasing, non-finite or undersized axes', () => {
    expect(scanAxis(1, 1, 3)).toEqual([]);
    expect(scanAxis(2, 1, 3)).toEqual([]);
    expect(scanAxis(0, 1, 1)).toEqual([]);
    expect(scanAxis(0, 1, 2.5)).toEqual([]);
    expect(scanAxis(0, Number.NaN, 3)).toEqual([]);
  });
});

describe('heatmapScale', () => {
  it('uses a sequential scale for nonnegative or one-sided values', () => {
    expect(heatmapScale([1, 2, null, 4])).toEqual({ kind: 'sequential', min: 1, max: 4 });
    expect(heatmapScale([-4, -1, -2])).toEqual({ kind: 'sequential', min: -4, max: -1 });
    expect(heatmapScale([null, Number.NaN])).toBeNull();
  });

  it('uses a symmetric diverging domain when values cross zero', () => {
    expect(heatmapScale([-2, 0, 5])).toEqual({
      kind: 'diverging',
      min: -5,
      max: 5,
      bound: 5,
    });
    expect(heatLegendTicks({ kind: 'diverging', min: -5, max: 5, bound: 5 })).toEqual([-5, 0, 5]);
    expect(heatLegendTicks({ kind: 'sequential', min: 1, max: 4 })).toEqual([1, 4]);
  });
});

describe('heatmap colors', () => {
  it('anchors sequential ramps at both ends and flips for the dark surface', () => {
    const scale = { kind: 'sequential' as const, min: 0, max: 10 };
    expect(heatColor(0, scale, false)).toBe(HEAT_PALETTES.light.sequential[0]);
    expect(heatColor(10, scale, false)).toBe(HEAT_PALETTES.light.sequential.at(-1));
    expect(heatColor(0, scale, true)).toBe(HEAT_PALETTES.dark.sequential[0]);
    expect(heatColor(10, scale, true)).toBe(HEAT_PALETTES.dark.sequential.at(-1));
    const flat = heatColor(5, { kind: 'sequential', min: 5, max: 5 }, false);
    expect(flat).not.toBe(HEAT_PALETTES.light.sequential[0]);
    expect(flat).not.toBe(HEAT_PALETTES.light.sequential.at(-1));
    expect(flat).toBe(heatColor(4, { kind: 'sequential', min: 5, max: 5 }, false));
  });

  it('keeps zero on the neutral midpoint of a diverging scale', () => {
    const scale = { kind: 'diverging' as const, min: -4, max: 4, bound: 4 };
    expect(heatColor(0, scale, false)).toBe('#efefef');
    expect(heatColor(0, scale, true)).toBe('#383838');
    expect(heatColor(-4, scale, false)).toBe(HEAT_PALETTES.light.negative.at(-1));
    expect(heatColor(4, scale, false)).toBe(HEAT_PALETTES.light.positive.at(-1));
    expect(heatColor(2, scale, false)).not.toBe(heatColor(-2, scale, false));
    expect(heatLegendStops(scale, false)).toHaveLength(HEAT_PALETTES.light.negative.length * 2 - 1);
  });

  it('keeps every ramp monotonic in luminance', () => {
    for (const [mode, palette] of Object.entries(HEAT_PALETTES)) {
      const increasing = mode === 'dark';
      const monotonic = (hexes: readonly string[]) => {
        const values = hexes.map(luminance);
        return values.every((value, index) =>
          index === 0 ? true : increasing ? value > values[index - 1]! : value < values[index - 1]!,
        );
      };
      expect(monotonic(palette.sequential)).toBe(true);
      expect(monotonic(palette.negative)).toBe(true);
      expect(monotonic(palette.positive)).toBe(true);
    }
  });

  it('chooses readable in-cell ink across sampled colors', () => {
    for (const dark of [false, true]) {
      const palette = HEAT_PALETTES[dark ? 'dark' : 'light'];
      for (const [scale, value] of [
        [{ kind: 'sequential' as const, min: 0, max: 1 }, 0],
        [{ kind: 'sequential' as const, min: 0, max: 1 }, 0.25],
        [{ kind: 'sequential' as const, min: 0, max: 1 }, 0.5],
        [{ kind: 'sequential' as const, min: 0, max: 1 }, 0.75],
        [{ kind: 'sequential' as const, min: 0, max: 1 }, 1],
        [{ kind: 'diverging' as const, min: -1, max: 1, bound: 1 }, -0.6],
        [{ kind: 'diverging' as const, min: -1, max: 1, bound: 1 }, 0.6],
      ] as const) {
        const fill = heatColor(value, scale, dark);
        const ink = heatLabelInk(fill);
        expect(contrastRatio(fill, ink)).toBeGreaterThanOrEqual(4.5);
      }
      expect(palette.sequential.length).toBeGreaterThan(2);
    }
  });
});
