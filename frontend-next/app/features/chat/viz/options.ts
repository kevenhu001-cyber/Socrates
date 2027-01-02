/* Theme-aware ECharts options derived from normalized visualization specs. */
import { color as chartColor } from 'echarts/core';
import { numericLineAxis } from '@socrates/core/visualizationNormalize';
import {
  derivative,
  findExtrema,
  findIntersections,
  findZeros,
  integrate,
} from '@socrates/core/functionAnalysis';
import { sampleFunction, type FunctionPoint } from '@socrates/core/visualizationMath';
import { categoryAxisLayout, formatCategoryLabel, truncateLabel } from './labels';
import type { Point, SampledView } from '../surface/simulation/protocol';
import { formatMetricValue } from '../surface/simulation/valueFormat';
import type { VizSpec } from './spec';

/** Concrete colours resolved from CSS variables at mount time. */
export interface VizColors {
  text: string;
  muted: string;
  line: string;
  grid: string;
  surface: string;
  primary: string;
  secondary: string;
  comparison: string;
  highlight: string;
  baseline: string;
  /** Annotation roles beyond the series ramp. */
  success: string;
  danger: string;
  /** Quiet structural ink used by schematic teaching plots. */
  axis: string;
  axisLabel: string;
}

/** ECharts options are data, not a typed surface in this repo. */
type ChartOption = Record<string, unknown>;

interface NormalizedFunctionSeries {
  name: string;
  role?: string;
  data: FunctionPoint[];
  /** Bare `ln(x)`/`log(x)` — only these keep the automatic (1, 0) callout. */
  bareLog: boolean;
  domain: [number, number];
  /** Authored domain, when the spec gave one — readout 'Outside domain' check. */
  authoredDomain?: [number, number];
  finiteCount: number;
  /** Exact evaluator from the sampler — the readout evaluates entered x. */
  evaluator: (x: number) => number;
}

export function colorFor(role: string | undefined, index: number, colors: VizColors): string {
  const byRole = role ? (colors as unknown as Record<string, string>)[role] : undefined;
  if (byRole) return byRole;
  return [colors.primary, colors.secondary, colors.comparison, colors.highlight, colors.baseline][
    index % 5
  ];
}

function escapeTooltip(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, function (char) {
    return (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<
        string,
        string
      >
    )[char];
  });
}

function withAlpha(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const value = hex[1]!;
    const full =
      value.length === 3
        ? value
            .split('')
            .map((part) => part + part)
            .join('')
        : value;
    const channels = [0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16));
    return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(color);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  return color;
}

/* A line's fill fades from its own colour to transparent so the curve stays
   the strongest mark on the canvas. */
function softArea(color: string) {
  return {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: withAlpha(color, 0.16) },
      { offset: 1, color: withAlpha(color, 0) },
    ],
  };
}

/* Declarative chart inputs (surface payloads) may ask for a
   currency or percent readout. Everything else keeps the engine default. */
