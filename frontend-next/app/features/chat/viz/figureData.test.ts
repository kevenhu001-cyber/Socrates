import { describe, expect, it } from 'vitest';
import { figureData } from './figureData.ts';
import type { VizSpec } from './spec.ts';

const labels = { category: 'Category', value: 'Value', series: 'Series' };

function spec(template: string, payload: Record<string, unknown>): VizSpec {
  return { version: 1, template, payload } as VizSpec;
}

describe('figureData', () => {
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
});
