import { describe, expect, it } from 'vitest';
import { plotSamples } from './plotSamples';

describe('plotSamples', () => {
  it('samples both sides of a reset, including a reset at the displayed endpoint', () => {
    const times = plotSamples(0, 1.15, 4, false, [0.575, 1.15, 2]);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBe(1.15);
    for (const event of [0.575, 1.15]) {
      const index = times.indexOf(event);
      expect(index).toBeGreaterThan(0);
      expect(times[index - 1]).toBeLessThan(event);
      expect(times[index - 1]).toBeCloseTo(event, 14);
    }
  });

  it('retains event samples and exact log bounds within the overall point cap', () => {
    const events = Array.from({ length: 128 }, (_, index) => index + 2);
    const times = plotSamples(0.01, 1e3, 8196, true, events);
    expect(times.length).toBeLessThanOrEqual(2049);
    expect(times[0]).toBe(0.01);
    expect(times.at(-1)).toBe(1e3);
    for (const event of events) expect(times).toContain(event);
    expect(plotSamples(0, 0, 121, false)).toEqual([0]);
  });
});