function chartValueFormatter(payload: VizSpec['payload']) {
  if (payload.valueFormat === 'percent')
    return (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) ? `${Number(value.toFixed(2))}%` : '-';
  if (payload.valueFormat !== 'currency') return undefined;
  const currency =
    typeof payload.currency === 'string' && /^[a-z]{3}$/i.test(payload.currency)
      ? payload.currency.toUpperCase()
      : 'USD';
  const format = new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
  return (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? format.format(value) : '-';
}

type AnalysisMark = Record<string, unknown>;

/* Compact teaching-label numbers: 4 significant digits without trailing
   noise, language-neutral because the marks are pure mathematics. */
function analysisNumber(value: number): string {
  /* Bisection lands within 1e-12 of a clean root — a teaching label must
     read (0, -2), not (4.663e-12, -2). */
  if (Math.abs(value) < 1e-9) return '0';
  return String(Number(value.toPrecision(4)));
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/* Numerical analysis of the sampled curves: zeros, extrema, intersections,
   tangent lines and integral areas, all computed from the exact evaluators
   the sampler already built — so a bound slider re-renders the marks with
   the curve, never against a stale formula. Results use the annotation
   vocabulary (plus the internal 'segment' kind for tangent lines), which
   keeps every mark inside the existing markPoint/markLine/markArea paint
   channels. */
function computeAnalysisMarks(
  seriesList: NormalizedFunctionSeries[],
  raw: unknown,
): AnalysisMark[] {
  if (!raw || typeof raw !== 'object' || !seriesList.length) return [];
  const request = raw as Record<string, unknown>;
  const marks: AnalysisMark[] = [];
  const first = seriesList[0];

  if (request.zeros === true)
    for (const item of seriesList)
      for (const x of findZeros(item.evaluator, item.domain[0], item.domain[1]))
        marks.push({
          kind: 'point',
          x,
          y: item.evaluator(x) || 0,
          label: `x≈${analysisNumber(x)}`,
          color: 'highlight',
        });

  if (request.extrema === true)
    for (const item of seriesList)
      for (const ex of findExtrema(item.evaluator, item.domain[0], item.domain[1]))
        marks.push({
          kind: 'point',
          x: ex.x,
          y: ex.y,
          label: `(${analysisNumber(ex.x)}, ${analysisNumber(ex.y)})`,
          color: 'success',
        });

  if (request.intersections === true)
    for (let i = 0; i < seriesList.length; i++)
      for (let j = i + 1; j < seriesList.length; j++) {
        const a = seriesList[i],
          b = seriesList[j];
        const lo = Math.max(a.domain[0], b.domain[0]);
        const hi = Math.min(a.domain[1], b.domain[1]);
        if (!(lo < hi)) continue;
        for (const point of findIntersections(a.evaluator, b.evaluator, lo, hi))
          marks.push({
            kind: 'point',
            x: point.x,
            y: point.y,
            label: `(${analysisNumber(point.x)}, ${analysisNumber(point.y)})`,
            color: 'danger',
          });
      }

  if (Array.isArray(request.tangents))
    for (const entry of request.tangents.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const x0 = finiteNumber(record.x);
      if (x0 === null) continue;
      const item = first;
      const y0 = item.evaluator(x0);
      const slope = derivative(item.evaluator, x0);
      if (!Number.isFinite(y0) || slope === null) continue;
      /* The segment spans the curve's own domain so the line reads as the
         tangent without outrunning the plot. */
      const x1 = item.domain[0],
        x2 = item.domain[1];
      const label =
        typeof record.label === 'string' ? (record.label as string) : `k≈${analysisNumber(slope)}`;
      marks.push({
        kind: 'segment',
        x1,
        y1: y0 + slope * (x1 - x0),
        x2,
        y2: y0 + slope * (x2 - x0),
        label,
        color: 'secondary',
      });
      marks.push({ kind: 'point', x: x0, y: y0, color: 'secondary' });
    }

  if (Array.isArray(request.integrals))
    for (const entry of request.integrals.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const from = finiteNumber(record.from);
      const to = finiteNumber(record.to);
      if (from === null || to === null || !(from < to)) continue;
      const item = first;
      /* Clip to where the curve actually exists — an authored bound outside
         the domain must not silently zero the integral. */
      const lo = Math.max(from, item.domain[0]);
      const hi = Math.min(to, item.domain[1]);
      if (!(lo < hi)) continue;
      const value = integrate(item.evaluator, lo, hi);
      if (value === null) continue; // improper across a pole — no honest band
      const label = typeof record.label === 'string' ? record.label : `∫≈${analysisNumber(value)}`;
      marks.push({ kind: 'band', x1: lo, x2: hi, label, color: 'primary' });
    }

  return marks;
}

export function normalizeFunction(spec: VizSpec): {
  series: NormalizedFunctionSeries[];
  xExtent: [number, number];
  yExtent: [number, number];
  analysisMarks: AnalysisMark[];
} {
  const payload = spec.payload || {};
  let minY = Infinity,
    maxY = -Infinity;
  let minX = Infinity,
    maxX = -Infinity;
  const rawFunctions = Array.isArray(payload.functions) ? payload.functions : [];
  const series: NormalizedFunctionSeries[] = [];
  rawFunctions.forEach(function (fn) {
    if (!fn || typeof fn.expression !== 'string' || !fn.expression.trim()) return;
    const sample = sampleFunction(fn.expression, fn.domain, 760);
    if (!sample || !Array.isArray(sample.points)) return;
    const finitePoints = sample.points.filter(function (point) {
      return point && Number.isFinite(point[1]);
    });
    if (!finitePoints.length) return;
    /* Union of each curve's own sampler extent: a pole on one series must
       not crop a smooth peak on another, and vice versa. */
    if (Array.isArray(sample.extent)) {
      minY = Math.min(minY, sample.extent[0]);
      maxY = Math.max(maxY, sample.extent[1]);
    }
    /* Fit the x axis to where the curve actually exists, not to the requested
       domain. ln(x) sampled over a domain that crosses zero has no values at
       x <= 0, and keeping that empty left half showed the curve starting in
       the middle of a blank plot. */
    minX = Math.min(
      minX,
      ...finitePoints.map(function (point) {
        return point[0] as number;
      }),
    );
    maxX = Math.max(
      maxX,
      ...finitePoints.map(function (point) {
        return point[0] as number;
      }),
    );
    series.push({
      name: fn.label || fn.expression,
      role: fn.role,
      data: sample.points,
      bareLog: /^(?:ln|log)\(x\)$/i.test(fn.expression.replace(/\s/g, '')),
      domain: sample.domain,
      authoredDomain: fn.domain,
      finiteCount: finitePoints.length,
      evaluator: sample.evaluator,
    });
  });
  const yExtent: [number, number] =
    Number.isFinite(minY) && Number.isFinite(maxY) ? [minY, maxY] : [-1, 1];
  return {
    series: series,
    xExtent: [minX, maxX],
    yExtent: yExtent,
    analysisMarks: computeAnalysisMarks(series, payload.analysis),
  };
}

export type FunctionPlot = ReturnType<typeof normalizeFunction>;

/* Tick precision follows the visible span, not the absolute coordinate: a
   [1000, 1001] window needs decimals while [-10, 10] reads fine as integers. */
function tickFormatter([lo, hi]: [number, number]) {
  const digits = Math.min(15, Math.max(0, 1 - Math.floor(Math.log10(hi - lo))));
  return (value: number): string => {
    if (!Number.isFinite(value)) return '';
    if (value === 0) return '0';
    const magnitude = Math.abs(value);
    if (magnitude >= 1e5 || magnitude < 1e-3)
      return value
        .toExponential(Math.min(14, Math.max(1, Math.floor(Math.log10(magnitude)) + digits)))
        .replace('e+', 'e')
        .replace(/\.?0+e/, 'e');
    return String(Number(value.toFixed(Math.max(4, digits))));
  };
}

/* A sampled curve produces arbitrary floats. Axis ticks read as numbers a
   reader can compare, so keep at most four significant decimals and fall back
   to exponent form at the extremes instead of printing
   -1.7286640104019755 across the axis. */
function formatNumericTick(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e5 || magnitude < 1e-3) return value.toExponential(1).replace('e+', 'e');
  const rounded = Number(value.toFixed(4));
  return String(rounded);
}

/* Canvas/SVG renderers need a concrete family list. Keep it aligned with
   theme.css so chart labels use the same OpenAI Sans, platform-CJK and Noto
   faces as the UI. */
export const VIZ_FONT_FAMILY =
  'ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,Arial,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC","Noto Sans SC",SimHei,sans-serif';

function legendOptions(
  series: readonly unknown[],
  colors: VizColors,
  fontFamily: string,
  placement?: string,
): ChartOption | undefined {
  if (!Array.isArray(series) || series.length <= 1) return undefined;
  return {
    type: 'scroll',
    top: placement === 'bottom' ? undefined : 4,
    bottom: placement === 'bottom' ? 0 : undefined,
    left: 'center',
    width: '86%',
    /* A short swatch in the series colour, not the series symbol: the hollow
       circle a line series lends its legend reads as a stray ring. Legend
       words sit on the muted rung; the chart itself carries the strong ink. */
    icon: 'rect',
    itemWidth: 14,
    itemHeight: 4,
    itemGap: 12,
    inactiveColor: colors.muted,
    pageTextStyle: { color: colors.muted, fontFamily: fontFamily, fontSize: 12 },
    textStyle: { color: colors.muted, fontFamily: fontFamily, fontSize: 12 },
    formatter: function (name: string) {
      return truncateLabel(name, 24);
    },
  };
}

function chartTooltipBase(colors: VizColors, fontFamily: string): ChartOption {
  return {
    backgroundColor: colors.surface,
    borderWidth: 0,
    padding: [6, 9],
    confine: true,
    showDelay: 0,
    hideDelay: 80,
    transitionDuration: 0,
    textStyle: { color: colors.text, fontFamily, fontSize: 13 },
    extraCssText:
      'border-radius:var(--radius)!important;box-shadow:var(--overlay-shadow)!important',
  };
}

/* The hover crosshair borrows the muted rung and drops the default value
   badge — the tooltip already reads out the axis value, so a second label
   pinned to the axis only duplicated it. */
function axisPointerOptions(colors: VizColors): ChartOption {
  return {
    snap: true,
    lineStyle: { color: colors.muted, width: 1 },
    label: { show: false },
  };
}

function functionChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
  prepared?: FunctionPlot,
): ChartOption {
  const normalized = prepared ?? normalizeFunction(spec);
  if (!normalized.series.length)
    throw new Error('No finite function values were produced for the requested domain.');
  const authored = Array.isArray(spec.payload.annotations) ? spec.payload.annotations : [];
  const annotations = annotationMarks(
    [...authored, ...normalized.analysisMarks],
    colors,
    fontFamily,
  );
  /* Fit the axis to the measured extent exactly; only a collapsed extent
     (every sample at one x) gets a symmetric pad so a span still exists. */
  const xPad =
    normalized.xExtent[0] === normalized.xExtent[1]
      ? Math.abs(normalized.xExtent[0]) * 0.05 || 1
      : 0;
  const xBounds: [number, number] = [normalized.xExtent[0] - xPad, normalized.xExtent[1] + xPad];
  /* The automatic (1, 0) / x=0 callout goes only to the first qualifying
     bare ln(x)/log(x) whose sampled domain touches zero — never to a shifted
     log or an interval that stays positive. */
  const bareIndex = normalized.series.findIndex(
    (item) => item.bareLog && item.domain[0] <= 0 && item.domain[1] > 0,
  );
  /* The bare log keeps its x=0 asymptote inside the axis even though no
     finite sample sits there. */
  if (bareIndex >= 0) xBounds[0] = Math.min(0, xBounds[0]);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: normalized.series.map((item, index) => colorFor(item.role, index, colors)),
    tooltip: {
      trigger: 'axis',
      axisPointer: axisPointerOptions(colors),
      valueFormatter: (value: unknown) =>
        typeof value === 'number' && Number.isFinite(value)
          ? String(Number(value.toPrecision(5)))
          : '-',
      ...tooltipBase,
    },
    legend: legendOptions(normalized.series, colors, fontFamily) ?? [],
    grid: {
      left: 16,
      right: 16,
      top: normalized.series.length > 1 ? 58 : 36,
      bottom: 46,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    },
    /* Same axis layout as the scatter card: names sit centred along their
       axis, because at the default end position the y name collided with the
       top tick and the x name ran past the right margin on a phone. */
    xAxis: {
      type: 'value',
      name: spec.payload.xLabel || 'x',
      nameLocation: 'middle',
      nameGap: 26,
      min: xBounds[0],
      max: xBounds[1],
      /* A handful of ticks keeps narrow domains readable at phone widths. */
      splitNumber: 4,
      nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500 },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        showMinLabel: true,
        showMaxLabel: true,
        hideOverlap: true,
        formatter: tickFormatter(xBounds),
      },
      /* Horizontal rules only: vertical gridlines turned the plot into
         graph paper competing with the curve. */
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      name: spec.payload.yLabel || 'y',
      /* The axis name owns the top-left corner above the axis (the 'end' of
         a y axis), where a reader looks for it first, instead of floating
         mid-axis over the grid. */
      nameLocation: 'end',
      nameGap: 12,
      min: normalized.yExtent[0],
      max: normalized.yExtent[1],
      nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500, align: 'left' },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        hideOverlap: true,
        showMinLabel: false,
        showMaxLabel: false,
        formatter: tickFormatter(normalized.yExtent),
      },
      splitLine: { lineStyle: { color: colors.grid, width: 1 } },
    },
    dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'shift', moveOnMouseMove: true }],
    series: normalized.series.map((item, index) => {
      const series: ChartOption = {
        /* Stable ids let replaceMerge re-key the series list on bound-state
           updates; the empty marks clear stale callouts the merge would
           otherwise keep from the previous option. */
        id: `function-${index}`,
        type: 'line',
        name: item.name,
        data: item.data,
        /* One lone finite value would be an invisible zero-length line;
           it earns a symbol so the point still shows. The size is also what
           a keyboard-highlighted vertex draws, so keep it nonzero. */
        showSymbol: item.finiteCount === 1,
        symbolSize: 6,
        connectNulls: false,
        smooth: false,
        lineStyle: { width: 2, color: colorFor(item.role, index, colors) },
        emphasis: { focus: 'series' },
        markPoint: { data: [] },
        markLine: { data: [] },
        markArea: { data: [] },
      };
      /* Model-supplied callouts replace the automatic ln marker: both would
         fight over the same corner of the plot. */
      if (index === 0 && Object.keys(annotations).length) {
        Object.assign(series, annotations);
      } else if (index === bareIndex && !Object.keys(annotations).length) {
        const domain = item.domain;
        if (domain[0] <= 1 && domain[1] >= 1)
          series.markPoint = {
            symbolSize: 8,
            data: [
              {
                coord: [1, 0],
                name: '(1, 0)',
                label: { formatter: '(1, 0)', color: colors.text, fontFamily },
              },
            ],
          };
        series.markLine = {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: colors.baseline },
          data: [{ xAxis: 0 }],
        };
      }
      return series;
    }),
  };
}

function shareChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const payload = spec.payload;
  const categories = payload.categories || [];
  const data = (payload.series?.[0]?.data || []).flatMap((value, index) =>
    typeof value === 'number' && Number.isFinite(value)
      ? [{ name: String(categories[index] ?? index + 1), value }]
      : [],
  );
  const funnel = spec.template === 'funnel';
  const valueFormatter = chartValueFormatter(payload);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: [colors.primary, colors.secondary, colors.comparison, colors.highlight, colors.baseline],
    tooltip: { trigger: 'item', valueFormatter, ...tooltipBase },
    legend: {
      type: 'scroll',
      bottom: 0,
      width: '88%',
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 16,
      inactiveColor: colors.muted,
      pageTextStyle: { color: colors.muted, fontFamily, fontSize: 12 },
      textStyle: { color: colors.muted, fontFamily, fontSize: 12 },
      formatter: (name: string) => truncateLabel(name, 22),
    },
    series: [
      {
        ...(funnel
          ? {
              type: 'funnel',
              sort: 'none',
              min: 0,
              max: Math.max(1, ...data.map((item) => item.value)),
              gap: 4,
              left: '6%',
              width: '88%',
              top: 8,
              bottom: categories.length > 1 ? 42 : 8,
            }
          : {
              type: 'pie',
              radius: spec.template === 'donut' ? ['44%', '72%'] : '68%',
              center: ['50%', categories.length > 1 ? '44%' : '50%'],
              padAngle: 1.5,
              itemStyle: { borderRadius: 6 },
              avoidLabelOverlap: true,
              emphasis: { scaleSize: 4 },
            }),
        data,
        label: {
          color: colors.muted,
          fontFamily,
          fontSize: 12,
          position: funnel ? 'right' : undefined,
          formatter: (params: { name: string }) => truncateLabel(params.name, funnel ? 12 : 18),
        },
        labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
        labelLine: { length: 10, length2: 6, lineStyle: { color: colors.axis } },
      },
    ],
  };
}

function heatmapChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const payload = spec.payload;
  const xCategories = payload.xCategories || [];
  const yCategories = payload.yCategories || [];
  const matrix = payload.values || [];
  const heatValues = matrix
    .flat()
    .filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (!heatValues.length) throw new Error('Heatmap needs at least one finite measurement.');
  const heatMin = Math.min.apply(null, heatValues);
  let heatMax = Math.max.apply(null, heatValues);
  if (heatMin === heatMax) heatMax = heatMin + 1;
  const ramp = [colors.surface, colors.primary];
  const [start, end] = ramp.map((value) => chartColor.parse(value) ?? [127, 127, 127]);
  const showLabels = xCategories.length * yCategories.length <= 80;
  // Check actual cell luminance: the theme's high end can be pale blue.
  const cellInk = (value: number) => {
    const t = (value - heatMin) / (heatMax - heatMin);
    const channels = [0, 1, 2].map((index) =>
      Math.round(start[index] + t * (end[index] - start[index])),
    );
    return chartColor.lum('rgb(' + channels.join(',') + ')', 1) > 0.5 ? '#000000' : '#ffffff';
  };
  return {
    backgroundColor: 'transparent',
    textStyle,
    tooltip: {
      trigger: 'item',
      formatter: (params: { value: number[] }) =>
        escapeTooltip(truncateLabel(yCategories[params.value[1]], 24)) +
        ' · ' +
        escapeTooltip(truncateLabel(xCategories[params.value[0]], 24)) +
        ': ' +
        escapeTooltip(params.value[2]),
      ...tooltipBase,
    },
    grid: {
      left: 10,
      right: 10,
      top: 10,
      bottom: 64,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    },
    xAxis: {
      type: 'category',
      data: xCategories,
      splitArea: { show: false },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        interval: 0,
        hideOverlap: xCategories.length > 20,
        formatter: (value: unknown) => truncateLabel(value, 16),
      },
      axisLine: { lineStyle: { color: colors.line } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'category',
      data: yCategories,
      inverse: true,
      splitArea: { show: false },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        formatter: (value: unknown) => truncateLabel(value, 18),
      },
      axisLine: { lineStyle: { color: colors.line } },
      axisTick: { show: false },
    },
    visualMap: {
      min: heatMin,
      max: heatMax,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 4,
      itemWidth: 10,
      itemHeight: 140,
      formatter: formatNumericTick,
      textStyle: { color: colors.muted, fontFamily, fontSize: 12 },
      inRange: { color: ramp },
    },
    series: [
      {
        type: 'heatmap',
        data: matrix.flatMap((row, y) =>
          row.flatMap((value, x) =>
            typeof value === 'number' && Number.isFinite(value)
              ? [
                  {
                    value: [x, y, value],
                    label: showLabels ? { color: cellInk(value) } : undefined,
                  },
                ]
              : [],
          ),
        ),
        label: { show: showLabels, fontFamily, fontSize: 12 },
        emphasis: { itemStyle: { borderColor: colors.text, borderWidth: 1 } },
      },
    ],
  };
}

function radarChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const payload = spec.payload;
  const indicators = payload.indicators || [];
  const radarSeries = payload.series || [];
  const radarIndicators = indicators.map((indicator, index) => {
    const values = radarSeries.map((series) => Number(series.data[index])).filter(Number.isFinite);
    const low = Math.min.apply(null, [0].concat(values));
    const observedMax = Math.max.apply(null, values.concat([0]));
    const upper = indicator.max ?? Math.max(1, observedMax * 1.08);
    return { name: indicator.name, min: Math.min(low, upper - 0.001), max: upper };
  });
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: radarSeries.map((item, index) => colorFor(item.role, index, colors)),
    tooltip: { trigger: 'item', ...tooltipBase },
    legend: legendOptions(radarSeries, colors, fontFamily, 'bottom'),
    radar: {
      indicator: radarIndicators,
      shape: 'polygon',
      radius: '66%',
      center: ['50%', radarSeries.length > 1 ? '43%' : '50%'],
      splitNumber: 4,
      axisName: { color: colors.muted, fontFamily, fontSize: 12 },
      axisLine: { lineStyle: { color: colors.grid } },
      splitLine: { lineStyle: { color: colors.grid } },
      splitArea: { show: false },
    },
    series: [
      {
        type: 'radar',
        symbol: 'circle',
        symbolSize: 4,
        data: radarSeries.map((series, index) => ({
          name: series.name || 'Series ' + (index + 1),
          value: series.data,
          itemStyle: { color: colorFor(series.role, index, colors) },
          lineStyle: { width: 2 },
          areaStyle: { opacity: 0.1 },
        })),
      },
    ],
  };
}

function scatterChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const payload = spec.payload;
  const scatterSeries = payload.series || [];
  const valueFormatter = chartValueFormatter(payload);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: scatterSeries.map((item, index) => colorFor(item.role, index, colors)),
    tooltip: {
      trigger: 'item',
      formatter: (params: { seriesName?: string; value: number[] }) =>
        escapeTooltip(params.seriesName || '') +
        '<br>' +
        escapeTooltip(payload.xLabel || 'x') +
        ': ' +
        escapeTooltip(params.value[0]) +
        '<br>' +
        escapeTooltip(payload.yLabel || 'y') +
        ': ' +
        escapeTooltip(valueFormatter ? valueFormatter(params.value[1]) : params.value[1]),
      ...tooltipBase,
    },
    legend: legendOptions(scatterSeries, colors, fontFamily),
    grid: {
      left: 16,
      right: 16,
      top: (scatterSeries.length > 1 ? 28 : 0) + (payload.yLabel ? 32 : 12),
      bottom: 46,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    },
    /* Axis names sit centred along their axis. At the default end position
       the x name ran past the 22px right margin and the y name above the
       18px top margin, so a phone-width card clipped both. */
    xAxis: {
      type: 'value',
      name: payload.xLabel || '',
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500 },
      axisLabel: { color: colors.axisLabel, fontFamily, fontSize: 12 },
      axisLine: { lineStyle: { color: colors.line } },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      name: payload.yLabel || '',
      nameLocation: 'end',
      nameGap: 12,
      nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500, align: 'left' },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        ...(valueFormatter ? { formatter: (value: unknown) => valueFormatter(value) } : {}),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: colors.grid, width: 1 } },
    },
    dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'shift' }],
    series: scatterSeries.map((series, index) => ({
      ...(index === 0 ? chartAnnotations(spec, colors, fontFamily) : {}),
      name: series.name || 'Series ' + (index + 1),
      type: 'scatter',
      data: series.data.map((point) => {
        const value = point as { x?: unknown; y?: unknown };
        return Array.isArray(point) ? point : [value.x, value.y];
      }),
      symbolSize: 8,
      emphasis: { focus: 'series', scale: 1.25 },
    })),
  };
}

const SERIES_TYPE_BY_CHART: Record<string, string> = {
  line: 'line',
  area: 'line',
  bar: 'bar',
  stacked_bar: 'bar',
  scatter: 'scatter',
  histogram: 'bar',
  heatmap: 'heatmap',
  radar: 'radar',
  boxplot: 'boxplot',
};

function cartesianChartOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
  chartType: string,
  inlineSeries: boolean,
): ChartOption {
  const payload = spec.payload;
  const x = numericLineAxis(spec.template, payload);
  let categories: Array<string | number> = payload.categories || [];
  let axisLayout = categoryAxisLayout(categories);
  const seriesInput = payload.series || [];
  if (!categories.length && seriesInput.length) {
    const categoryCount = Math.max.apply(
      null,
      seriesInput.map((series) => (series.data || []).length),
    );
    categories = Array.from({ length: categoryCount }, (_, index) => String(index + 1));
    axisLayout = categoryAxisLayout(categories);
  }
  // Small linked plots should be readable on a phone without a hover.
  // Keep the original values for the tooltip, table and screen reader.
  const directLabels = inlineSeries && categories.length <= 8;
  const isStacked = chartType === 'stacked_bar' || payload.stacked === true;
  const valueFormatter = chartValueFormatter(payload);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: seriesInput.map((item, index) => colorFor(item.role, index, colors)),
    tooltip: {
      trigger: 'axis',
      ...(x && { axisPointer: axisPointerOptions(colors) }),
      valueFormatter,
      ...tooltipBase,
    },
    legend: legendOptions(seriesInput, colors, fontFamily),
    grid: {
      left: 16,
      right: 16,
      top: (seriesInput.length > 1 ? 28 : 0) + (payload.yLabel ? 32 : directLabels ? 30 : 14),
      bottom: payload.xLabel ? 34 : 12,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    },
    xAxis: x
      ? {
          type: 'value',
          scale: true,
          name: payload.xLabel || '',
          nameLocation: 'middle',
          nameGap: 34,
          nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500 },
          axisLabel: { color: colors.axisLabel, fontFamily, fontSize: 12, hideOverlap: true },
          axisLine: { lineStyle: { color: colors.line } },
          axisTick: { show: false },
          splitLine: { show: false },
        }
      : {
          type: 'category',
          data: categories,
          name: payload.xLabel || '',
          nameLocation: 'middle',
          nameGap: axisLayout.rotate ? 58 : 34,
          nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500 },
          axisLabel: {
            color: colors.axisLabel,
            fontFamily,
            fontSize: 12,
            interval: 0,
            rotate: axisLayout.rotate,
            hideOverlap: true,
            margin: 10,
            formatter: (value: unknown) =>
              formatCategoryLabel(value, {
                rotate: axisLayout.rotate,
                maxChars: axisLayout.maxChars,
                lineChars: axisLayout.lineChars,
              }),
          },
          axisLine: { lineStyle: { color: colors.line } },
          axisTick: { show: false },
          splitLine: { show: false, lineStyle: { color: colors.grid } },
        },
    yAxis: {
      type: 'value',
      name: payload.yLabel || '',
      nameLocation: 'end',
      nameGap: 12,
      nameTextStyle: { color: colors.muted, fontFamily, fontSize: 12, fontWeight: 500, align: 'left' },
      axisLabel: {
        color: colors.axisLabel,
        fontFamily,
        fontSize: 12,
        ...(valueFormatter ? { formatter: (value: unknown) => valueFormatter(value) } : {}),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: colors.grid, width: 1 } },
    },
    dataZoom:
      !directLabels && chartType !== 'boxplot'
        ? [{ type: 'inside', zoomOnMouseWheel: 'shift' }]
        : undefined,
    series: seriesInput.map((series, index) => {
      const kind = chartType === 'combo' ? series.kind : spec.template;
      const type = (kind && SERIES_TYPE_BY_CHART[kind]) || 'line';
      // A sample bordered by gaps has no line segment. Mark only those
      // observations, without connecting across missing measurements.
      const isolated = (i: number) =>
        Number.isFinite(series.data[i]) && series.data[i - 1] == null && series.data[i + 1] == null;
      const hasIsolated = type === 'line' && series.data.some((_, i) => isolated(i));
      const seriesColor = colorFor(series.role, index, colors);
      const sparseLine = type === 'line' && !x && categories.length <= 12;
      return {
        ...(index === 0 ? chartAnnotations(spec, colors, fontFamily) : {}),
        name: series.name || (inlineSeries ? '' : 'Series ' + (index + 1)),
        type,
        data: x ? x.map((value, i) => [value, series.data[i]]) : series.data,
        stack: isStacked ? 'total' : undefined,
        showSymbol: hasIsolated || sparseLine,
        ...(type === 'line' && { connectNulls: false }),
        ...(sparseLine &&
          !inlineSeries && { symbol: 'circle', symbolSize: 6, showAllSymbol: true }),
        ...(directLabels && {
          label: {
            show: true,
            distance: 6,
            position: 'top',
            color: colors.text,
            fontFamily,
            fontSize: 12,
            fontWeight: 500,
            formatter: ({ value }: { value: number | null }) => {
              if (value == null || !Number.isFinite(value)) return '';
              const label = formatMetricValue(value);
              return label.length <= 6 ? label : formatNumericTick(value);
            },
          },
          labelLayout: { hideOverlap: true },
        }),
        ...(inlineSeries &&
          type === 'line' &&
          categories.length <= 16 && {
            showSymbol: true,
            showAllSymbol: true,
            symbol: 'circle',
            symbolSize: 7,
            lineStyle: { width: 2.5 },
          }),
        ...(hasIsolated && {
          connectNulls: false,
          showAllSymbol: true,
          symbol: 'circle',
          symbolSize: (_: unknown, { dataIndex }: { dataIndex: number }) =>
            isolated(dataIndex) ? 7 : 0,
        }),
        ...(x && {
          connectNulls: false,
          dimensions: [
            { name: 'x', displayName: payload.xLabel || 'x' },
            { name: 'y', displayName: payload.yLabel || 'y' },
          ],
          encode: { x: 'x', y: 'y', tooltip: ['x', 'y'] },
          ...(x.length <= 40 && { showSymbol: true, symbol: 'circle', symbolSize: 5 }),
        }),
        barMaxWidth: type === 'bar' ? 48 : undefined,
        /* A softly rounded top edge is the difference between a spreadsheet
           cell and a chart bar at transcript size. */
        itemStyle:
          type === 'bar'
            ? { borderRadius: [6, 6, 0, 0] }
            : type === 'boxplot'
              ? {
                  color: withAlpha(seriesColor, 0.14),
                  borderColor: seriesColor,
                  borderWidth: 1.5,
                }
              : undefined,
        ...(type === 'line' && { lineStyle: { width: 2, color: seriesColor } }),
        barCategoryGap: chartType === 'histogram' ? '8%' : undefined,
        areaStyle:
          kind === 'area'
            ? { color: softArea(seriesColor), opacity: 1 }
            : spec.template === 'line' && seriesInput.length === 1 && type === 'line'
              ? { color: softArea(seriesColor), opacity: 1 }
              : undefined,
        emphasis: { focus: 'series' },
      };
    }),
  };
}

/* Teaching callouts drawn on the first series: a peak/threshold point, a
   dashed reference line, or a shaded band between two x values. Colours are
   palette roles (warning = highlight amber, success, danger), so a callout
   reads as annotation, never as another data series. Values arrive already
   resolved by the surface layer (literal, {state}/{op} expression, or a
   "{key}" placeholder the surface substituted). */
function annotationColor(raw: unknown, colors: VizColors): string {
  const byRole =
    typeof raw === 'string' ? (colors as unknown as Record<string, string>)[raw] : undefined;
  return byRole || colors.highlight;
}

function chartAnnotations(spec: VizSpec, colors: VizColors, fontFamily: string): ChartOption {
  return annotationMarks(spec.payload.annotations, colors, fontFamily);
}

