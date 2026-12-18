/* Theme-aware ECharts options derived from normalized visualization specs. */
import { numericLineAxis } from '@socrates/core/visualizationNormalize';
import {
  derivative,
  findExtrema,
  findIntersections,
  findZeros,
  integrate,
} from '@socrates/core/functionAnalysis';
import { sampleFunction, type FunctionPoint } from '@socrates/core/visualizationMath';
import { categoryAxisLayout, formatCategoryLabel, truncateLabel } from './visualizationLabels.ts';
import type { VizSpec } from './visualizationSpec.ts';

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
  success: string;
  danger: string;
}

/** ECharts options are data, not a typed surface in this repo. */
type ChartOption = Record<string, unknown>;

interface NormalizedFunctionSeries {
  name: string;
  role?: string;
  data: FunctionPoint[];
  bareLog: boolean;
  domain: [number, number];
  authoredDomain?: [number, number];
  finiteCount: number;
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

/* Declarative chart inputs may ask for a currency or percent readout. */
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

type AnalysisMark = Record<string, unknown> & { seriesIndex?: number };

/* Compact teaching-label numbers: 4 significant digits without trailing
   noise, language-neutral because the marks are pure mathematics. */
function analysisNumber(value: number): string {
  if (Math.abs(value) < 1e-9) return '0';
  return String(Number(value.toPrecision(4)));
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  /* Surface substitution turns a bare "{k}" coordinate into its formatted
     scalar string; numeric annotation coordinates still count as numbers. */
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function clipSegmentToBounds(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  xRange: [number, number],
  yRange: [number, number],
): [number, number, number, number] | null {
  /* Liang–Barsky clipping. ECharts marker segments are not reliable when an
     endpoint lies outside the grid; keep only the visible tangent portion. */
  let enter = 0,
    leave = 1;
  const dx = x2 - x1,
    dy = y2 - y1;
  const tests: Array<[number, number]> = [
    [-dx, x1 - xRange[0]],
    [dx, xRange[1] - x1],
    [-dy, y1 - yRange[0]],
    [dy, yRange[1] - y1],
  ];
  for (const [p, q] of tests) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const ratio = q / p;
    if (p < 0) enter = Math.max(enter, ratio);
    else leave = Math.min(leave, ratio);
    if (enter > leave) return null;
  }
  return [x1 + enter * dx, y1 + enter * dy, x1 + leave * dx, y1 + leave * dy];
}

/* Numerical analysis uses the exact evaluators the sampler built, so a
   bound slider re-renders zeros/extrema/tangents/integrals with the curve
   instead of against a stale copied formula. */
function computeAnalysisMarks(
  seriesList: NormalizedFunctionSeries[],
  raw: unknown,
  yRange: [number, number],
): AnalysisMark[] {
  if (!raw || typeof raw !== 'object' || !seriesList.length) return [];
  const request = raw as Record<string, unknown>;
  const marks: AnalysisMark[] = [];
  const first = seriesList[0];

  if (request.zeros === true)
    for (const [seriesIndex, item] of seriesList.entries())
      for (const x of findZeros(item.evaluator, item.domain[0], item.domain[1]))
        marks.push({
          kind: 'point',
          x,
          y: item.evaluator(x) || 0,
          label: `x≈${analysisNumber(x)}`,
          color: 'highlight',
          seriesIndex,
        });

  if (request.extrema === true)
    for (const [seriesIndex, item] of seriesList.entries())
      for (const ex of findExtrema(item.evaluator, item.domain[0], item.domain[1]))
        marks.push({
          kind: 'point',
          x: ex.x,
          y: ex.y,
          label: `(${analysisNumber(ex.x)}, ${analysisNumber(ex.y)})`,
          color: 'success',
          seriesIndex,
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
            seriesIndex: i,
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
      const x1 = item.domain[0],
        x2 = item.domain[1];
      const clipped = yRange
        ? clipSegmentToBounds(
            x1,
            y0 + slope * (x1 - x0),
            x2,
            y0 + slope * (x2 - x0),
            item.domain,
            yRange,
          )
        : null;
      const label =
        typeof record.label === 'string' ? record.label : `k≈${analysisNumber(slope)}`;
      if (clipped)
        marks.push({
          kind: 'segment',
          x1: clipped[0],
          y1: clipped[1],
          x2: clipped[2],
          y2: clipped[3],
          label,
          color: 'secondary',
          seriesIndex: 0,
        });
      marks.push({ kind: 'point', x: x0, y: y0, color: 'secondary', seriesIndex: 0 });
    }

  if (Array.isArray(request.integrals))
    for (const entry of request.integrals.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const from = finiteNumber(record.from);
      const to = finiteNumber(record.to);
      if (from === null || to === null || !(from < to)) continue;
      const item = first;
      const lo = Math.max(from, item.domain[0]);
      const hi = Math.min(to, item.domain[1]);
      if (!(lo < hi)) continue;
      const value = integrate(item.evaluator, lo, hi);
      if (value === null) continue;
      const label = typeof record.label === 'string' ? record.label : `∫≈${analysisNumber(value)}`;
      marks.push({ kind: 'band', x1: lo, x2: hi, label, color: 'primary', seriesIndex: 0 });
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
    if (Array.isArray(sample.extent)) {
      minY = Math.min(minY, sample.extent[0]);
      maxY = Math.max(maxY, sample.extent[1]);
    }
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
    series,
    xExtent: [minX, maxX],
    yExtent,
    analysisMarks: computeAnalysisMarks(series, payload.analysis, yExtent),
  };
}

export type FunctionPlot = ReturnType<typeof normalizeFunction>;

/* A sampled curve produces arbitrary bounds (3.797, -1.7287). Rounding each
   axis end outward to a half-decade keeps the extreme ticks readable and the
   plot the same size; the data itself is untouched. */
function niceBound(value: number, direction: 1 | -1): number {
  if (!Number.isFinite(value) || value === 0) return direction > 0 ? 1 : -1;
  const step = 10 ** Math.floor(Math.log10(Math.abs(value))) / 2;
  const rounded = direction > 0 ? Math.ceil(value / step) * step : Math.floor(value / step) * step;
  return Number(rounded.toPrecision(6));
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
   themes.css so chart labels use the same Geist and Noto faces as the UI. */
export const VIZ_FONT_FAMILY = "'Noto Sans SC','Inter','PingFang SC','Microsoft YaHei',sans-serif";

function legendOptions(
  series: readonly unknown[],
  colors: VizColors,
  fontFamily: string,
  placement?: string,
): ChartOption | undefined {
  if (!Array.isArray(series) || series.length <= 1) return undefined;
  return {
    type: series.length > 5 ? 'scroll' : 'plain',
    top: placement === 'bottom' ? undefined : 4,
    bottom: placement === 'bottom' ? 0 : undefined,
    left: 'center',
    width: '86%',
    pageTextStyle: { color: colors.muted, fontFamily: fontFamily },
    textStyle: { color: colors.text, fontFamily: fontFamily },
    formatter: function (name: string) {
      return truncateLabel(name, 24);
    },
  };
}

function chartTooltipBase(colors: VizColors, fontFamily: string): ChartOption {
  return {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    padding: [6, 9],
    confine: true,
    showDelay: 0,
    hideDelay: 80,
    textStyle: { color: colors.text, fontFamily: fontFamily },
    extraCssText: 'border-radius:7px!important;box-shadow:0 2px 8px rgba(0,0,0,.18)!important',
  };
}

/* Teaching callouts drawn on the first series. Palette roles keep a
   callout visually distinct from data series. */
function annotationColor(raw: unknown, colors: VizColors): string {
  const byRole =
    typeof raw === 'string' ? (colors as unknown as Record<string, string>)[raw] : undefined;
  return byRole || colors.highlight;
}

function annotationMarks(raw: unknown, colors: VizColors, fontFamily: string): ChartOption {
  if (!Array.isArray(raw)) return {};
  const points: ChartOption[] = [];
  const lines: Array<ChartOption | ChartOption[]> = [];
  const areas: Array<Array<ChartOption>> = [];
  const finite = finiteNumber;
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

function chartAnnotations(spec: VizSpec, colors: VizColors, fontFamily: string): ChartOption {
  return annotationMarks(spec.payload.annotations, colors, fontFamily);
}

/* Tick precision follows the visible span, not the absolute coordinate. */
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
  const hasAnyAnnotations = authored.length > 0 || normalized.analysisMarks.length > 0;
  const xPad =
    normalized.xExtent[0] === normalized.xExtent[1]
      ? Math.abs(normalized.xExtent[0]) * 0.05 || 1
      : 0;
  const xBounds: [number, number] = [normalized.xExtent[0] - xPad, normalized.xExtent[1] + xPad];
  const bareIndex = normalized.series.findIndex(
    (item) => item.bareLog && item.domain[0] <= 0 && item.domain[1] > 0,
  );
  if (bareIndex >= 0) xBounds[0] = Math.min(0, xBounds[0]);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: normalized.series.map((item, index) => colorFor(item.role, index, colors)),
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value: unknown) =>
        typeof value === 'number' && Number.isFinite(value)
          ? String(Number(value.toPrecision(5)))
          : '-',
      ...tooltipBase,
    },
    legend: legendOptions(normalized.series, colors, fontFamily) ?? [],
    grid: {
      left: 12,
      right: 14,
      top: normalized.series.length > 1 ? 58 : 32,
      bottom: 42,
      containLabel: true,
    },
    xAxis: {
      type: 'value',
      name: spec.payload.xLabel || 'x',
      nameLocation: 'middle',
      nameGap: 26,
      min: xBounds[0],
      max: xBounds[1],
      splitNumber: 4,
      nameTextStyle: { color: colors.muted, fontFamily },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: {
        color: colors.muted,
        fontFamily,
        showMinLabel: true,
        showMaxLabel: true,
        hideOverlap: true,
        formatter: tickFormatter(xBounds),
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      name: spec.payload.yLabel || 'y',
      nameLocation: 'end',
      nameGap: 12,
      min: normalized.yExtent[0],
      max: normalized.yExtent[1],
      nameTextStyle: { color: colors.muted, fontFamily, align: 'left' },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: {
        color: colors.muted,
        fontFamily,
        hideOverlap: true,
        showMinLabel: false,
        showMaxLabel: false,
        formatter: tickFormatter(normalized.yExtent),
      },
      splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } },
    },
    dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'shift', moveOnMouseMove: true }],
    series: normalized.series.map((item, index) => {
      const series: ChartOption = {
        id: `function-${index}`,
        type: 'line',
        name: item.name,
        data: item.data,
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
      const ownAnalysis = normalized.analysisMarks.filter(
        (mark) => (typeof mark.seriesIndex === 'number' ? mark.seriesIndex : 0) === index,
      );
      const annotations = annotationMarks(
        index === 0 ? [...authored, ...ownAnalysis] : ownAnalysis,
        colors,
        fontFamily,
      );
      if (Object.keys(annotations).length) {
        Object.assign(series, annotations);
      } else if (index === bareIndex && !hasAnyAnnotations) {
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
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
    tooltip: { trigger: 'item', valueFormatter, ...tooltipBase },
    legend: {
      type: 'scroll',
      bottom: 0,
      width: '88%',
      icon: 'rect',
      itemWidth: 14,
      itemHeight: 10,
      itemGap: 12,
      inactiveColor: colors.muted,
      textStyle: { color: colors.muted, fontFamily },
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
              radius: spec.template === 'donut' ? ['42%', '74%'] : '70%',
              center: ['50%', categories.length > 1 ? '44%' : '50%'],
              avoidLabelOverlap: true,
              emphasis: { scaleSize: 4 },
            }),
        data,
        label: {
          color: colors.text,
          fontFamily,
          position: funnel ? 'right' : undefined,
          formatter: (params: { name: string }) => truncateLabel(params.name, funnel ? 12 : 18),
        },
        labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
        labelLine: { length: 8, length2: 6 },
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
  return {
    backgroundColor: 'transparent',
    textStyle,
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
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
    grid: { left: 10, right: 64, top: 10, bottom: 10, containLabel: true },
    xAxis: {
      type: 'category',
      data: xCategories,
      splitArea: { show: true },
      axisLabel: {
        color: colors.text,
        fontFamily,
        interval: 0,
        hideOverlap: xCategories.length > 20,
        formatter: (value: unknown) => truncateLabel(value, 16),
      },
      axisLine: { lineStyle: { color: colors.line } },
    },
    yAxis: {
      type: 'category',
      data: yCategories,
      inverse: true,
      splitArea: { show: true },
      axisLabel: {
        color: colors.text,
        fontFamily,
        formatter: (value: unknown) => truncateLabel(value, 18),
      },
      axisLine: { lineStyle: { color: colors.line } },
    },
    visualMap: {
      min: heatMin,
      max: heatMax,
      calculable: true,
      orient: 'vertical',
      right: 4,
      top: 'center',
      textStyle: { color: colors.text, fontFamily },
      inRange: { color: ['#e8efff', colors.primary] },
    },
    series: [
      {
        type: 'heatmap',
        /* The ramp runs from a pale tint to the accent in both themes, so a
         cell's label follows its own fill, not the page: ink on pale cells,
         white on deep ones. Theme text made pale cells unreadable in dark. */
        data: matrix.flatMap((row, y) =>
          row.flatMap((value, x) =>
            typeof value === 'number' && Number.isFinite(value)
              ? [
                  {
                    value: [x, y, value],
                    label: {
                      color:
                        (Number(value) - heatMin) / (heatMax - heatMin) > 0.6
                          ? '#ffffff'
                          : '#1c2637',
                    },
                  },
                ]
              : [],
          ),
        ),
        label: { show: xCategories.length * yCategories.length <= 80, fontFamily },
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
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
    tooltip: { trigger: 'item', ...tooltipBase },
    legend: legendOptions(radarSeries, colors, fontFamily, 'bottom'),
    radar: {
      indicator: radarIndicators,
      shape: 'polygon',
      radius: '74%',
      center: ['50%', radarSeries.length > 1 ? '45%' : '50%'],
      axisName: { color: colors.text, fontFamily },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { lineStyle: { color: colors.line } },
      splitArea: { areaStyle: { color: ['rgba(128,140,160,.025)', 'rgba(128,140,160,.07)'] } },
    },
    series: [
      {
        type: 'radar',
        data: radarSeries.map((series, index) => ({
          name: series.name || 'Series ' + (index + 1),
          value: series.data,
          itemStyle: { color: colorFor(series.role, index, colors) },
          lineStyle: { width: 2 },
          areaStyle: { opacity: 0.12 },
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
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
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
      left: 12,
      right: 14,
      top: (scatterSeries.length > 1 ? 28 : 0) + (payload.yLabel ? 32 : 12),
      bottom: 42,
      containLabel: true,
    },
    /* Axis names sit centred along their axis. At the default end position
       the x name ran past the 22px right margin and the y name above the
       18px top margin, so a phone-width card clipped both. */
    xAxis: {
      type: 'value',
      name: payload.xLabel || '',
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: colors.muted, fontFamily },
      axisLabel: { color: colors.muted, fontFamily },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      name: payload.yLabel || '',
      nameLocation: 'end',
      nameGap: 12,
      nameTextStyle: { color: colors.muted, fontFamily, align: 'left' },
      axisLabel: {
        color: colors.muted,
        fontFamily,
        ...(valueFormatter ? { formatter: (value: unknown) => valueFormatter(value) } : {}),
      },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } },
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
      symbolSize: 9,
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
  const isStacked = chartType === 'stacked_bar' || payload.stacked === true;
  const valueFormatter = chartValueFormatter(payload);
  return {
    backgroundColor: 'transparent',
    textStyle,
    color: seriesInput.map((item, index) => colorFor(item.role, index, colors)),
    aria: { enabled: true, description: { summary: spec.accessibilitySummary } },
    tooltip: {
      trigger: 'axis',
      ...(x && { axisPointer: { snap: true } }),
      valueFormatter,
      ...tooltipBase,
    },
    legend: legendOptions(seriesInput, colors, fontFamily),
    grid: {
      left: 10,
      right: 12,
      top: (seriesInput.length > 1 ? 28 : 0) + (payload.yLabel ? 32 : 12),
      bottom: payload.xLabel ? 30 : 10,
      containLabel: true,
    },
    xAxis: x ? {
      type: 'value',
      scale: true,
      name: payload.xLabel || '',
      nameLocation: 'middle',
      nameGap: 34,
      nameTextStyle: { color: colors.muted, fontFamily },
      axisLabel: { color: colors.muted, fontFamily, hideOverlap: true },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { show: false },
    } : {
      type: 'category',
      data: categories,
      name: payload.xLabel || '',
      nameLocation: 'middle',
      nameGap: axisLayout.rotate ? 58 : 34,
      nameTextStyle: { color: colors.muted, fontFamily },
      axisLabel: {
        color: colors.muted,
        fontFamily,
        interval: 0,
        rotate: axisLayout.rotate,
        hideOverlap: true,
        margin: 12,
        formatter: (value: unknown) =>
          formatCategoryLabel(value, {
            rotate: axisLayout.rotate,
            maxChars: axisLayout.maxChars,
            lineChars: axisLayout.lineChars,
          }),
      },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { show: false, lineStyle: { color: colors.grid } },
    },
    yAxis: {
      type: 'value',
      name: payload.yLabel || '',
      nameLocation: 'end',
      nameGap: 12,
      nameTextStyle: { color: colors.muted, fontFamily, align: 'left' },
      axisLabel: {
        color: colors.muted,
        fontFamily,
        ...(valueFormatter ? { formatter: (value: unknown) => valueFormatter(value) } : {}),
      },
      axisLine: { lineStyle: { color: colors.line } },
      splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } },
    },
    dataZoom: chartType !== 'boxplot' ? [{ type: 'inside', zoomOnMouseWheel: 'shift' }] : undefined,
    series: seriesInput.map((series, index) => {
      const kind = chartType === 'combo' ? series.kind : spec.template;
      const type = (kind && SERIES_TYPE_BY_CHART[kind]) || 'line';
      // A sample bordered by gaps has no line segment. Mark only those
      // observations, without connecting across missing measurements.
      const isolated = (i: number) =>
        Number.isFinite(series.data[i]) && series.data[i - 1] == null && series.data[i + 1] == null;
      const hasIsolated = type === 'line' && series.data.some((_, i) => isolated(i));
      return {
        ...(index === 0 ? chartAnnotations(spec, colors, fontFamily) : {}),
        name: series.name || 'Series ' + (index + 1),
        type,
        data: x ? x.map((value, i) => [value, series.data[i]]) : series.data,
        stack: isStacked ? 'total' : undefined,
        showSymbol: hasIsolated,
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
        barMaxWidth: type === 'bar' ? 44 : undefined,
        itemStyle: type === 'bar' ? { borderRadius: [5, 5, 0, 0] } : undefined,
        barCategoryGap: chartType === 'histogram' ? '8%' : undefined,
        areaStyle: kind === 'area' ? { opacity: 0.16 } : undefined,
        emphasis: { focus: 'series' },
      };
    }),
  };
}

type DemonstrationPoint = [number, number | null];
interface DemonstrationCurveInput {
  label?: string;
  color?: string;
  interpolation?: 'linear' | 'step' | 'points' | 'stem';
  dashed?: boolean;
  points: DemonstrationPoint[];
}
interface DemonstrationPlotPayload {
  x: [number, number];
  y: [number, number];
  xScale?: 'linear' | 'log';
  yScale?: 'linear' | 'log';
  curves: DemonstrationCurveInput[];
  markers: Array<{ label?: string; at: [number, number]; color?: string }>;
  comparison?: boolean;
}

/* A sampled simulation plot arrives with evaluated points, declared axis
   domains and optional log scales; it reuses the scatter frame but pins the
   axes to the worker-produced bounds. */
function demonstrationPlotOption(
  spec: VizSpec,
  colors: VizColors,
  fontFamily: string,
  textStyle: ChartOption,
  tooltipBase: ChartOption,
): ChartOption {
  const plot = spec.payload as unknown as DemonstrationPlotPayload;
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
  const comparison = spec.payload.comparison === true;
  const xAxis = base.xAxis as ChartOption;
  const yAxis = base.yAxis as ChartOption;
  const formatPoint = (
    base.tooltip as { formatter: (p: { seriesName?: string; value: number[] }) => string }
  ).formatter;
  return {
    ...base,
    ...(comparison && {
      legend: {
        ...(base.legend as ChartOption),
        data: curveSeries.map((entry) => entry.name),
        selectedMode: false,
        icon: undefined,
        itemWidth: 24,
        itemHeight: 8,
        lineStyle: { width: 2 },
      },
      dataZoom: [],
    }),
    xAxis: {
      ...xAxis,
      ...bounds(plot.xScale, plot.x),
      axisLabel: {
        ...(xAxis.axisLabel as ChartOption),
        hideOverlap: true,
        ...(comparison && {
          showMinLabel: false,
          showMaxLabel: false,
        }),
      },
    },
    yAxis: {
      ...yAxis,
      ...bounds(plot.yScale, plot.y),
      axisLabel: { ...(yAxis.axisLabel as ChartOption), hideOverlap: true },
    },
    color: plot.curves.map((curve, i) =>
      comparison && curve.color === 'muted' ? colors.muted : color(curve.color, i),
    ),
    series: [
      ...plot.curves.map((curve, i) => {
        const stem = curve.interpolation === 'stem';
        const baseline =
          plot.yScale === 'log' ? plot.y[0] : Math.min(Math.max(0, plot.y[0]), plot.y[1]);
        const data: DemonstrationPoint[] = stem
          ? curve.points.flatMap((point): DemonstrationPoint[] => {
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
        const dense = stem && curve.points.length > 120;
        return {
          id: `curve-${i}`,
          name: curveSeries[i]?.name ?? String(i + 1),
          type: curve.interpolation === 'points' ? 'scatter' : 'line',
          data,
          connectNulls: false,
          showSymbol: stem || curve.points.length <= 1,
          symbol: 'circle',
          symbolSize: stem
            ? (_value: unknown, p: { dataIndex: number }) =>
                p.dataIndex % 3 === 1 ? (dense ? 3 : 5) : 0
            : 5,
          step: curve.interpolation === 'step' ? 'end' : false,
          lineStyle: {
            type: curve.dashed ? 'dashed' : 'solid',
            width: dense ? 0.75 : stem || (comparison && curve.dashed) ? 1.5 : 2,
            ...(dense && { opacity: 0.65 }),
          },
          ...(stem && {
            tooltip: {
              formatter: (params: { seriesName?: string; dataIndex: number; value: DemonstrationPoint }) =>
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

function chartAnimationOptions(): ChartOption {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (prefersReduced) {
    return {
      animation: false,
    };
  }
  return {
    animation: true,
    animationDuration: 450,
    animationDurationUpdate: 350,
    animationEasing: 'cubicOut',
    animationEasingUpdate: 'cubicOut',
    animationThreshold: 2000,
  };
}

export function optionForChart(
  spec: VizSpec,
  colors: VizColors,
  preparedFunction?: FunctionPlot,
): ChartOption {
  const chartType = spec.template === 'area' ? 'line' : spec.template;
  const fontFamily = VIZ_FONT_FAMILY;
  const textStyle = { fontFamily };
  const tooltipBase = chartTooltipBase(colors, fontFamily);
  let baseOption: ChartOption;
  if (spec.template === 'function')
    baseOption = functionChartOption(spec, colors, fontFamily, textStyle, tooltipBase, preparedFunction);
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
    baseOption = cartesianChartOption(spec, colors, fontFamily, textStyle, tooltipBase, chartType);

  return { ...chartAnimationOptions(), ...baseOption };
}
