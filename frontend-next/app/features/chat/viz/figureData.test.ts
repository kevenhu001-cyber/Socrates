import { describe, expect, it } from 'vitest';
import { figureData } from './figureData.ts';
import type { VizSpec } from './spec.ts';

const labels = { category: 'Category', value: 'Value', series: 'Series' };

function spec(template: string, payload: Record<string, unknown>): VizSpec {
  return { version: 1, template, payload } as VizSpec;
}

describe('figureData', () => {
  it('keeps missing categories distinct from an observed zero', () => {
    const data = figureData(spec('line', {
      categories: ['08:00', '09:00', '10:00', '11:00', '12:00'],
      series: [{ data: [12, null, 0, null, 18] }],
    }), labels);
    expect(data?.rows).toEqual([
      ['08:00', '12'], ['09:00', ''], ['10:00', '0'], ['11:00', ''], ['12:00', '18'],
    ]);
  });

  it('preserves represented measurement precision in chart data and CSV rows', () => {
    const data = figureData(spec('line', {
      categories: ['A', 'B', 'Small', 'Large', 'Zero', 'Missing', 'Reported'],
      series: [{ data: [1.000000000001, 1.000000000002, 6.62607015e-34, 1e100, 0, null, '1.2300'] }],
    }), labels);
    expect(data?.rows).toEqual([
      ['A', '1.000000000001'], ['B', '1.000000000002'],
      ['Small', '6.62607015e-34'], ['Large', '1e+100'],
      ['Zero', '0'], ['Missing', ''], ['Reported', '1.2300'],
    ]);
  });

  it('tabulates a radar payload by indicator and series', () => {
    const data = figureData(
      spec('radar', {
        indicators: [{ name: 'Speed' }, { name: 'Power' }],
        series: [
          { name: 'A', data: [1, 2] },
          { name: 'B', data: [3, 4] },
        ],
      }),
      labels,
    );
    expect(data).toEqual({
      headings: ['Category', 'A', 'B'],
      rows: [
        ['Speed', '1', '3'],
        ['Power', '2', '4'],
      ],
    });
  });

  it('tabulates geometry shapes with their coordinates', () => {
    const data = figureData(
      spec('geometry', {
        shapes: [{ type: 'point', at: [1, 2], label: 'P' }],
      }),
      labels,
    );
    expect(data?.headings).toEqual(['Shape', 'Label', 'Coordinates']);
    expect(data?.rows).toEqual([['point', 'P', '[1,2]']]);
  });

  it('keeps a detail column for item lists that carry one', () => {
    const data = figureData(
      spec('timeline', {
        items: [{ label: 'Start', value: 1, detail: 'First event' }],
      }),
      labels,
    );
    expect(data).toEqual({
      headings: ['Category', 'Value', 'Series'],
      rows: [['Start', '1', 'First event']],
    });
  });

  it('shows real measured rows on both sides of a function gap', () => {
    const data = figureData(
      spec('function', {
        functions: [{ expression: '1/x', domain: [-1, 1] }],
      }),
      labels,
    );
    expect(data?.rows).toHaveLength(160);
    const numeric = data!.rows
      .filter((row) => row[1] !== '' && row[2] !== '')
      .map((row) => ({ x: Number(row[1]), y: Number(row[2]) }))
      .filter((row) => Number.isFinite(row.x) && Number.isFinite(row.y));
    const xLeft = Math.max(...numeric.filter((r) => r.x < 0).map((r) => r.x));
    const xRight = Math.min(...numeric.filter((r) => r.x > 0).map((r) => r.x));
    /* The pole is at x=0: both neighbouring samples are real measurements
       with large opposite-sign magnitudes, not renderer artefacts. */
    expect(xLeft).toBeLessThan(0);
    expect(xRight).toBeGreaterThan(0);
    expect(numeric.find((r) => r.x === xLeft)!.y).toBeLessThan(-100);
    expect(numeric.find((r) => r.x === xRight)!.y).toBeGreaterThan(100);
  });
});
