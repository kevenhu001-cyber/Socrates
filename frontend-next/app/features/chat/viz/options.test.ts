import { describe, expect, it } from 'vitest';
import { optionForChart } from './options';
import { chartPalette } from './themeColors';
import type { SampledView } from '../surface/simulation/protocol';
import type { VizSpec } from './spec';

type Option = Record<string, unknown>;

const palette = () => chartPalette(false);

const spec = (template: string, payload: Record<string, unknown>): VizSpec => ({
  version: 1,
  template,
  title: 'T',
  payload,
});

const axes = (option: Option) => ({
  xAxis: option.xAxis as Option,
  yAxis: option.yAxis as Option,
  series: option.series as Option[],
});

describe('functionChartOption', () => {
  it('keeps a narrow domain instead of rescaling to absolute coordinates', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'x^2', domain: [1000, 1001] }] }),
      palette(),
      false,
    );
    const { xAxis } = axes(option);
    expect(xAxis.min).toBe(1000);
    expect(xAxis.max).toBe(1001);
    const format = (xAxis.axisLabel as Option).formatter as (v: number) => string;
    /* Ticks must differ across a unit-wide window. */
    expect(format(1000.2)).not.toBe(format(1000.8));
    expect(format(1000.25)).toBe('1000.25');
  });

  it('keeps a narrow smooth peak the uniform grid would clip', () => {
    const option = optionForChart(
      spec('function', {
        functions: [{ expression: '1/(1+10000000*(x-0.125)^2)', domain: [-1, 1] }],
      }),
      palette(),
      false,
    );
    const { yAxis, series } = axes(option);
    const ys = (series[0].data as [number, number | null][]).flatMap((p) =>
      p[1] === null ? [] : [p[1]],
    );
    /* The apex is real and the y axis leaves headroom for it. */
    expect(Math.max(...ys)).toBeGreaterThan(0.999);
    expect(yAxis.max as number).toBeGreaterThanOrEqual(1);
  });

  it('breaks a function chart at a pole instead of drawing across it', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: '1/x', domain: [-1, 1] }] }),
      palette(),
      false,
    );
    const { yAxis, series } = axes(option);
    const data = series[0].data as [number, number | null][];
    /* The uniform neighbours survive, with a gap between them. */
    expect(data.some((p) => p[1] === null && Math.abs(p[0]) < 0.01)).toBe(true);
    for (let i = 1; i < data.length; i++)
      expect(
        !(data[i - 1][1] !== null && data[i][1] !== null && data[i - 1][0] < 0 && data[i][0] > 0),
      ).toBe(true);
    /* The axis must not be stretched to pole-side infinity. */
    expect((yAxis.max as number) - (yAxis.min as number)).toBeLessThan(100);
  });

  it('shows a symbol for a single isolated valid point', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'sqrt(1-x^2)', domain: [1, 2] }] }),
      palette(),
      false,
    );
    const { series } = axes(option);
    /* Only x=1 lands inside the circle → exactly one finite value. */
    expect((series[0].data as [number, number | null][]).filter((p) => p[1] !== null)).toHaveLength(
      1,
    );
    expect(series[0].showSymbol).toBe(true);
    expect(series[0].symbolSize).toBe(6);
  });

  it('does not mark (1, 0) or x=0 on a shifted log', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'ln(x+5)' }] }),
      palette(),
      false,
    );
    const [series] = axes(option).series;
    expect((series.markPoint as Option).data).toEqual([]);
    expect((series.markLine as Option).data).toEqual([]);
  });

  it('does not mark a bare log whose domain stays positive beyond x=1', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'ln(x)', domain: [2, 8] }] }),
      palette(),
      false,
    );
    const [series] = axes(option).series;
    expect((series.markPoint as Option).data).toEqual([]);
    expect((series.markLine as Option).data).toEqual([]);
  });

  it('marks only the bare log series when several are plotted', () => {
    const option = optionForChart(
      spec('function', {
        functions: [{ expression: 'x' }, { expression: 'ln(x)' }],
      }),
      palette(),
      false,
    );
    const [first, second] = axes(option).series;
    expect((first.markPoint as Option).data).toEqual([]);
    expect((first.markLine as Option).data).toEqual([]);
    expect((second.markPoint as Option).data as Array<{ coord: number[] }>).toEqual([
      expect.objectContaining({ coord: [1, 0] }),
    ]);
    expect((second.markLine as Option).data).toEqual([expect.objectContaining({ xAxis: 0 })]);
  });

  it('keeps the (1, 0) callout and the x=0 asymptote for a bare ln(x)', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'ln(x)' }] }),
      palette(),
      false,
    );
    const { xAxis, series } = axes(option);
    expect(xAxis.min).toBe(0);
    expect((series[0].markPoint as Option).data).toEqual([
      expect.objectContaining({ coord: [1, 0] }),
    ]);
    expect((series[0].markLine as Option).data).toEqual([expect.objectContaining({ xAxis: 0 })]);
  });

  it('shows a dash for null tooltip values rather than a fabricated zero', () => {
    const option = optionForChart(
      spec('function', { functions: [{ expression: 'x' }] }),
      palette(),
      false,
    );
    const format = (option.tooltip as Option).valueFormatter as (v: unknown) => string;
    expect(format(null)).toBe('-');
    expect(format(Number.NaN)).toBe('-');
    expect(format(1.5)).toBe('1.5');
  });
});

