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
