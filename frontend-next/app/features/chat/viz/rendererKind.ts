/* Which engine draws a visualization template. Kept DOM-free and tiny so the
 * OpenUI streaming skeleton can reserve the same stage height as the card the
 * engine will mount, without loading the engine module itself. */
import { MATH_LABEL_TRIGGER } from '../../../lib/latex';

export type VisualizationRendererKind =
  'echarts' | 'plotly' | 'three' | 'geogebra' | 'tldraw' | 'mermaid' | 'semantic' | 'extension';

/* Every cartesian family lives on one engine. `function` belongs here: the
   sampling, axis names, legend and inside-zoom are the same ECharts option
   builder the other charts use, and it is the only path that can push new
   samples into a mounted figure — a parameter slider must not remount the
   card on every input event. `paper_chart` keeps Plotly's publication look. */
export const CHART_TEMPLATES: readonly string[] = [
  'function',
  'line',
  'area',
  'bar',
  'stacked_bar',
  'combo',
  'scatter',
  'pie',
  'donut',
  'funnel',
  'histogram',
  'heatmap',
  'radar',
  'boxplot',
];
export const EXTENSION_TEMPLATES: readonly string[] = [
  'svg_illustration',
  'interactive_simulation',
];
export const STRUCTURE_TEMPLATES: ReadonlySet<string> = new Set([
  'flowchart',
  'sequence',
  'state',
  'tree',
  'mindmap',
  'network',
  'concept_map',
]);

export function visualizationRendererKind(template: unknown): VisualizationRendererKind {
  const name = typeof template === 'string' ? template : '';
  if (name === 'paper_chart') return 'plotly';
  if (name === 'geometry_3d') return 'three';
  if (name === 'math_construction') return 'geogebra';
  if (name === 'whiteboard') return 'tldraw';
  if (STRUCTURE_TEMPLATES.has(name)) return 'mermaid';
  if (CHART_TEMPLATES.includes(name)) return 'echarts';
  if (EXTENSION_TEMPLATES.includes(name)) return 'extension';
  return 'semantic';
}

/* ECharts draws with SVG, which stays sharp at every zoom and pixel ratio.
 * Canvas is kept only where SVG node counts would hurt: long series, and
 * heatmaps with more cells than a reader can tell apart anyway. */
export const SVG_SERIES_POINT_LIMIT = 1200;
export const SVG_HEATMAP_CELL_LIMIT = 2500;

export function chartPrefersCanvas(
  template: string,
  payload: Record<string, unknown> | null | undefined,
): boolean {
  const values = payload?.values;
  const series = payload?.series;
  const dense = template === 'heatmap'
    ? Array.isArray(values) &&
      values.reduce((sum: number, row) => sum + (Array.isArray(row) ? row.length : 1), 0) >
        SVG_HEATMAP_CELL_LIMIT
    : Array.isArray(series) &&
      series.some((entry) => {
        const data = (entry as { data?: unknown } | null)?.data;
        return Array.isArray(data) && data.length > SVG_SERIES_POINT_LIMIT;
      });
  // Only dense plots need a label scan. Check strings individually so
  // currency symbols in different labels cannot form a false math span.
  return dense && !hasFormattedLabel(payload);
}

function hasFormattedLabel(value: unknown): boolean {
  if (typeof value === 'string') return MATH_LABEL_TRIGGER.test(value);
  if (Array.isArray(value)) return value.some(hasFormattedLabel);
  return !!value && typeof value === 'object' && Object.values(value).some(hasFormattedLabel);
}
