import { sampleFunction } from '@socrates/core/visualizationMath';
import type { VizSpec } from './spec';

export type FigureData = { headings: string[]; rows: string[][] };

function cell(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(Number(value.toPrecision(10))) : '';
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value.map(cell).join(', ') : '';
}

export function figureData(spec: VizSpec, fallback: { category: string; value: string; series: string }): FigureData | null {
  const { payload, template } = spec;
  if (template === 'function' && payload.functions?.length) {
    const rows = payload.functions.flatMap((entry) => {
      try {
        const sampled = sampleFunction(entry.expression, entry.domain, 160);
        return sampled.points.map(([x, y]) => [entry.label || entry.expression, cell(x), cell(y)]);
      } catch { return []; }
    });
    return rows.length ? { headings: [fallback.series, payload.xLabel || 'x', payload.yLabel || 'y'], rows } : null;
  }
  if (template === 'heatmap' && payload.values?.length) {
    const values = payload.values;
    return {
      headings: [payload.yLabel || fallback.category, ...Array.from({ length: values[0].length },
        (_, index) => cell(payload.xCategories?.[index]) || String(index + 1))],
      rows: values.map((row, index) => [cell(payload.yCategories?.[index]) || String(index + 1), ...row.map(cell)]),
    };
  }
  const series = payload.series?.filter((entry) => Array.isArray(entry.data)) ?? [];
  if (template === 'scatter' && series.length) {
    return {
      headings: [fallback.series, payload.xLabel || 'x', payload.yLabel || 'y'],
      rows: series.flatMap((entry, index) => entry.data.flatMap((point) => Array.isArray(point)
        ? [[entry.name || String(index + 1), cell(point[0]), cell(point[1])]] : [])),
    };
  }
  if (series.length) {
    const length = Math.max(...series.map((entry) => entry.data.length));
    return {
      headings: [payload.xLabel || fallback.category, ...series.map((entry, index) =>
        entry.name || (series.length === 1 ? fallback.value : `${fallback.series} ${index + 1}`))],
      rows: Array.from({ length }, (_, index) => [cell(payload.categories?.[index] ?? payload.indicators?.[index]?.name)
        || String(index + 1), ...series.map((entry) => cell(entry.data[index]))]),
    };
  }
  return payload.items?.length ? {
    headings: [fallback.category, fallback.value],
    rows: payload.items.map((item) => [cell(item.label), cell(item.value) || cell(item.detail)]),
  } : null;
}