describe('cartesian grid label containment', () => {
  it('uses the current ECharts outer-bounds API instead of containLabel', () => {
    const charts = [
      spec('function', { functions: [{ expression: 'x' }] }),
      spec('scatter', { series: [{ data: [[1, 2]] }] }),
      spec('line', { categories: ['A'], series: [{ data: [1] }] }),
      spec('heatmap', { xCategories: ['x'], yCategories: ['y'], values: [[1]] }),
    ];
    for (const chart of charts) {
      const grid = optionForChart(chart, palette(), false).grid as Option;
      expect(grid.containLabel).toBeUndefined();
      expect(grid.outerBoundsMode).toBe('same');
      expect(grid.outerBoundsContain).toBe('axisLabel');
    }
  });
});

const plotView = (overrides: Partial<Extract<SampledView, { kind: 'plot' }>> = {}) =>
  ({
    kind: 'plot',
    x: [0, 4],
    y: [-2, 2],
    curves: [],
    markers: [],
    ...overrides,
  }) as Extract<SampledView, { kind: 'plot' }>;

const demoOption = (plot: Extract<SampledView, { kind: 'plot' }>) =>
  optionForChart(
    spec('demonstrationPlot', plot as unknown as Record<string, unknown>),
    palette(),
    false,
  );

describe('demonstrationPlotOption stems', () => {
  const stemCurve = (points: Array<[number, number | null]>) => ({
    label: 's',
    interpolation: 'stem' as const,
    points,
  });

  it('draws stems as baseline-tip-gap triplets from the visible axis floor', () => {
    const option = demoOption(
      plotView({
        y: [-1, 2],
        curves: [
          stemCurve([
            [0, -1],
            [1, 1.5],
            [2, null],
          ]),
        ],
      }),
    );
    const [series] = axes(option).series;
    expect(series.type).toBe('line');
    expect(series.data).toEqual([
      [0, 0],
      [0, -1],
      [0, null],
      [1, 0],
      [1, 1.5],
      [1, null],
    ]);
    expect(series.connectNulls).toBe(false);
    expect(series.showSymbol).toBe(true);
    const size = series.symbolSize as (v: unknown, p: { dataIndex: number }) => number;
    expect(size(null, { dataIndex: 0 })).toBe(0);
    expect(size(null, { dataIndex: 1 })).toBe(5);
    expect(size(null, { dataIndex: 2 })).toBe(0);
    expect((series.lineStyle as Option).width).toBe(1.5);
  });

  it('uses the lower bound as the stem baseline on a log axis', () => {
    const option = demoOption(
      plotView({ y: [0.1, 10], yScale: 'log', curves: [stemCurve([[1, 4]])] }),
    );
    const [series] = axes(option).series;
    expect(series.data).toEqual([
      [1, 0.1],
      [1, 4],
      [1, null],
    ]);
  });

  it('clamps the stem baseline to the visible positive range', () => {
    const option = demoOption(plotView({ y: [1, 3], curves: [stemCurve([[0, 2]])] }));
    const [series] = axes(option).series;
    expect(series.data).toEqual([
      [0, 1],
      [0, 2],
      [0, null],
    ]);
  });

  it('reports only tip values in the stem tooltip', () => {
    const option = demoOption(plotView({ curves: [stemCurve([[0, 1]])] }));
    const [series] = axes(option).series;
    const format = (series.tooltip as Option).formatter as (p: {
      seriesName?: string;
      dataIndex: number;
      value: [number, number | null];
    }) => string;
    expect(format({ seriesName: 's', dataIndex: 0, value: [0, 0] })).toBe('');
    expect(format({ seriesName: 's', dataIndex: 2, value: [0, null] })).toBe('');
    /* Same markup as any scatter point: name, x and the real tip value. */
    expect(format({ seriesName: 's', dataIndex: 1, value: [0, 1] })).toBe('s<br>x: 0<br>y: 1');
  });

  it('leaves ordinary curves untouched', () => {
    const option = demoOption(
      plotView({
        curves: [
          {
            label: 'l',
            points: [
              [0, 1],
              [1, 2],
            ],
          },
        ],
      }),
    );
    const [series] = axes(option).series;
    expect(series.type).toBe('line');
    expect(series.data).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(series.showSymbol).toBe(false);
    expect(series.symbolSize).toBe(5);
    expect((series.lineStyle as Option).width).toBe(2);
    expect(series.tooltip).toBeUndefined();
  });

  it('hides overlapping labels on both axes', () => {
    const option = demoOption(plotView());
    const { xAxis, yAxis } = axes(option);
    expect((xAxis.axisLabel as Option).hideOverlap).toBe(true);
    expect((yAxis.axisLabel as Option).hideOverlap).toBe(true);
  });
});

