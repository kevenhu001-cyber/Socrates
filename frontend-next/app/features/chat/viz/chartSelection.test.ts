import { describe, expect, it } from 'vitest';
import { navigableIndices, nextNavSelection } from './chartSelection';
import type { VizSpec } from './spec';

const spec = (template: string, payload: Record<string, unknown>): VizSpec => ({
  version: 1,
  template,
  title: 'T',
  payload,
});

const fnSpec = spec('function', { functions: [{ expression: 'x' }] });
const stemSpec = spec('demonstrationPlot', {
  curves: [{ label: 's', interpolation: 'stem' }],
});

describe('navigableIndices', () => {
  it('skips null gap separators on function charts', () => {
    const data = [
      [-1, 1],
      [0, null],
      [1, 1],
    ];
    expect(navigableIndices(fnSpec, 0, data)).toEqual([0, 2]);
  });

  it('keeps only stem tips — indices 1, 4, 7 … — with finite values', () => {
    const data = [
      [0, 0],
      [0, 2],
      [0, null],
      [1, 0],
      [1, 3],
      [1, null],
      [2, 0],
      [2, null],
      [2, null],
    ];
    expect(navigableIndices(stemSpec, 0, data)).toEqual([1, 4]);
  });

  it('rejects malformed vertices, not just null y', () => {
    const data: unknown[] = [[0, 1], [1, null], 'x', [2], null, [3, 4]];
    expect(navigableIndices(fnSpec, 0, data)).toEqual([0, 5]);
  });

  it('leaves categorical charts untouched', () => {
    const bar = spec('bar', { series: [{ name: 's', data: [1, 2] }] });
    expect(navigableIndices(bar, 0, [1, 2, 3])).toEqual([0, 1, 2]);
  });
});

describe('nextNavSelection', () => {
  const series = [
    {
      name: 'a',
      data: [
        [0, null],
        [1, 1],
        [2, 2],
        [3, null],
      ],
    },
    { name: 'empty', data: [[0, null]] },
    {
      name: 'b',
      data: [
        [0, 5],
        [1, 6],
      ],
    },
  ];

  it('navigates valid points and clamps', () => {
    let sel = nextNavSelection('ArrowRight', null, series, fnSpec);
    expect(sel).toMatchObject({ series: 0, point: 1, ordinal: 0, count: 2 });
    sel = nextNavSelection('ArrowRight', sel, series, fnSpec);
    expect(sel).toMatchObject({ point: 2, ordinal: 1 });
    sel = nextNavSelection('ArrowRight', sel, series, fnSpec);
    expect(sel).toMatchObject({ point: 2, ordinal: 1 });
    sel = nextNavSelection('ArrowLeft', sel, series, fnSpec);
    expect(sel).toMatchObject({ point: 1, ordinal: 0 });
  });

  it('Home/End jump across the valid list, not the raw data', () => {
    const home = nextNavSelection('Home', null, series, fnSpec);
    expect(home).toMatchObject({ series: 0, point: 1, ordinal: 0, count: 2 });
    const end = nextNavSelection('End', null, series, fnSpec);
    expect(end).toMatchObject({ point: 2, ordinal: 1 });
  });

  it('vertical arrows skip empty series and clamp at the ends', () => {
    let sel = nextNavSelection('ArrowRight', null, series, fnSpec);
    sel = nextNavSelection('ArrowDown', sel, series, fnSpec);
    expect(sel).toMatchObject({ series: 2, point: 0, ordinal: 0, count: 2 });
    sel = nextNavSelection('ArrowDown', sel, series, fnSpec);
    expect(sel).toMatchObject({ series: 2 });
    sel = nextNavSelection('ArrowUp', sel, series, fnSpec);
    expect(sel).toMatchObject({ series: 0 });
  });

  it('vertical arrows keep the same real ordinal, clamped to the target', () => {
    let sel = nextNavSelection('End', null, series, fnSpec); // series 0, ordinal 1
    sel = nextNavSelection('ArrowDown', sel, series, fnSpec);
    expect(sel).toMatchObject({ series: 2, point: 1, ordinal: 1 });
    const wide = [
      { name: 'a', data: [[0, 1]] },
      {
        name: 'b',
        data: [
          [0, 1],
          [1, 2],
          [2, 3],
        ],
      },
    ];
    sel = nextNavSelection('ArrowDown', { series: 0, point: 0 }, wide, fnSpec);
    expect(sel).toMatchObject({ series: 1, point: 0, ordinal: 0 });
  });

  it('navigates stem tips by ordinal', () => {
    const data: unknown[] = [];
    for (let i = 0; i < 4; i++) data.push([i, 0], [i, i + 1], [i, null]);
    const stem = [{ name: 's', data }];
    let sel = nextNavSelection('Home', null, stem, stemSpec);
    expect(sel).toMatchObject({ point: 1, ordinal: 0, count: 4 });
    sel = nextNavSelection('End', sel, stem, stemSpec);
    expect(sel).toMatchObject({ point: 10, ordinal: 3 });
  });

  it('returns null when nothing is selectable', () => {
    expect(nextNavSelection('ArrowRight', null, [{ data: [[0, null]] }], fnSpec)).toBeNull();
    expect(nextNavSelection('ArrowRight', null, [], fnSpec)).toBeNull();
  });
});
