/* visualizationTemplates.js — the template vocabulary, and nothing else.
 *
 * `intelligentUiValidation.js` needs exactly one thing from the visualization
 * layer: the list of template names a `visualization` node may carry. It used
 * to import `VISUALIZATION_TEMPLATES` from `visualizationNormalize.js`, which
 * statically pulls the whole 40 KB normalizer plus `visualizationMath.js` into
 * whatever chunk imports the validator — including the boot chunk, because
 * `turnRuntime.js` → `intelligentUiValidation.js` runs on the save path.
 *
 * Keeping the name list in its own leaf module lets the validator stay cheap
 * while the normalizer keeps re-exporting the same array for its own callers,
 * so there is still one source of truth for the vocabulary.
 */

export const VISUALIZATION_TEMPLATES = [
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
  'flowchart',
  'sequence',
  'state',
  'tree',
  'mindmap',
  'network',
  'timeline',
  'comparison',
  'process',
  'number_line',
  'geometry',
  'concept_map',
  'svg_illustration',
  'interactive_simulation',
  'paper_chart',
  'math_construction',
  'geometry_3d',
  'whiteboard',
  'knowledge_graph',
  'exercises',
  'typography',
];

export const CATEGORY_TEMPLATES = [
  'line',
  'area',
  'bar',
  'stacked_bar',
  'combo',
  'pie',
  'donut',
  'funnel',
  'histogram',
  'radar',
  'boxplot',
  'paper_chart',
];
export const GRAPH_TEMPLATES = [
  'knowledge_graph',
  'flowchart',
  'sequence',
  'state',
  'tree',
  'mindmap',
  'network',
  'concept_map',
];

const TEMPLATE_ALIASES = {
  linechart: 'line',
  line_chart: 'line',
  barchart: 'bar',
  bar_chart: 'bar',
  column: 'bar',
  piechart: 'pie',
  pie_chart: 'pie',
  doughnut: 'donut',
  scatterplot: 'scatter',
  scatter_plot: 'scatter',
  'number-line': 'number_line',
  numberline: 'number_line',
  'concept-map': 'concept_map',
  conceptmap: 'concept_map',
  'knowledge-graph': 'knowledge_graph',
  knowledgegraph: 'knowledge_graph',
  'exercise-set': 'exercises',
  exercise_set: 'exercises',
  quiz_set: 'exercises',
  editorial: 'typography',
  graph: 'function',
  function_graph: 'function',
};

/** Apply the same vocabulary before envelope validation and chart rendering. */
export function normalizeVisualizationTemplate(value) {
  const trimmed = value.trim();
  const key = trimmed.toLowerCase();
  if (Object.hasOwn(TEMPLATE_ALIASES, key)) return TEMPLATE_ALIASES[key];
  return VISUALIZATION_TEMPLATES.includes(key) ? key : trimmed;
}
