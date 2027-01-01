import { z } from 'zod';

import { MAX_TOOL_STRING_FIELD_CHARS } from './tools/toolCallSafety.js';
import { parseFunctionExpression, sampleFunction } from '@socrates/core/visualizationMath';
import {
  MAX_VISUALIZATION_POINTS,
  VISUALIZATION_ITEM_LIMITS,
  VISUALIZATION_TEMPLATES as SHARED_VISUALIZATION_TEMPLATES,
  bindFunctionExpression,
  hasUninitializedBinding,
  normalizeFunctionExpression,
  normalizeVisualizationSpec,
  numericLineAxis,
} from '@socrates/core/visualizationNormalize';

/**
 * The visual tool deliberately accepts content, not presentation.  Palette,
 * typography, layout and renderer selection are owned by the client so every
 * generated card remains recognisably Socrates.
 */
export const VISUALIZATION_TEMPLATES = SHARED_VISUALIZATION_TEMPLATES;
export { MAX_VISUALIZATION_POINTS };

const finiteNumber = z.number().finite();
/* `null` is a missing measurement (a gap in a line, an empty bar, "—" in the
   table). The shared normalizer has already turned "3", "1,200", "45%" and
   {name,value} points into numbers or gaps before this schema runs. */
const cellNumber = z.union([finiteNumber, z.null()]);
const categorySchema = z.union([z.string().min(1).max(120), finiteNumber]);
const seriesHeader = {
  name: z.string().min(1).max(80).optional(),
  role: z.enum(['primary', 'secondary', 'comparison', 'highlight', 'baseline']).optional(),
};
const numericSeriesSchema = z
  .object({
    ...seriesHeader,
    data: z.array(cellNumber).min(1).max(MAX_VISUALIZATION_POINTS),
  })
  .passthrough();
const scatterPointSchema = z.union([
  z.tuple([finiteNumber, finiteNumber]),
  z.object({ x: finiteNumber, y: finiteNumber }).passthrough(),
]);
const scatterSeriesSchema = z
  .object({
    ...seriesHeader,
    data: z.array(scatterPointSchema).min(1).max(MAX_VISUALIZATION_POINTS),
  })
  .passthrough();
const nodeSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_]{1,80}$/),
    label: z.string().min(1).max(160),
    role: z.string().max(40).optional(),
    detail: z.string().max(500).optional(),
  })
  .passthrough();
const edgeSchema = z
  .object({
    from: z.string().min(1).max(80),
    to: z.string().min(1).max(80),
    label: z.string().max(120).optional(),
    role: z.string().max(40).optional(),
  })
  .passthrough();

const functionPayload = z
  .object({
    mode: z.enum(['cartesian']).default('cartesian'),
    functions: z
      .array(
        z.object({
          expression: z.string().min(1).max(300),
          label: z.string().min(1).max(80).optional(),
          domain: z.tuple([finiteNumber, finiteNumber]).optional(),
          role: z.enum(['primary', 'secondary', 'comparison', 'highlight', 'baseline']).optional(),
        }),
      )
      .min(1)
      .max(20),
    xLabel: z.string().max(80).optional(),
    yLabel: z.string().max(80).optional(),
    description: z.string().max(800).optional(),
    analysis: z
      .object({
        zeros: z.boolean().optional(),
        extrema: z.boolean().optional(),
        intersections: z.boolean().optional(),
        tangents: z
          .array(
            z.object({
              x: z.union([finiteNumber, z.string().min(1).max(60)]),
              label: z.string().max(80).optional(),
            }),
          )
          .max(8)
          .optional(),
        integrals: z
          .array(
            z.object({
              from: z.union([finiteNumber, z.string().min(1).max(60)]),
              to: z.union([finiteNumber, z.string().min(1).max(60)]),
              label: z.string().max(80).optional(),
            }),
          )
          .max(8)
          .optional(),
      })
      .optional(),
  })
  .passthrough();

