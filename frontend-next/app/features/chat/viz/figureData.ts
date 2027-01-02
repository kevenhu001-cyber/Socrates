import { sampleFunction } from '@socrates/core/visualizationMath';
import type { VizSpec } from './spec';

export type FigureData = { headings: string[]; rows: string[][] };

function cell(value: unknown): string {
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value.map(cell).join(', ') : '';
}

// Computed uniform samples are approximate, unlike the supplied measurements.
function sampledCell(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(Number(value.toPrecision(10)))
    : cell(value);
}

function shapeCoordinates(shape: {
  type?: string;
  at?: number[];
  from?: number[];
  to?: number[];
  center?: number[];
  radius?: number;
  points?: number[][];
}): unknown {
  if (shape.type === 'point') return shape.at;
  if (shape.type === 'segment') return [shape.from, shape.to];
  if (shape.type === 'circle') return [shape.center, shape.radius];
  if (shape.type === 'polygon') return shape.points;
  return [];
}

export function figureData(
  spec: VizSpec,
  fallback: { category: string; value: string; series: string },
): FigureData | null {
  /* The payload types describe validated specs, but this table also renders
     loosely-typed historical and bound payloads — every collection access is
     guarded so a malformed row degrades to an empty table instead of a crash. */
  const { payload, template } = spec;
  if (template === 'function' && Array.isArray(payload.functions) && payload.functions.length) {
    const rows = payload.functions.flatMap((entry) => {
      try {
        const sampled = sampleFunction(entry.expression, entry.domain, 160);
        /* The table shows the honest uniform measurements, never the
           renderer's adaptive gap/break artifacts. */
        return sampled.measurements.map(([x, y]) => [
          entry.label || entry.expression,
          sampledCell(x),
          sampledCell(y),
        ]);
      } catch {
        return [];
      }
    });
    return rows.length
      ? { headings: [fallback.series, payload.xLabel || 'x', payload.yLabel || 'y'], rows }
      : null;
  }
  if (template === 'heatmap' && Array.isArray(payload.values) && payload.values.length) {
    const values = payload.values.filter((row) => Array.isArray(row));
    if (!values.length) return null;
    const width = values[0]?.length ?? 0;
    return {
      headings: [
        payload.yLabel || fallback.category,
        ...Array.from(
          { length: width },
          (_, index) =>
            cell(Array.isArray(payload.xCategories) ? payload.xCategories[index] : undefined) ||
            String(index + 1),
        ),
      ],
      rows: values.map((row, index) => [
        cell(Array.isArray(payload.yCategories) ? payload.yCategories[index] : undefined) ||
          String(index + 1),
        ...row.map(cell),
      ]),
    };
  }
  if (
    template === 'radar' &&
    Array.isArray(payload.indicators) &&
    payload.indicators.length &&
    Array.isArray(payload.series) &&
    payload.series.length
  ) {
    const radarSeries = payload.series.filter((entry) => entry && Array.isArray(entry.data));
    if (!radarSeries.length) return null;
    return {
      headings: [
        payload.xLabel || fallback.category,
        ...radarSeries.map((entry, index) => entry.name || `${fallback.series} ${index + 1}`),
      ],
      rows: payload.indicators.map((indicator, index) => [
        cell(indicator?.name),
        ...radarSeries.map((entry) => cell(entry.data[index])),
      ]),
    };
  }
  if (template === 'geometry' && Array.isArray(payload.shapes) && payload.shapes.length) {
    return {
      headings: ['Shape', 'Label', 'Coordinates'],
      rows: payload.shapes.map((shape) => [
        cell(shape?.type),
        cell(shape?.label),
        cell(shape ? JSON.stringify(shapeCoordinates(shape)) : ''),
      ]),
    };
  }
  const series = Array.isArray(payload.series)
    ? payload.series.filter((entry) => entry && Array.isArray(entry.data))
    : [];
  if (template === 'scatter' && series.length) {
    return {
      headings: [fallback.series, payload.xLabel || 'x', payload.yLabel || 'y'],
      rows: series.flatMap((entry, index) =>
        entry.data.flatMap((point) =>
          Array.isArray(point)
            ? [[entry.name || String(index + 1), cell(point[0]), cell(point[1])]]
            : [],
        ),
      ),
    };
  }
  if (series.length) {
    const length = Math.max(...series.map((entry) => entry.data.length));
    const indicators = Array.isArray(payload.indicators) ? payload.indicators : [];
    const categories = Array.isArray(payload.categories) ? payload.categories : [];
    return {
      headings: [
        payload.xLabel || fallback.category,
        ...series.map(
          (entry, index) =>
            entry.name ||
            (series.length === 1 ? fallback.value : `${fallback.series} ${index + 1}`),
        ),
      ],
      rows: Array.from({ length }, (_, index) => [
        cell(categories[index] ?? indicators[index]?.name) || String(index + 1),
        ...series.map((entry) => cell(entry.data[index])),
      ]),
    };
  }
  if (Array.isArray(payload.items) && payload.items.length) {
    const detail = payload.items.some((item) => item?.detail);
    return {
      headings: detail
        ? [fallback.category, fallback.value, fallback.series]
        : [fallback.category, fallback.value],
      rows: payload.items.map((item) =>
        detail
          ? [cell(item?.label), cell(item?.value), cell(item?.detail)]
          : [cell(item?.label), cell(item?.value) || cell(item?.detail)],
      ),
    };
  }
  return null;
}
