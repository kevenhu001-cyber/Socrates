import { sampleFunction } from '@socrates/core/visualizationMath';
import type { VizSpec } from './spec';

export type FigureData = { headings: string[]; rows: string[][] };

function cell(value: unknown): string {
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(Number(value.toPrecision(10))) : '';
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value.map(cell).join(', ') : '';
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
  const { payload, template } = spec;
  if (template === 'function' && payload.functions?.length) {
    const rows = payload.functions.flatMap((entry) => {
      try {
        const sampled = sampleFunction(entry.expression, entry.domain, 160);
        return sampled.points.map(([x, y]) => [entry.label || entry.expression, cell(x), cell(y)]);
      } catch {
        return [];
      }
    });
    return rows.length
      ? { headings: [fallback.series, payload.xLabel || 'x', payload.yLabel || 'y'], rows }
      : null;
  }
  if (template === 'heatmap' && payload.values?.length) {
    const values = payload.values;
    return {
      headings: [
        payload.yLabel || fallback.category,
        ...Array.from(
          { length: values[0].length },
          (_, index) => cell(payload.xCategories?.[index]) || String(index + 1),
        ),
      ],
      rows: values.map((row, index) => [
        cell(payload.yCategories?.[index]) || String(index + 1),
        ...row.map(cell),
      ]),
    };
  }
  if (template === 'radar' && payload.indicators?.length && payload.series?.length) {
    return {
      headings: [
        payload.xLabel || fallback.category,
        ...payload.series.map((entry, index) => entry.name || `${fallback.series} ${index + 1}`),
      ],
      rows: payload.indicators.map((indicator, index) => [
        cell(indicator.name),
        ...payload.series!.map((entry) => cell(entry.data[index])),
      ]),
    };
  }
  if (template === 'geometry' && payload.shapes?.length) {
    return {
      headings: ['Shape', 'Label', 'Coordinates'],
      rows: payload.shapes.map((shape) => [
        cell(shape.type),
        cell(shape.label),
        cell(JSON.stringify(shapeCoordinates(shape))),
      ]),
    };
  }
  const series = payload.series?.filter((entry) => Array.isArray(entry.data)) ?? [];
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
        cell(payload.categories?.[index] ?? payload.indicators?.[index]?.name) || String(index + 1),
        ...series.map((entry) => cell(entry.data[index])),
      ]),
    };
  }
  if (payload.items?.length) {
    const detail = payload.items.some((item) => item.detail);
    return {
      headings: detail
        ? [fallback.category, fallback.value, fallback.series]
        : [fallback.category, fallback.value],
      rows: payload.items.map((item) =>
        detail
          ? [cell(item.label), cell(item.value), cell(item.detail)]
          : [cell(item.label), cell(item.value) || cell(item.detail)],
      ),
    };
  }
  return null;
}