const categoryChartPayload = z
  .object({
    categories: z.array(categorySchema).min(1).max(MAX_VISUALIZATION_POINTS).optional(),
    series: z.array(numericSeriesSchema).min(1).max(20),
    xLabel: z.string().max(80).optional(),
    yLabel: z.string().max(80).optional(),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const sharePayload = z
  .object({
    categories: z.array(categorySchema).min(1).max(100),
    series: z.array(numericSeriesSchema).length(1),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const comboPayload = categoryChartPayload.extend({
  series: z
    .array(numericSeriesSchema.extend({ kind: z.enum(['bar', 'line', 'area']) }))
    .min(1)
    .max(20),
});

const scatterPayload = z
  .object({
    series: z.array(scatterSeriesSchema).min(1).max(20),
    xLabel: z.string().max(80).optional(),
    yLabel: z.string().max(80).optional(),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const heatmapPayload = z
  .object({
    xCategories: z.array(categorySchema).min(1).max(200),
    yCategories: z.array(categorySchema).min(1).max(200),
    values: z.array(z.array(cellNumber).min(1).max(200)).min(1).max(200),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const radarPayload = z
  .object({
    indicators: z
      .array(z.object({ name: z.string().min(1).max(80), max: finiteNumber.positive().optional() }))
      .min(3)
      .max(24),
    series: z.array(numericSeriesSchema).min(1).max(8),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const boxplotSeriesSchema = z
  .object({
    ...seriesHeader,
    data: z
      .array(z.tuple([finiteNumber, finiteNumber, finiteNumber, finiteNumber, finiteNumber]))
      .min(1)
      .max(MAX_VISUALIZATION_POINTS),
  })
  .passthrough();
const boxplotPayload = z
  .object({
    categories: z.array(categorySchema).min(1).max(MAX_VISUALIZATION_POINTS),
    series: z.array(boxplotSeriesSchema).min(1).max(20),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const paperChartSeriesSchema = numericSeriesSchema.extend({
  kind: z.enum(['line', 'bar', 'scatter']).optional(),
});
const paperChartPayload = z
  .object({
    categories: z.array(categorySchema).min(1).max(MAX_VISUALIZATION_POINTS).optional(),
    series: z.array(paperChartSeriesSchema).min(1).max(20),
    xLabel: z.string().max(80).optional(),
    yLabel: z.string().max(80).optional(),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const graphPayload = z
  .object({
    nodes: z.array(nodeSchema).min(1).max(200),
    edges: z.array(edgeSchema).max(400),
    direction: z.enum(['horizontal', 'vertical']).optional(),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const teachingPayload = z
  .object({
    items: z
      .array(
        z
          .object({
            label: z.string().min(1).max(160),
            detail: z.string().max(500).optional(),
            value: z.union([finiteNumber, z.string().max(120)]).optional(),
            role: z.string().max(40).optional(),
          })
          .passthrough(),
      )
      .max(200)
      .optional(),
    nodes: z.array(nodeSchema).max(200).optional(),
    edges: z.array(edgeSchema).max(400).optional(),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const coordinateSchema = z.tuple([finiteNumber, finiteNumber]);
const geometryShapeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('point'),
    at: coordinateSchema,
    label: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal('segment'),
    from: coordinateSchema,
    to: coordinateSchema,
    label: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal('circle'),
    center: coordinateSchema,
    radius: finiteNumber.positive(),
    label: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal('polygon'),
    points: z.array(coordinateSchema).min(3).max(32),
    label: z.string().max(120).optional(),
  }),
]);
const geometryPayload = z
  .object({
    shapes: z.array(geometryShapeSchema).min(1).max(80),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const extensionPayload = z
  .object({
    /* Capped by the transport, not by taste: an argument object larger than
     MAX_TOOL_ARGUMENT_CHARS is truncated before it reaches this validator,
     so promising 100 KB here guaranteed an unparseable call. */
    source: z.string().min(1).max(MAX_TOOL_STRING_FIELD_CHARS),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const mathConstructionPayload = z
  .object({
    appName: z.enum(['geometry', 'graphing', '3d']).optional(),
    commands: z.array(z.string().min(1).max(500)).min(1).max(80),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const geometry3dPayload = z
  .object({
    objects: z
      .array(
        z
          .object({
            type: z.enum(['box', 'sphere', 'cylinder', 'cone']),
            position: z.tuple([finiteNumber, finiteNumber, finiteNumber]).optional(),
            size: z.tuple([finiteNumber, finiteNumber, finiteNumber]).optional(),
            label: z.string().max(120).optional(),
          })
          .passthrough(),
      )
      .min(1)
      .max(80),
    description: z.string().max(800).optional(),
  })
  .passthrough();

const envelope = z
  .object({
    version: z.literal(1),
    template: z.enum(VISUALIZATION_TEMPLATES),
    title: z.string().min(1).max(120),
    caption: z.string().max(500).optional(),
    accessibilitySummary: z.string().min(1).max(800),
    payload: z.unknown(),
  })
  .strict();

function schemaFor(template: string): z.ZodTypeAny {
  if (template === 'function') return functionPayload;
  if (['line', 'area', 'bar', 'stacked_bar', 'histogram'].includes(template))
    return categoryChartPayload;
  if (template === 'combo') return comboPayload;
  if (['pie', 'donut', 'funnel'].includes(template)) return sharePayload;
  if (template === 'scatter') return scatterPayload;
  if (template === 'heatmap') return heatmapPayload;
  if (template === 'radar') return radarPayload;
  if (template === 'boxplot') return boxplotPayload;
  if (template === 'paper_chart') return paperChartPayload;
  if (
    [
      'knowledge_graph',
      'flowchart',
      'sequence',
      'state',
      'tree',
      'mindmap',
      'network',
      'concept_map',
    ].includes(template)
  )
    return graphPayload;
  if (template === 'math_construction') return mathConstructionPayload;
  if (template === 'geometry_3d') return geometry3dPayload;
  if (template === 'geometry') return geometryPayload;
  if (template === 'whiteboard') return teachingPayload;
  if (['svg_illustration', 'interactive_simulation'].includes(template)) return extensionPayload;
  return teachingPayload;
}

const NUMBER_RULE =
  'Write every value as a JSON number (12.5, not "12.5" or "12.5%") and use null for a missing measurement.';
const POINT_RULE = `Keep each series at or below ${MAX_VISUALIZATION_POINTS} points; longer data is downsampled.`;
const ID_RULE =
  'Give every node a unique short id; ASCII letters, digits and underscores are safest (other ids are rewritten automatically).';
const COMMON_GRAPH_PAYLOAD = {
  nodes: [
    { id: 'start', label: 'Start' },
    { id: 'finish', label: 'Finish' },
  ],
  edges: [{ from: 'start', to: 'finish', label: 'next' }],
};
const COMMON_NUMERIC_PAYLOAD = {
  categories: ['A', 'B', 'C'],
  series: [{ name: 'Value', data: [3, 5, 4] }],
};

/**
 * The prompt guide and correction examples derive from this per-template
 * contract; schemaFor() applies the matching executable Zod validator.
 * Keep each payload example executable by validateVisualizationSpec().
 */
export const VISUALIZATION_TEMPLATE_CONTRACTS = {
  function: {
    guidance:
      'payload.functions is an array of {expression,label?,domain?}. Put related Cartesian curves in this one array. Send each right-hand side as an executable expression (x^2, not y = x^2) and write its display label in LaTeX. Expressions use x, pi, e, + - * / ^, parentheses, comparisons (< > <= >= == != returning 1/0) and the ternary branch for piecewise curves (x > 0 ? x^2 : 0), plus named functions such as sin(x), ln(x), sqrt(x), sign(x), heaviside(x), min(a,b,...), max(a,b,...) and if(cond,yes,no); prefer explicit multiplication (2*x) and always call functions with parentheses. domain, when supplied, is [min,max] with min < max. In a bound panel, an expression may embed {key} placeholders (e.g. "sin(x*{k})") that live slider/choice state substitutes at render; keep domain literal numbers. Optional payload.annotations draw teaching callouts on the first curve: [{kind:"point",x,y,label?,color?}, {kind:"line",axis:"x"|"y",value,label?,color?}, {kind:"band",x1,x2,color?}] with color a palette role (primary, secondary, comparison, highlight, baseline, success, danger). Annotation numbers may be literals, {state:key} / {op,args} expressions, or "{key}" placeholder strings. Optional payload.analysis computes and marks features numerically at render: {zeros:true,extrema:true,intersections:true,tangents:[{x,label?}],integrals:[{from,to,label?}]} — zeros/extrema/intersections are found automatically; tangents draw the tangent line at x; integrals shade the area and report the value. Use analysis instead of hand-computed annotations whenever the features depend on bound slider state.',
    payload: {
      functions: [{ expression: 'sin(x)', label: '$\\sin(x)$', domain: [-6.28, 6.28] }],
      xLabel: '$x$',
      yLabel: '$y$',
    },
  },
  line: {
    guidance: `payload is {categories?,series:[{name?,role?,data:[numbers]}],xLabel?,yLabel?,annotations?}. series is always an array of objects. ${NUMBER_RULE} If categories is present, every series.data has exactly one value per category. Use xValues instead of categories for numeric coordinates such as elapsed time: one finite unique x per sample, including explicit null for missing y; add xLabel/yLabel with units. ${POINT_RULE} Optional annotations (point/line/band callouts on the first series) follow the function-template contract.`,
    payload: COMMON_NUMERIC_PAYLOAD,
  },
  area: {
    guidance: `Use the line-chart payload: categories? (or xValues for a numeric axis) plus an array of numeric series. ${NUMBER_RULE} If categories is present, every series.data has exactly one value per category. ${POINT_RULE}`,
    payload: COMMON_NUMERIC_PAYLOAD,
  },
  bar: {
    guidance: `Use categories plus an array of one or more numeric series. ${NUMBER_RULE} If categories is present, every series.data has exactly one value per category. Keep labels short. ${POINT_RULE}`,
    payload: COMMON_NUMERIC_PAYLOAD,
  },
  stacked_bar: {
    guidance: `Compare totals and their composition across categories. Each named series is one contribution to the stack, with one value per category. Use common units. Positive and negative values stack separately. ${NUMBER_RULE} ${POINT_RULE}`,
    payload: {
      categories: ['Jan', 'Feb', 'Mar'],
      series: [
        { name: 'Solar', data: [4, 6, 8] },
        { name: 'Wind', data: [7, 5, 6] },
      ],
    },
  },
  combo: {
    guidance: `Combine bar, line and area on a shared y axis. Give each series kind "bar", "line" or "area", a distinct name, and one value per category. Use the same units for all series. ${NUMBER_RULE} ${POINT_RULE}`,
    payload: {
      categories: ['Jan', 'Feb', 'Mar'],
      series: [
        { name: 'Actual', kind: 'bar', data: [7, 9, 8] },
        { name: 'Target', kind: 'line', data: [8, 8, 9] },
      ],
    },
  },
  scatter: {
    guidance: `payload.series is an array of {name?,data:[[x,y],...]}; every data item is one numeric [x,y] pair or {x,y}. Do not send categories. ${POINT_RULE}`,
    payload: {
      series: [
        {
          name: 'Samples',
          data: [
            [1, 2],
            [2, 4],
            [3, 3],
          ],
        },
      ],
      xLabel: 'x',
      yLabel: 'y',
    },
  },
  pie: {
    guidance: `Use exactly one series and provide categories plus the same number of non-negative numeric values. ${NUMBER_RULE} Pie data represents parts of one whole.`,
    payload: { categories: ['A', 'B', 'C'], series: [{ name: 'Share', data: [45, 35, 20] }] },
  },
  donut: {
    guidance: `Show parts of one whole as a ring. Supply categories and one series with a non-negative value per category and at least one positive value. ${NUMBER_RULE}`,
    payload: {
      categories: ['Study', 'Practice', 'Review'],
      series: [{ name: 'Minutes', data: [30, 20, 10] }],
    },
  },
  funnel: {
    guidance: `Show measurements at successive stages. Supply categories in process order and one series with a non-negative value per stage and at least one positive value. Stage order stays as supplied. ${NUMBER_RULE}`,
    payload: {
      categories: ['Visited', 'Started', 'Completed'],
      series: [{ name: 'Learners', data: [120, 80, 45] }],
    },
  },
  histogram: {
    guidance: `Use categories as precomputed bin labels and numeric series as non-negative bin counts. ${NUMBER_RULE} If categories is present, every series.data has exactly one value per category. Do not ask this renderer to calculate raw observations into bins.`,
    payload: {
      categories: ['0–10', '10–20', '20–30'],
      series: [{ name: 'Count', data: [4, 9, 3] }],
    },
  },
  heatmap: {
    guidance: `payload is {xCategories:[...],yCategories:[...],values:[[...],...]}. values has one row per yCategory and one number (or null) per xCategory. Keep the grid modest — the whole spec must stay under 256 KB.`,
    payload: {
      xCategories: ['Mon', 'Tue'],
      yCategories: ['AM', 'PM'],
      values: [
        [2, 4],
        [3, 1],
      ],
    },
  },
  radar: {
    guidance:
      'payload is {indicators:[{name,max?}],series:[{name?,data:[numbers]}]}. Each series.data has one value per indicator; use 3–12 indicators.',
    payload: {
      indicators: [
        { name: 'Speed', max: 10 },
        { name: 'Power', max: 10 },
        { name: 'Focus', max: 10 },
      ],
      series: [
        { name: 'A', data: [8, 6, 9] },
        { name: 'B', data: [6, 9, 7] },
      ],
    },
  },
  boxplot: {
    guidance:
      'Use categories plus numeric five-number summaries. Each series.data item is [min,q1,median,q3,max], ordered from smallest to largest. If categories is present, the number of summaries matches it.',
    payload: { categories: ['Group A'], series: [{ name: 'Scores', data: [[2, 4, 5, 7, 9]] }] },
  },
  flowchart: {
    guidance: `payload is {nodes:[{id,label,detail?}],edges:[{from,to,label?}],direction?}. direction may be horizontal or vertical. ${ID_RULE} Every edge endpoint must name a node id.`,
    payload: COMMON_GRAPH_PAYLOAD,
  },
  sequence: {
    guidance:
      'Use the graph payload: nodes are participants and edges are messages. Every edge endpoint must name a participant; put message text in edge.label.',
    payload: COMMON_GRAPH_PAYLOAD,
  },
  state: {
    guidance:
      'Use the graph payload: nodes are states and edges are transitions. Every transition endpoint must name a state; put the transition name in edge.label.',
    payload: COMMON_GRAPH_PAYLOAD,
  },
  tree: {
    guidance:
      'Use the graph payload as one directed tree: one root, every other node has one parent, and there are no cycles. Every edge endpoint must name a node.',
    payload: {
      nodes: [
        { id: 'root', label: 'Root' },
        { id: 'child', label: 'Child' },
      ],
      edges: [{ from: 'root', to: 'child' }],
    },
  },
  mindmap: {
    guidance:
      'Use the graph payload as one directed hierarchy: one root, every other node has one parent, and there are no cycles. Keep each label concise.',
    payload: {
      nodes: [
        { id: 'root', label: 'Topic' },
        { id: 'branch', label: 'Branch' },
      ],
      edges: [{ from: 'root', to: 'branch' }],
    },
  },
  network: {
    guidance: `Use the graph payload for nodes and links. ${ID_RULE} Every edge endpoint must name a node id.`,
    payload: COMMON_GRAPH_PAYLOAD,
  },
  timeline: {
    guidance:
      'payload.items is an array of 2–12 events ordered from earliest to latest (items beyond 12 are dropped). Use {label,value?,detail?}; value is a concise date or time label.',
    payload: {
      items: [
        { label: 'Start', value: '2020' },
        { label: 'Launch', value: '2024' },
      ],
    },
  },
  comparison: {
    guidance:
      'payload.items contains 2–8 alternatives as {label,value?,detail?}. Use a short value and a concise detail for each alternative.',
    payload: {
      items: [
        { label: 'Option A', value: 'Low cost', detail: 'Fewer features' },
        { label: 'Option B', value: 'Flexible', detail: 'More setup' },
      ],
    },
  },
  process: {
    guidance:
      'payload.items is an ordered list of 2–12 steps as {label,detail?}. Put explanations in detail.',
    payload: {
      items: [{ label: 'Collect data' }, { label: 'Compare results' }, { label: 'Decide' }],
    },
  },
  number_line: {
    guidance:
      'payload.items contains 2–12 {label,value:number} points. Values must be finite, distinct, and within ±1,000,000,000; put the point label in label.',
    payload: {
      items: [
        { label: 'A', value: -2 },
        { label: 'Zero', value: 0 },
        { label: 'B', value: 3 },
      ],
    },
  },
  geometry: {
    guidance:
      'payload.shapes supports point {type:"point",at:[x,y]}, segment {type:"segment",from:[x,y],to:[x,y]}, circle {type:"circle",center:[x,y],radius}, and polygon {type:"polygon",points:[[x,y],...]}; coordinates are numeric and labels are optional.',
    payload: {
      shapes: [
        { type: 'point', at: [0, 0], label: 'O' },
        { type: 'segment', from: [0, 0], to: [3, 2], label: 'AB' },
        { type: 'circle', center: [0, 0], radius: 2 },
      ],
    },
  },
  concept_map: {
    guidance: `Use the graph payload for concepts and labeled relationships. ${ID_RULE} Every edge endpoint must name a node id.`,
    payload: COMMON_GRAPH_PAYLOAD,
  },
  svg_illustration: {
    guidance:
      'Use ONLY as a last resort for pictorial art a chart, structured graph template or demonstration scene cannot express; prefer the native structured/native options when they fit. payload.source must be one complete standalone SVG document rooted at <svg> with a viewBox and at least 24 units of margin on every side. Keep it static: no scripts, event handlers, forms, iframes, network calls, CSS imports, or external URLs. Put image/font assets inline as data URLs. Draw meaningful layers in order: connectors, main shapes, direction markers, then labels. Arrowheads stop at the node boundary and never cover a label. Keep labels in clear space, offset edge labels to one side or a background pill, and check collisions before emitting. Use theme roles rather than hardcoded colors: currentColor for ink, var(--viz-muted) for secondary text, var(--viz-line) for hairlines, and at most one accent var(--viz-accent); never hardcode red, green or blue. Text 14 to 16 units for labels, 12 to 13 for edge labels; compact paths, groups and local definitions for repeated parts; transparent background; short uncrossed leaders; formulas in text elements as short inline LaTeX; correct XML and JSON escaping; no caption line inside the SVG. No ornamental frames or scripts. For parameter changes use bound native controls or a demonstration.',
    payload: {
      source:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><circle cx="120" cy="60" r="35" fill="#4f78dd"/></svg>',
    },
  },
  interactive_simulation: {
    guidance:
      'payload.source is a self-contained HTML fragment or document with inline CSS/JavaScript. Inline scripts and handlers are allowed in the sandbox; network APIs, CSS imports, external URLs, nested frames, and forms are unavailable. Put image/font assets inline as data URLs.',
    payload: {
      source:
        '<button id="toggle">Start</button><script>document.getElementById("toggle").onclick=function(){this.textContent="Running"}</script>',
    },
  },
  paper_chart: {
    guidance: `Use categories? and an array of numeric series; each series may set kind to line, bar, or scatter. ${NUMBER_RULE} If categories is present, each data array has one value per category. ${POINT_RULE}`,
    payload: {
      categories: ['A', 'B', 'C'],
      series: [{ name: 'Result', kind: 'line', data: [3, 5, 4] }],
    },
  },
  math_construction: {
    guidance:
      'Use this template for editable GeoGebra constructions. Choose appName "graphing" for editable functions, "geometry" for planar geometry, or "3d" for spatial constructions. payload.commands is an array of GeoGebra commands, one command per string in dependency order. Use GeoGebra syntax such as f(x)=sin(x), A=(0,0), or Circle(A,4).',
    payload: { appName: 'geometry', commands: ['A=(0,0)', 'Circle(A,4)'] },
  },
  geometry_3d: {
    guidance:
      'payload.objects contains {type,position?,size?,label?}. size is [radius,unused,unused] for spheres, [radius,height,unused] for cylinders/cones, and [width,height,depth] for boxes; all supplied sizes must be positive.',
    payload: { objects: [{ type: 'sphere', position: [0, 1, 0], size: [1, 1, 1], label: 'Ball' }] },
  },
  whiteboard: {
    guidance:
      'payload.items or payload.nodes contains labeled notes. Each item becomes a movable note on an independent board. Prefer at most 30 concise notes; the validated limit is 200 notes, and every accepted note is rendered.',
    payload: { items: [{ label: 'Question' }, { label: 'Evidence' }, { label: 'Conclusion' }] },
  },
  knowledge_graph: {
    guidance:
      'Use for a knowledge graph in the reading flow: payload.nodes is [{id,label,detail?,role?}] and payload.edges is [{from,to,label?}]. Give one root/core concept the role "root" and keep the graph to roughly 12 nodes so labels stay readable; put the main supporting facts in node.detail.',
    payload: {
      nodes: [
        { id: 'derivative', label: 'Derivative', role: 'root', detail: 'Instantaneous rate of change' },
        { id: 'slope', label: 'Slope', detail: 'Tangent line in the graph' },
        { id: 'limit', label: 'Limit', detail: 'Difference quotient as h approaches 0' },
      ],
      edges: [
        { from: 'derivative', to: 'slope', label: 'measured by' },
        { from: 'derivative', to: 'limit', label: 'defined with' },
      ],
    },
  },
  exercises: {
    guidance:
      'Use for a short exercise set. payload.items is 1–20 items shaped {label: question or prompt, detail?: answer or worked solution, value?: optional hint or difficulty label}. Write questions and answers concisely; inline LaTeX in labels is supported.',
    payload: {
      items: [
        { label: 'Differentiate $f(x)=x^2$.', detail: '$f\'(x)=2x$', value: 'Basic' },
        { label: 'Find the slope at $x=3$.', detail: 'The slope is $2(3)=6$.' },
      ],
    },
  },
  typography: {
    guidance:
      'Use to arrange important prose as an editorial card. payload.items is 1–12 blocks shaped {label, detail, role?}. role is "lead" for a large opening statement (detail carries the text), "quote" for a pull quote (detail carries the quote, label the attribution), "note" for a quiet callout, or omitted for a titled section (label is the heading, detail is the paragraph). Keep paragraphs short and let the prose around the card carry the full argument.',
    payload: {
      items: [
        { label: 'Derivative', detail: 'A derivative measures the instantaneous rate of change of a function.', role: 'lead' },
        { label: 'Geometric meaning', detail: 'At each point it is the slope of the tangent line.' },
        { label: 'Common mistake', detail: 'The derivative is not the function value itself.', role: 'note' },
      ],
    },
  },
} satisfies Record<
  (typeof VISUALIZATION_TEMPLATES)[number],
  { guidance: string; payload: Record<string, unknown> }
>;

export function visualizationTemplateGuide(template?: string): string {
  const selected =
    template && template in VISUALIZATION_TEMPLATE_CONTRACTS
      ? [template as keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS]
      : VISUALIZATION_TEMPLATES;
  return selected
    .map((name) => {
      const contract = VISUALIZATION_TEMPLATE_CONTRACTS[name];
      return `- \`${name}\`: ${contract.guidance} Example payload: \`${JSON.stringify(contract.payload)}\``;
    })
    .join('\n');
}

export function visualizationTemplateCorrectionHint(template?: string | null): string {
  if (!template || !(template in VISUALIZATION_TEMPLATE_CONTRACTS)) return '';
  return VISUALIZATION_TEMPLATE_CONTRACTS[template as keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS]
    .guidance;
}

export function visualizationTemplateExample(template?: string | null): Record<string, unknown> {
  const selected = template && template in VISUALIZATION_TEMPLATE_CONTRACTS ? template : 'bar';
  const contract =
    VISUALIZATION_TEMPLATE_CONTRACTS[selected as keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS];
  return {
    version: 1,
    template: selected,
    title:
      selected === 'function'
        ? 'Sine curve'
        : selected === 'bar'
          ? 'Values'
          : `${selected.replaceAll('_', ' ')} example`,
    accessibilitySummary: `A valid ${selected.replaceAll('_', ' ')} visualization example.`,
    payload: contract.payload,
  };
}

function compactIssues(error: z.ZodError, prefix = '') {
  return error.issues.slice(0, 8).map((issue) => ({
    path: [prefix, issue.path.join('.')].filter(Boolean).join('.') || 'spec',
    message: issue.message,
  }));
}

/**
 * Normalize with the shared @socrates/core normalizer, then validate. The
 * accepted spec is exactly what the client renders, so a call the server
 * accepts can never paint an empty chart.
 */
export function validateVisualizationSpec(
  input: unknown,
  bindings?: Readonly<Record<string, unknown>>,
) {
  const { spec: normalized, warnings } = normalizeVisualizationSpec(input, bindings);
  const parsed = envelope.safeParse(normalized);
  const rawTemplate =
    normalized && typeof normalized === 'object' && !Array.isArray(normalized)
      ? (normalized as Record<string, unknown>).template
      : null;
  if (!parsed.success)
    return {
      ok: false as const,
      stage: 'envelope',
      template: typeof rawTemplate === 'string' ? rawTemplate : null,
      issues: compactIssues(parsed.error),
      warnings,
    };
  const byteLength = Buffer.byteLength(JSON.stringify(normalized), 'utf8');
  if (byteLength > 256 * 1024)
    return {
      ok: false as const,
      stage: 'size',
      template: parsed.data.template,
      issues: [{ path: 'spec', message: 'spec must not exceed 256 KB; downsample the data.' }],
      warnings,
    };
  const payload = schemaFor(parsed.data.template).safeParse(parsed.data.payload);
  if (!payload.success)
    return {
      ok: false as const,
      stage: 'payload_shape',
      template: parsed.data.template,
      issues: compactIssues(payload.error, 'payload'),
      warnings,
    };
  const semanticIssues: Array<{ path: string; message: string }> = [];
  const addIssue = (path: string, message: string) => semanticIssues.push({ path, message });
  // `safeParse` above proves the shape for the current template. Keep the
  // transport result unknown here and narrow it with the schema that matched.
  const data: unknown = payload.data;

  if (parsed.data.template === 'function') {
    const functionData = data as z.infer<typeof functionPayload>;
    functionData.functions.forEach((fn, index) => {
      if (fn.domain && fn.domain[0] >= fn.domain[1]) {
        addIssue(
          `payload.functions.${index}.domain`,
          'domain must be an increasing [min,max] pair.',
        );
        return;
      }
      try {
        /* A bound panel embeds {key} placeholders in the expression; the
           client substitutes live slider state at render. When the real
           state is known, validate the actually-bound formula — a neutral
           stand-in like `1` both rejected the valid `1/({a}-1)` at a=3 and
           would accept the division-by-zero `1/({a}-3)` there. A missing
           binding stays braced and fails to parse instead of silently
           sampling the stand-in. */
        if (bindings && hasUninitializedBinding(fn.expression, bindings)) {
          addIssue(
            `payload.functions.${index}.expression`,
            'A bound slider needs an initial numeric value in the root state or slider.value.',
          );
          return;
        }
        const bound = bindings
          ? bindFunctionExpression(fn.expression, bindings)
          : fn.expression.replace(/\{[A-Za-z0-9._:-]+\}/g, '1');
        if (bound.length > 300) throw new Error('bound expression exceeds 300 characters');
        let evaluable = bound;
        try {
          parseFunctionExpression(evaluable);
        } catch {
          /* Only fall back to the hand-written-syntax rewriter when the
             bound expression does not already parse — explicit syntax is
             preserved verbatim. */
          evaluable = normalizeFunctionExpression(bound);
        }
        const sample = sampleFunction(evaluable, fn.domain, 760);
        if (!sample.points.some((point) => Number.isFinite(point[1]))) {
          addIssue(
            `payload.functions.${index}.expression`,
            'expression has no finite values in the selected domain.',
          );
        }
      } catch (error) {
        addIssue(
          `payload.functions.${index}.expression`,
          `unsupported function expression: ${(error as Error).message}`,
        );
      }
    });
    if (functionData.analysis?.intersections && functionData.functions.length < 2)
      addIssue(
        'payload.analysis.intersections',
        'intersections need at least two functions in payload.functions.',
      );
  }

  const checkHasValues = (series: Array<{ data: Array<number | null> }>, path: string) => {
    series.forEach((entry, index) => {
      if (!entry.data.some((value) => typeof value === 'number'))
        addIssue(`${path}.${index}.data`, 'must contain at least one numeric value.');
    });
  };
  const checkSeriesLengths = (series: Array<{ data: unknown[] }>, count: number, path: string) => {
    series.forEach((entry, index) => {
      if (entry.data.length !== count)
        addIssue(
          `${path}.${index}.data`,
          `must contain exactly ${count} values to match the categories.`,
        );
    });
  };
  if (
    ['line', 'area', 'bar', 'stacked_bar', 'combo', 'histogram', 'paper_chart'].includes(
      parsed.data.template,
    )
  ) {
    const chartData =
      parsed.data.template === 'paper_chart'
        ? (data as z.infer<typeof paperChartPayload>)
        : (data as z.infer<typeof categoryChartPayload>);
    const valueAxis =
      ['line', 'area'].includes(parsed.data.template) && chartData.xAxisType === 'value';
    if (valueAxis) {
      const x = numericLineAxis(parsed.data.template, chartData);
      if (!x) {
        addIssue(
          'payload.xValues',
          'numeric x coordinates must be finite and unique numbers; ordering is normalized automatically. Use scatter for repeated coordinates.',
        );
      } else {
        chartData.series.forEach((series, index) => {
          if (series.data.length !== x.length)
            addIssue(
              'payload.series.' + index + '.data',
              'provide one value per x coordinate; use null for missing measurements.',
            );
        });
      }
    } else if (Array.isArray(chartData.categories)) {
      checkSeriesLengths(chartData.series, chartData.categories.length, 'payload.series');
    }
    checkHasValues(chartData.series, 'payload.series');
  }
  if (parsed.data.template === 'histogram') {
    (data as z.infer<typeof categoryChartPayload>).series.forEach((series, seriesIndex) =>
      series.data.forEach((value, index) => {
        if ((value ?? 0) < 0)
          addIssue(
            `payload.series.${seriesIndex}.data.${index}`,
            'histogram bin counts must be non-negative.',
          );
      }),
    );
  }
  if (['pie', 'donut', 'funnel'].includes(parsed.data.template)) {
    const share = data as z.infer<typeof sharePayload>;
    const values = share.series[0]?.data || [];
    if (values.length !== share.categories.length)
      addIssue('payload.series.0.data', 'must contain one value for each category.');
    if (!values.some((value) => (value ?? 0) > 0))
      addIssue(
        'payload.series.0.data',
        `at least one ${parsed.data.template} value must be greater than zero.`,
      );
    values.forEach((value, index) => {
      if ((value ?? 0) < 0)
        addIssue(
          `payload.series.0.data.${index}`,
          `${parsed.data.template} values must be non-negative.`,
        );
    });
  }
  if (parsed.data.template === 'scatter' && Object.hasOwn(data as object, 'categories')) {
    addIssue(
      'payload.categories',
      'scatter uses explicit [x,y] points and does not accept categories.',
    );
  }
  if (parsed.data.template === 'heatmap') {
    const heatmap = data as z.infer<typeof heatmapPayload>;
    if (!heatmap.values.some((row) => row.some((value) => typeof value === 'number')))
      addIssue('payload.values', 'must contain at least one numeric measurement.');
    if (heatmap.values.length !== heatmap.yCategories.length)
      addIssue('payload.values', 'must contain one row for each yCategory.');
    heatmap.values.forEach((row, index) => {
      if (row.length !== heatmap.xCategories.length)
        addIssue(`payload.values.${index}`, 'must contain one value for each xCategory.');
    });
  }
  if (parsed.data.template === 'radar') {
    const radar = data as z.infer<typeof radarPayload>;
    checkHasValues(radar.series, 'payload.series');
    radar.series.forEach((series, seriesIndex) => {
      if (series.data.length !== radar.indicators.length)
        addIssue(
          `payload.series.${seriesIndex}.data`,
          `must contain one value for each of the ${radar.indicators.length} indicators.`,
        );
      series.data.forEach((value, index) => {
        const max = radar.indicators[index]?.max;
        if (max !== undefined && value !== null && value > max)
          addIssue(
            `payload.series.${seriesIndex}.data.${index}`,
            `must not exceed indicator max ${max}.`,
          );
      });
    });
  }
  if (parsed.data.template === 'boxplot') {
    const boxplot = data as z.infer<typeof boxplotPayload>;
    checkSeriesLengths(boxplot.series, boxplot.categories.length, 'payload.series');
    boxplot.series.forEach((series, seriesIndex) =>
      series.data.forEach((summary, index) => {
        if (!(
          summary[0] <= summary[1] &&
          summary[1] <= summary[2] &&
          summary[2] <= summary[3] &&
          summary[3] <= summary[4]
        )) {
          addIssue(
            `payload.series.${seriesIndex}.data.${index}`,
            'five-number summary must be ordered min ≤ q1 ≤ median ≤ q3 ≤ max.',
          );
        }
      }),
    );
  }

  const graphTemplates = [
    'flowchart',
    'sequence',
    'state',
    'tree',
    'mindmap',
    'network',
    'concept_map',
  ];
  if (graphTemplates.includes(parsed.data.template)) {
    const graph = data as z.infer<typeof graphPayload>;
    const ids = new Set<string>();
    graph.nodes.forEach((node, index) => {
      if (ids.has(node.id)) addIssue(`payload.nodes.${index}.id`, 'node ids must be unique.');
      ids.add(node.id);
    });
    graph.edges.forEach((edge, index) => {
      if (!ids.has(edge.from))
        addIssue(`payload.edges.${index}.from`, 'must refer to an existing node id.');
      if (!ids.has(edge.to))
        addIssue(`payload.edges.${index}.to`, 'must refer to an existing node id.');
    });
    if (['tree', 'mindmap'].includes(parsed.data.template)) {
      const parents = new Map<string, number>();
      const children = new Map<string, string[]>();
      for (const node of graph.nodes) children.set(node.id, []);
      for (const edge of graph.edges) {
        parents.set(edge.to, (parents.get(edge.to) || 0) + 1);
        children.get(edge.from)?.push(edge.to);
      }
      const roots = graph.nodes.filter((node) => !parents.has(node.id));
      if (
        roots.length !== 1 ||
        graph.edges.length !== graph.nodes.length - 1 ||
        [...parents.values()].some((count) => count !== 1)
      ) {
        addIssue(
          'payload.edges',
          'tree and mindmap require one connected root with exactly one parent per other node.',
        );
      } else {
        const visited = new Set<string>();
        const visit = (id: string) => {
          if (visited.has(id)) return;
          visited.add(id);
          for (const child of children.get(id) || []) visit(child);
        };
        visit(roots[0].id);
        if (visited.size !== graph.nodes.length)
          addIssue(
            'payload.edges',
            'tree and mindmap must not contain cycles or disconnected nodes.',
          );
      }
    }
  }

  if (
    ['timeline', 'comparison', 'process', 'number_line', 'exercises', 'typography'].includes(
      parsed.data.template,
    )
  ) {
    const teaching = data as z.infer<typeof teachingPayload>;
    const items = teaching.items || [];
    const [minimum, maximum] =
      VISUALIZATION_ITEM_LIMITS[parsed.data.template as keyof typeof VISUALIZATION_ITEM_LIMITS];
    if (items.length < minimum || items.length > maximum)
      addIssue(
        'payload.items',
        `must contain ${minimum}–${maximum} items for ${parsed.data.template}.`,
      );
    if (parsed.data.template === 'number_line') {
      const values = items.map((item) => item.value);
      if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value)))
        addIssue('payload.items.value', 'each number-line item requires a finite numeric value.');
      if (new Set(values).size !== values.length)
        addIssue('payload.items.value', 'number-line values must be distinct.');
      if (values.some((value) => typeof value === 'number' && Math.abs(value) > 1_000_000_000))
        addIssue('payload.items.value', 'number-line values must stay within ±1,000,000,000.');
    }
  }

  if (parsed.data.template === 'geometry') {
    const geometry = data as z.infer<typeof geometryPayload>;
    geometry.shapes.forEach((shape, index) => {
      const coordinates: number[] =
        shape.type === 'point'
          ? shape.at
          : shape.type === 'segment'
            ? [...shape.from, ...shape.to]
            : shape.type === 'circle'
              ? [...shape.center, shape.radius]
              : shape.points.flat();
      if (coordinates.some((value) => Math.abs(value) > 10000))
        addIssue(`payload.shapes.${index}`, 'coordinates and radii must stay within ±10000.');
    });
  }
  if (parsed.data.template === 'geometry_3d') {
    const geometry3d = data as z.infer<typeof geometry3dPayload>;
    geometry3d.objects.forEach((object, index) => {
      if (object.size && object.size.some((value) => value <= 0 || value > 100))
        addIssue(
          `payload.objects.${index}.size`,
          'size values must be greater than zero and at most 100.',
        );
      if (object.position && object.position.some((value) => Math.abs(value) > 100))
        addIssue(`payload.objects.${index}.position`, 'position values must stay within ±100.');
    });
  }

  if (parsed.data.template === 'svg_illustration') {
    const source = String((data as z.infer<typeof extensionPayload>).source || '')
      .replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '')
      .trim();
    if (
      !/^<svg\b/i.test(source) ||
      (!/<\/svg>\s*$/i.test(source) && !/^<svg\b[^>]*\/>$/i.test(source))
    ) {
      addIssue('payload.source', 'must be one complete standalone SVG document rooted at <svg>.');
    }
  }

  if (semanticIssues.length)
    return {
      ok: false as const,
      stage: 'semantic',
      template: parsed.data.template,
      issues: semanticIssues.slice(0, 8),
      warnings,
    };
  if (['svg_illustration', 'interactive_simulation'].includes(parsed.data.template)) {
    const source = (data as z.infer<typeof extensionPayload>).source;
    /* match the frontend's
       extensionIsSafe() split exactly. `interactive_simulation`
       allows inline <script> and event handlers: the extension
       iframe runs opaque-origin under CSP `connect-src 'none'`
       with no popup permission, so a script cannot reach the
       parent page, the network, or cookies — the same containment
       a fenced ```viz block already gets. Banning scripts there
       made the "interactive" template fail validation on every
       genuinely interactive submission and burn the retry budget.
       `svg_illustration` stays script-free — it is static art.
       What remains banned for BOTH templates: nested iframe /
       object / embed / form / meta tags (meta refresh could
       self-navigate the frame), foreignObject on the static svg
       template (it smuggles an HTML subtree into "SVG art"),
       network-request APIs, CSS imports, and references other
       than local fragments or inline data URLs.
       The iframe CSP enforces the same closed-network contract. */
    const isInteractive = parsed.data.template === 'interactive_simulation';
    const tagBan = isInteractive
      ? /<(?:iframe|object|embed|form|meta)\b/i
      : /<(?:script|iframe|object|embed|form|meta|foreignObject)\b/i;
    if (tagBan.test(source)) {
      return {
        ok: false,
        stage: 'extension_safety',
        template: parsed.data.template,
        issues: [
          {
            path: 'payload.source',
            message: isInteractive
              ? '扩展源不能包含 iframe、object、embed、form 或 meta 标签。'
              : '扩展源不能包含脚本、iframe、object、embed、form、meta 或 foreignObject 标签。',
          },
        ],
      };
    }
    if (!isInteractive && /\son\w+\s*=/i.test(source)) {
      return {
        ok: false,
        stage: 'extension_safety',
        template: parsed.data.template,
        issues: [{ path: 'payload.source', message: '扩展源不能包含内联事件处理函数。' }],
        warnings,
      };
    }
    if (/\b(?:fetch|xmlhttprequest|websocket|sendbeacon|eventsource)\b/i.test(source)) {
      return {
        ok: false,
        stage: 'extension_safety',
        template: parsed.data.template,
        issues: [
          {
            path: 'payload.source',
            message: '扩展源不能包含网络请求 API（沙箱已关闭网络访问，请把数据内联进源码）。',
          },
        ],
        warnings,
      };
    }
    if (/@import\b/i.test(source)) {
      return {
        ok: false,
        stage: 'extension_safety',
        template: parsed.data.template,
        issues: [{ path: 'payload.source', message: '扩展源不能包含 CSS import；请将样式内联。' }],
        warnings,
      };
    }
    // Only local fragments and inline assets can render under this sandbox's CSP.
    const attrRe =
      /\b(?:src|href|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let match;
    while ((match = attrRe.exec(source)) !== null) {
      const value = String(match[1] || match[2] || match[3] || '').trim();
      if (/^(?:javascript|vbscript|livescript|mocha|data\s*:\s*text\/html)/i.test(value)) {
        return {
          ok: false,
          stage: 'extension_safety',
          template: parsed.data.template,
          issues: [{ path: 'payload.source', message: '扩展源包含危险 URL 协议。' }],
          warnings,
        };
      }
      if (!/^(?:#|data:(?:image\/|font\/)|blob:)/i.test(value)) {
        return {
          ok: false,
          stage: 'extension_safety',
          template: parsed.data.template,
          issues: [
            {
              path: 'payload.source',
              message: '扩展源引用了外部资源；请改用片段引用或内联 data URL。',
            },
          ],
          warnings,
        };
      }
    }
    const cssUrlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi;
    while ((match = cssUrlRe.exec(source)) !== null) {
      const value = String(match[1] || match[2] || match[3] || '').trim();
      if (!/^(?:#|data:(?:image\/|font\/)|blob:)/i.test(value)) {
        return {
          ok: false,
          stage: 'extension_safety',
          template: parsed.data.template,
          issues: [
            { path: 'payload.source', message: '扩展源包含外部 CSS 资源；请改为内联 data URL。' },
          ],
          warnings,
        };
      }
    }
  }
  return {
    ok: true as const,
    stage: 'accepted',
    template: parsed.data.template,
    spec: { ...parsed.data, payload: payload.data },
    warnings,
  };
}

export function visualizationError(
  issues: Array<{ path: string; message: string }>,
  durationMs = 0,
  retryable = true,
) {
  return {
    status: 'failed',
    errorCode: 'visual_spec_invalid',
    retryable,
    userMessage: '可视化规格有一个字段不符合要求，正在请求修正。',
    detail: issues,
    durationMs,
  };
}

export function executeVisualization(input: unknown) {
  const startedAt = Date.now();
  const validation = validateVisualizationSpec(input);
  if (!validation.ok) {
    const result = visualizationError(validation.issues!, Date.now() - startedAt);
    return {
      ...result,
      diagnostics: {
        stage: validation.stage,
        template: validation.template,
        issuePaths: validation.issues!.map((issue) => issue.path),
      },
    };
  }
  const spec = validation.spec!;
  return {
    status: 'completed',
    visualization: spec,
    output: `Visualization ready: ${spec.template} / ${spec.title}`,
    errorCode: null,
    retryable: false,
    userMessage: null,
    detail: null,
    diagnostics: { stage: 'accepted', template: spec.template, issuePaths: [] },
    durationMs: Date.now() - startedAt,
  };
}