function annotationMarks(raw: unknown, colors: VizColors, fontFamily: string): ChartOption {
  if (!Array.isArray(raw)) return {};
  const points: ChartOption[] = [];
  const lines: Array<ChartOption | ChartOption[]> = [];
  const areas: Array<Array<ChartOption>> = [];
  const finite = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const note = item as Record<string, unknown>;
    const color = annotationColor(note.color, colors);
    const labelText = typeof note.label === 'string' && note.label ? note.label : null;
    if (note.kind === 'point') {
      const x = finite(note.x);
      const y = finite(note.y);
      if (x == null || y == null) continue;
      points.push({
        coord: [x, y],
        symbol: 'circle',
        symbolSize: 9,
        itemStyle: { color },
        label: labelText
          ? {
              show: true,
              formatter: labelText,
              color,
              fontFamily,
              fontSize: 12,
              fontWeight: 500,
              position: 'top',
              distance: 6,
            }
          : { show: false },
      });
    } else if (note.kind === 'line') {
      const onX = note.axis !== 'y';
      const value = onX
        ? (finite(note.value) ?? finite(note.x))
        : (finite(note.value) ?? finite(note.y));
      if (value == null) continue;
      lines.push({
        ...(onX ? { xAxis: value } : { yAxis: value }),
        symbol: 'none',
        lineStyle: { color, type: 'dashed', width: 1.5 },
        label: labelText
          ? {
              show: true,
              formatter: labelText,
              color,
              fontFamily,
              fontSize: 11,
              position: onX ? 'insideStartTop' : 'insideEndTop',
            }
          : { show: false },
        emphasis: { disabled: true },
      });
    } else if (note.kind === 'segment') {
      /* Free-slope line segment (computed tangents): two coordinate pairs
         in ECharts' markLine data form. Internal — the authored annotation
         contract only covers axis lines. */
      const x1 = finite(note.x1);
      const y1 = finite(note.y1);
      const x2 = finite(note.x2);
      const y2 = finite(note.y2);
      if (x1 == null || y1 == null || x2 == null || y2 == null) continue;
      lines.push([
        {
          coord: [x1, y1],
          symbol: 'none',
          lineStyle: { color, type: 'dashed', width: 1.5 },
          label: labelText
            ? {
                show: true,
                formatter: labelText,
                color,
                fontFamily,
                fontSize: 11,
                position: 'insideEndTop',
              }
            : { show: false },
        },
        { coord: [x2, y2], symbol: 'none' },
      ]);
    } else if (note.kind === 'band') {
      const x1 = finite(note.x1);
      const x2 = finite(note.x2);
      if (x1 == null || x2 == null) continue;
      areas.push([
        {
          xAxis: x1,
          itemStyle: { color, opacity: 0.12 },
          label: labelText
            ? {
                show: true,
                formatter: labelText,
                color,
                fontFamily,
                fontSize: 11,
                position: 'insideTop',
              }
            : { show: false },
        },
        { xAxis: x2 },
      ]);
    }
  }
  const out: ChartOption = {};
  if (points.length) out.markPoint = { symbol: 'circle', data: points };
  if (lines.length) out.markLine = { silent: true, symbol: 'none', data: lines };
  if (areas.length) out.markArea = { silent: true, data: areas };
  return out;
}

/* Chart stage timing: 200ms on enter, 100ms on incremental updates. */
export type ChartDurations = { enter: number; update: number };
export const DEFAULT_CHART_DURATIONS: ChartDurations = { enter: 240, update: 120 };

/* ECharts accepts named easing curves only; cubicOut is its closest match to
   the theme's decelerating enter curve. Documented in DESIGN.md. */
function chartAnimationOptions(
  animate: boolean,
  durations: ChartDurations = DEFAULT_CHART_DURATIONS,
): ChartOption {
  return animate
    ? {
        animation: true,
        animationDuration: durations.enter,
        animationDurationUpdate: durations.update,
        animationEasing: 'cubicOut',
        animationEasingUpdate: 'cubicOut',
        animationThreshold: 2000,
      }
    : { animation: false };
}

/* A sampled simulation plot arrives with evaluated points, declared axis
   domains and optional log scales; it reuses the scatter card's frame but
   pins the axes to the authored bounds and maps the demonstration colour
   enum onto the shared palette. */
function demonstrationPlotOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const plot = spec.payload as unknown as Extract<SampledView, { kind: 'plot' }>;
  const curveSeries = plot.curves.map((curve, i) => ({
    name: curve.label || String(i + 1),
    data: curve.points,
  }));
  const base = scatterChartOption(
    { ...spec, payload: { ...spec.payload, series: curveSeries } },
    colors,
    fontFamily,
    textStyle,
    tooltipBase,
  );
  const bounds = (scale: 'linear' | 'log' | undefined, limits: [number, number]): ChartOption => ({
    type: scale === 'log' ? 'log' : 'value',
    min: limits[0],
    max: limits[1],
  });
  const roles: Record<string, string> = {
    blue: 'primary',
    green: 'success',
    red: 'danger',
    orange: 'highlight',
    violet: 'comparison',
    muted: 'baseline',
  };
  const color = (key: string | undefined, i: number) =>
    key === 'ink' ? colors.text : colorFor(key ? roles[key] : undefined, i, colors);
  // A dashed reference and its live counterpart share one fixed scale.
  // Markers annotate the data, not independently toggleable series.
  const comparison = spec.payload.comparison === true;
  const xAxis = base.xAxis as ChartOption;
  const yAxis = base.yAxis as ChartOption;
  /* Reuse the scatter item tooltip so stem tips read exactly like any other
     sampled point; base/gap rows return nothing. */
  const formatPoint = (
    base.tooltip as { formatter: (p: { seriesName?: string; value: number[] }) => string }
  ).formatter;
  return {
    ...base,
    ...(comparison && {
      title: plot.yLabel
        ? {
            text: plot.yLabel,
            left: 'center',
            top: 8,
            textStyle: {
              color: colors.axisLabel,
              fontFamily,
              fontSize: 12,
              fontWeight: 400,
            },
          }
        : undefined,
      legend: { show: false },
      grid: {
        left: 20,
        right: 20,
        top: 36,
        bottom: 32,
      },
      dataZoom: [],
    }),
    ...(!comparison &&
      curveSeries.length > 1 && {
        legend: {
          ...legendOptions(curveSeries, colors, fontFamily, 'bottom'),
          left: 0,
          icon: undefined,
          data: curveSeries.map((curve) => curve.name),
          itemWidth: 20,
          itemHeight: 6,
        },
        grid: {
          ...(base.grid as ChartOption),
          top: plot.yLabel ? 32 : 16,
          bottom: plot.xLabel ? 66 : 40,
        },
      }),
    xAxis: {
      ...xAxis,
      ...bounds(plot.xScale, plot.x),
      name: comparison ? plot.xLabel || '' : xAxis.name,
      nameLocation: 'middle',
      nameGap: comparison ? 12 : xAxis.nameGap,
      nameTextStyle: {
        ...(xAxis.nameTextStyle as ChartOption),
        ...(comparison && { color: colors.axisLabel }),
        fontSize: comparison ? 12 : (xAxis.nameTextStyle as ChartOption)?.fontSize,
      },
      axisLine: comparison
        ? { show: true, lineStyle: { color: colors.axis, width: 1 } }
        : xAxis.axisLine,
      axisTick: comparison ? { show: false } : xAxis.axisTick,
      axisLabel: comparison
        ? { show: false }
        : {
            ...(xAxis.axisLabel as ChartOption),
            hideOverlap: true,
          },
      splitLine: comparison ? { show: false } : xAxis.splitLine,
    },
    yAxis: {
      ...yAxis,
      ...bounds(plot.yScale, plot.y),
      name: comparison ? '' : yAxis.name,
      axisLine: comparison ? { show: false } : yAxis.axisLine,
      axisTick: comparison ? { show: false } : yAxis.axisTick,
      axisLabel: comparison
        ? { show: false }
        : { ...(yAxis.axisLabel as ChartOption), hideOverlap: true },
      splitLine: comparison ? { show: false } : yAxis.splitLine,
    },
    color: plot.curves.map((curve, i) =>
      curve.color === 'muted' ? (comparison ? colors.axis : colors.muted) : color(curve.color, i),
    ),
    series: [
      ...plot.curves.map((curve, i) => {
        const stem = curve.interpolation === 'stem';
        /* Each stem is a [x, baseline] → [x, y] → gap triplet inside one line
           series: a single ECharts path per curve, with a symbol only on the
           tip. The baseline clamps to the visible y bounds (the lower bound
           on a log axis) so stems rise from the axis floor. */
        const baseline =
          plot.yScale === 'log' ? plot.y[0] : Math.min(Math.max(0, plot.y[0]), plot.y[1]);
        const data: Point[] = stem
          ? curve.points.flatMap((point): Point[] => {
              const py = point[1];
              return py === null || py === undefined
                ? []
                : [
                    [point[0], baseline],
                    [point[0], py],
                    [point[0], null],
                  ];
            })
          : curve.points;
        /* Dense stem fields merge into a solid bar; thin translucent strokes
           plus smaller tips keep individual samples readable on phones
           without resampling the data. */
        const dense = stem && curve.points.length > 120;
        return {
          id: `curve-${i}`,
          name: curveSeries[i]?.name ?? String(i + 1),
          type: curve.interpolation === 'points' ? 'scatter' : 'line',
          data,
          connectNulls: false,
          showSymbol: stem || curve.live || curve.points.length <= 1,
          symbol: 'circle',
          symbolSize: stem
            ? (_value: unknown, p: { dataIndex: number }) =>
                p.dataIndex % 3 === 1 ? (dense ? 3 : 5) : 0
            : curve.live && curve.interpolation !== 'points'
              ? (_value: unknown, p: { dataIndex: number }) =>
                  p.dataIndex === data.length - 1 ? 6 : 0
              : 5,
          step: curve.interpolation === 'step' ? 'end' : false,
          lineStyle: {
            type: curve.dashed ? 'dashed' : 'solid',
            width: dense ? 0.75 : stem || (comparison && curve.dashed) ? 1.5 : 2,
            ...(dense && { opacity: 0.65 }),
          },
          /* A stem's base/gap rows are drawing artefacts; the tooltip only
             reports the real tip. */
          ...(stem && {
            tooltip: {
              formatter: (params: { seriesName?: string; dataIndex: number; value: Point }) =>
                params.dataIndex % 3 === 1 && Number.isFinite(params.value?.[1])
                  ? formatPoint(params as { seriesName?: string; value: number[] })
                  : '',
            },
          }),
          ...(comparison &&
            !stem &&
            curve.interpolation !== 'points' &&
            curve.points.length > 1 && { symbol: 'none' }),
          emphasis: { disabled: true },
        };
      }),
      ...plot.markers.map((marker, i) => ({
        id: `marker-${i}`,
        name: marker.label || String(i + 1),
        type: 'scatter',
        data: [marker.at],
        symbolSize: 7,
        itemStyle: { color: color(marker.color, i) },
      })),
    ],
  };
}

export function optionForChart(
  spec: VizSpec,
  colors: VizColors,
  animate: boolean,
  durations: ChartDurations = DEFAULT_CHART_DURATIONS,
  prepared?: FunctionPlot,
  inlineSeries = false,
): ChartOption {
  const chartType = spec.template === 'area' ? 'line' : spec.template;
  const fontFamily = VIZ_FONT_FAMILY;
  const textStyle = { fontFamily, fontSize: 12, color: colors.muted };
  const tooltipBase = chartTooltipBase(colors, fontFamily);
  let baseOption: ChartOption;
  if (spec.template === 'function')
    baseOption = functionChartOption(spec, colors, fontFamily, textStyle, tooltipBase, prepared);
  else if (['pie', 'donut', 'funnel'].includes(chartType))
    baseOption = shareChartOption(spec, colors, fontFamily, textStyle, tooltipBase);
  else if (chartType === 'heatmap')
    baseOption = heatmapChartOption(spec, colors, fontFamily, textStyle, tooltipBase);
  else if (chartType === 'radar')
    baseOption = radarChartOption(spec, colors, fontFamily, textStyle, tooltipBase);
  else if (chartType === 'scatter')
    baseOption = scatterChartOption(spec, colors, fontFamily, textStyle, tooltipBase);
  else if (spec.template === 'demonstrationPlot')
    baseOption = demonstrationPlotOption(spec, colors, fontFamily, textStyle, tooltipBase);
  else
    baseOption = cartesianChartOption(
      spec,
      colors,
      fontFamily,
      textStyle,
      tooltipBase,
      chartType,
      inlineSeries,
    );

  return {
    ...chartAnimationOptions(animate, durations),
    ...baseOption,
    aria: {
      enabled: true,
      label: { description: spec.accessibilitySummary || spec.title || undefined },
    },
  };
}