describe('function analysis rendering', () => {
  const analysisOption = (payload: Record<string, unknown>) =>
    optionForChart(spec('function', payload), palette(), false);

  it('marks zeros and extrema numerically on the first series', () => {
    const option = analysisOption({
      functions: [{ expression: 'x^2-2', domain: [-2, 2.5] }],
      analysis: { zeros: true, extrema: true },
    });
    const first = axes(option).series[0];
    const points = ((first.markPoint as Option).data as Option[]) ?? [];
    /* Zeros at ±√2 and the minimum at (0, -2) all arrive as points. */
    const labels = points.map((p) => String((p.label as Option)?.formatter ?? ''));
    expect(labels.some((l) => l.includes('1.414'))).toBe(true);
    expect(labels.some((l) => l.includes('-1.414'))).toBe(true);
    expect(labels.some((l) => l.includes('(0, -2)'))).toBe(true);
    const coords = points.map((p) => p.coord as number[]);
    const root = coords.find((c) => Math.abs(c[0] - Math.SQRT2) < 1e-6);
    expect(root).toBeTruthy();
    expect(Math.abs((root as number[])[1])).toBeLessThan(1e-6);
  });

  it('never marks a pole as a zero', () => {
    const option = analysisOption({
      functions: [{ expression: '1/x', domain: [-1, 1] }],
      analysis: { zeros: true, extrema: true },
    });
    const first = axes(option).series[0];
    expect(((first.markPoint as Option) ?? {}).data ?? []).toEqual([]);
  });

  it('marks intersections of two curves', () => {
    const option = analysisOption({
      functions: [
        { expression: 'x', domain: [-1, 2] },
        { expression: 'x^2', domain: [-1, 2] },
      ],
      analysis: { intersections: true },
    });
    const points = (axes(option).series[0].markPoint as Option)?.data as Option[];
    const xs = points.map((p) => (p.coord as number[])[0]).sort((a, b) => a - b);
    expect(xs.length).toBe(2);
    expect(Math.abs(xs[0])).toBeLessThan(1e-6);
    expect(Math.abs(xs[1] - 1)).toBeLessThan(1e-6);
  });

  it('draws tangents as dashed segments with the slope label', () => {
    const option = analysisOption({
      functions: [{ expression: 'x^2', domain: [-2, 2] }],
      analysis: { tangents: [{ x: 1 }] },
    });
    const first = axes(option).series[0];
    const segments = ((first.markLine as Option).data as unknown[]) ?? [];
    const pair = segments.find((entry) => Array.isArray(entry)) as Option[];
    expect(pair).toBeTruthy();
    /* Tangent of x^2 at x=1: slope 2 through (1,1) — endpoints at ±2. */
    const [start, end] = pair;
    const [sx, sy] = start.coord as number[];
    const [ex, ey] = end.coord as number[];
    expect(sx).toBe(-2);
    expect(ex).toBe(2);
    expect(Math.abs(sy - -5)).toBeLessThan(1e-4); // 1 + 2*(-2-1)
    expect(Math.abs(ey - 3)).toBeLessThan(1e-4); // 1 + 2*(2-1)
    expect(String((start.label as Option)?.formatter ?? '')).toContain('k≈2');
    /* The touch point is marked too. */
    const points = (first.markPoint as Option).data as Option[];
    expect(points.some((p) => Math.abs((p.coord as number[])[0] - 1) < 1e-9)).toBe(true);
  });

  it('shades integrals with the computed value', () => {
    const option = analysisOption({
      functions: [{ expression: 'x^2', domain: [-2, 2] }],
      analysis: { integrals: [{ from: 0, to: 1 }] },
    });
    const areas = (axes(option).series[0].markArea as Option)?.data as Array<[Option, Option]>;
    expect(areas?.length).toBe(1);
    const [start, end] = areas[0];
    expect(start.xAxis).toBe(0);
    expect(end.xAxis).toBe(1);
    expect(String((start.label as Option)?.formatter ?? '')).toContain('0.3333');
  });

  it('recomputes against the bound expression, not the template', () => {
    /* The surface substitutes slider state before render; analysis must
       follow the substituted curve. With a=2 the parabola 2x²-8 has zeros
       at ±2 — a stale-formula computation would miss them. */
    const option = analysisOption({
      functions: [{ expression: '2*x^2-8', domain: [-3, 3] }],
      analysis: { zeros: true },
    });
    const points = (axes(option).series[0].markPoint as Option).data as Option[];
    const xs = points.map((p) => Math.abs((p.coord as number[])[0]));
    expect(xs.every((x) => Math.abs(x - 2) < 1e-6)).toBe(true);
  });

  it('stays silent when analysis is absent or malformed', () => {
    /* The series carries empty mark collections even with nothing to show:
       they clear stale callouts when a bound panel re-renders. */
    const plain = analysisOption({ functions: [{ expression: 'x^2', domain: [-2, 2] }] });
    expect((axes(plain).series[0].markPoint as Option)?.data ?? []).toEqual([]);
    const junk = analysisOption({
      functions: [{ expression: 'x^2', domain: [-2, 2] }],
      analysis: { zeros: 'yes', tangents: [{ x: 'oops' }], integrals: 'nope' },
    });
    expect((axes(junk).series[0].markPoint as Option)?.data ?? []).toEqual([]);
    expect((axes(junk).series[0].markArea as Option)?.data ?? []).toEqual([]);
  });

  it('keeps authored annotations alongside computed marks', () => {
    const option = analysisOption({
      functions: [{ expression: 'x^2', domain: [-2, 2] }],
      annotations: [{ kind: 'line', axis: 'x', value: 0.5, label: 'authored' }],
      analysis: { zeros: true },
    });
    const first = axes(option).series[0];
    expect((first.markPoint as Option).data).toBeTruthy();
    const lines = (first.markLine as Option).data as unknown[];
    expect(lines.some((entry) => !Array.isArray(entry) && (entry as Option).xAxis === 0.5)).toBe(
      true,
    );
  });
});

describe('inline point series', () => {
  const seriesFor = (kind: string, data: (number | null)[], live = true) => {
    const view = spec(kind, {
      categories: data.map((_, index) => String(index)),
      series: [{ data }],
    });
    return axes(optionForChart(view, palette(), false, undefined, undefined, live)).series[0];
  };

  it('labels short sequences consistently with the readout and retains full data', () => {
    for (const kind of ['bar', 'line']) {
      const data = [10, 7.5, 2.373046875];
      const series = seriesFor(kind, data);
      expect(series.data).toEqual(data);
      const label = series.label as { formatter: (point: { value: number }) => string };
      expect(label.formatter({ value: data[2] })).toBe('2.37');
      expect(label.formatter({ value: 0.00001 })).toBe('1.0e-5');
    }
    expect(seriesFor('line', [1, 2]).showSymbol).toBe(true);
  });

  it('preserves gaps and labels a real zero only', () => {
    const data = [12, null, 0, null, 18];
    for (const kind of ['line', 'bar']) {
      const series = seriesFor(kind, data);
      expect(series.data).toEqual(data);
      if (kind === 'line') expect(series.connectNulls).toBe(false);
      const label = series.label as { formatter: (point: { value: number | null }) => string };
      expect(label.formatter({ value: null })).toBe('');
      expect(label.formatter({ value: 0 })).toBe('0');
    }
  });

  it('does not clutter larger or standalone plots', () => {
    expect(
      seriesFor(
        'line',
        Array.from({ length: 18 }, (_, i) => i),
      ).label,
    ).toBeUndefined();
    expect(seriesFor('bar', [1, 2], false).label).toBeUndefined();
  });
});
