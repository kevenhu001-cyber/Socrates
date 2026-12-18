/* V1 visualization reliability: every sample the audit saw rejected (or
 * accepted but drawn empty) must now validate through BOTH the direct path
 * and the OpenUI path, rejected calls must carry template-specific guidance,
 * and truncation must be named as truncation. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateVisualizationSpec,
  MAX_VISUALIZATION_POINTS,
} from '../src/services/visualization.js';
import { inspectOpenUiProgram } from '../src/services/openUiProgram.js';
import { validateIntelligentUi } from '../src/services/intelligentUi.js';
import {
  initialStateForNodes,
  normalizeIntelligentUiArgs,
} from '../src/services/intelligentUiNormalize.js';
import { intelligentUiFeedback } from '../src/services/intelligentUiFeedback.js';
import { executeIntelligentUi } from '../src/routes/chat/pipeline/executors/intelligentUi.js';
import {
  looksTruncatedToolArguments,
  truncatedArgumentsHint,
} from '../src/services/tools/toolCallSafety.js';
import { visualizationValidationTally } from '../src/lib/telemetry.js';

const cats = (n) => Array.from({ length: n }, (_, i) => `D${i + 1}`);
const wave = (n) => Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 20) * 100) / 10);
const program = (template, title, payload, summary = '"s"') =>
  `root = Col([v])\nv = Visualization(${JSON.stringify(template)}, ${JSON.stringify(title)}, ${JSON.stringify(payload)}${summary ? `, ${summary}` : ''})`;

const NOW_ACCEPTED = [
  [
    'string numbers',
    'bar',
    { categories: ['甲', '乙', '丙'], series: [{ name: '分数', data: ['3', '5', '4'] }] },
  ],
  [
    'percent and thousands strings',
    'bar',
    { categories: ['甲', '乙'], series: [{ name: '占比', data: ['45%', '1,200'] }] },
  ],
  ['labels/values aliases', 'bar', { labels: ['甲', '乙', '丙'], values: [3, 5, 4] }],
  ['ECharts xAxis/yAxis', 'line', { xAxis: ['1月', '2月'], yAxis: [1, 2] }],
  ['series object', 'bar', { categories: ['甲', '乙'], series: { name: 'v', data: [1, 2] } }],
  [
    '{name,value} points',
    'bar',
    {
      series: [
        {
          name: 'v',
          data: [
            { name: '甲', value: 1 },
            { name: '乙', value: 2 },
          ],
        },
      ],
    },
  ],
  [
    'pie {name,value}',
    'pie',
    {
      series: [
        {
          data: [
            { name: 'A', value: 40 },
            { name: 'B', value: 60 },
          ],
        },
      ],
    },
  ],
  [
    'line null gaps',
    'line',
    { categories: ['1', '2', '3'], series: [{ name: 'v', data: [1, null, 3] }] },
  ],
  [
    'category/data length mismatch',
    'line',
    { categories: ['1', '2', '3'], series: [{ name: 'v', data: [1, 2] }] },
  ],
  ['scatter x/y columns', 'scatter', { x: [1, 2, 3], y: [2, 4, 3] }],
  [
    'flowchart Chinese ids',
    'flowchart',
    {
      nodes: [
        { id: '开始', label: '开始' },
        { id: '结束', label: '结束' },
      ],
      edges: [{ from: '开始', to: '结束' }],
    },
  ],
  [
    'flowchart hyphen ids',
    'flowchart',
    {
      nodes: [
        { id: 'step-1', label: 'A' },
        { id: 'step-2', label: 'B' },
      ],
      edges: [{ from: 'step-1', to: 'step-2' }],
    },
  ],
  [
    'timeline 13 items',
    'timeline',
    {
      items: Array.from({ length: 13 }, (_, i) => ({ label: `事件${i}`, value: String(2000 + i) })),
    },
  ],
  ['implicit multiplication', 'function', { functions: [{ expression: '2x^2+3x' }] }],
  ['single function string', 'function', { functions: 'x^2' }],
  ['XML-style function items', 'function', { functions: { item: ['sin(x)', 'cos(x)'] } }],
  [
    'formula series with constant domain',
    'function',
    { series: [{ formula: 'sin(x)', name: 'Sine' }], domain: ['-2*pi', '2*pi'] },
  ],
  ['y = prefix', 'function', { functions: [{ expression: 'y = x^2' }] }],
  [
    '5000 points with categories',
    'line',
    { categories: cats(5000), series: [{ name: 'v', data: wave(5000) }] },
  ],
  [
    '6000 points (downsampled)',
    'line',
    { categories: cats(6000), series: [{ name: 'v', data: wave(6000) }] },
  ],
  [
    'heatmap triples',
    'heatmap',
    {
      xCategories: ['a', 'b'],
      yCategories: ['x', 'y'],
      data: [
        [0, 0, 1],
        [1, 1, 2],
      ],
    },
  ],
  [
    'series[].values/title',
    'line',
    { categories: ['a', 'b'], series: [{ title: 'n', values: [1, 2] }] },
  ],
  ['series number array', 'bar', { categories: ['a', 'b'], series: [1, 2] }],
];

for (const [name, template, payload] of NOW_ACCEPTED) {
  test(`audit sample accepted on both paths: ${name}`, () => {
    const direct = validateVisualizationSpec({
      version: 1,
      template,
      title: name,
      accessibilitySummary: 's',
      payload,
    });
    assert.equal(direct.ok, true, JSON.stringify(direct.issues));
    const viaOpenUi = inspectOpenUiProgram(program(template, name, payload));
    assert.deepEqual(viaOpenUi.issues, []);
    assert.equal(viaOpenUi.visualizations.length, 1);
    /* The accepted spec is canonical: series is an array of numeric data. */
    const accepted = viaOpenUi.visualizations[0];
    if (Array.isArray(accepted.payload.series)) {
      for (const series of accepted.payload.series) {
        assert.ok(Array.isArray(series.data) && series.data.length > 0);
        assert.ok(series.data.length <= MAX_VISUALIZATION_POINTS);
      }
    }
  });
}

test('OpenUI accessibilitySummary is optional and derived from the title', () => {
  const inspected = inspectOpenUiProgram(
    program('bar', 'Scores', { categories: ['a'], series: [{ data: [1] }] }, ''),
  );
  assert.deepEqual(inspected.issues, []);
  assert.equal(inspected.visualizations[0].accessibilitySummary, 'Visualization of Scores.');
});

test('wrapped nodes and the chart payload shorthand take the native validation path', () => {
  const chart = {
    type: 'chart',
    template: ' bar ',
    data: { labels: ['A'], values: ['2'] },
  };
  for (const nodes of [[chart], chart, { item: [chart] }, { items: chart }]) {
    const result = validateIntelligentUi({ nodes });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.visualizations[0].nodeId, 'n1');
    assert.equal(result.visualizations[0].template, 'bar');
    assert.deepEqual(result.visualizations[0].payload.series[0].data, [2]);
  }
  const invalid = validateIntelligentUi({
    nodes: [{ ...chart, data: { labels: ['A'], values: ['not a number'] } }],
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.failure.stage, 'visualization');
});

test('malformed non-array nodes return structured validation feedback', async () => {
  const events = [];
  const outcome = await executeIntelligentUi(
    { nodes: 'bar' },
    { id: 'malformed-document' },
    {
      emitter: { event: (...args) => events.push(args) },
      toolPolicy: { remainingRetries: () => 2 },
    },
  );
  assert.equal(outcome.result.errorCode, 'invalid_tool_arguments');
  assert.equal(outcome.result.detail.stage, 'envelope');
  assert.equal(outcome.result.retryable, true);
  assert.match(outcome.result.correction, /nodes/);
  assert.equal(events[0][0], 'tool_result');
  assert.equal(events[0][1].ok, false);
});

test('genuinely invalid data is still rejected with structured failures', () => {
  for (const [template, payload] of [
    ['radar', { indicators: [{ name: 'A' }, { name: 'B' }], series: [{ data: [1, 2] }] }],
    ['table', { columns: ['a'], rows: [[1]] }],
    ['bar', { categories: ['a', 'b'], series: [{ data: ['x', 'y'] }] }],
  ]) {
    const inspected = inspectOpenUiProgram(program(template, 'Bad', payload));
    assert.ok(inspected.issues.length > 0, template);
    assert.equal(inspected.failures.length, 1, template);
    assert.equal(inspected.failures[0].title, 'Bad');
  }
});

test('rejected Visualization calls get template guidance and a complete example', async () => {
  const events = [];
  const source = program('bar', 'Broken', {
    categories: ['a', 'b'],
    series: [{ data: ['x', 'y'] }],
  });
  const outcome = await executeIntelligentUi(
    { version: 1, nodes: [{ id: 'chart', type: 'openui', source }] },
    { id: 'c1' },
    {
      emitter: { event: (...args) => events.push(args) },
      toolPolicy: { remainingRetries: () => 3 },
    },
  );
  assert.equal(outcome.result.status, 'failed');
  assert.match(outcome.result.correction, /Visualization "bar" contract:/);
  const example = outcome.result.correction
    .split('\n')
    .find((line) => line.startsWith('A valid call: '));
  assert.ok(example, 'correction includes a complete native example');
  const args = JSON.parse(example.slice('A valid call: '.length));
  assert.equal(args.nodes[0].type, 'visualization');
  assert.equal(args.nodes[0].template, 'bar');
  assert.equal(validateIntelligentUi(args).ok, true);
  assert.match(outcome.result.correction, /JSON numbers/);
  assert.equal(outcome.result.detail.stage, 'visualization');
  assert.equal(outcome.result.detail.visualizations[0].template, 'bar');
  assert.equal(outcome.result.detail.visualizations[0].title, 'Broken');
  assert.equal(outcome.result.retryable, true);
  assert.match(outcome.result.userMessage, /bar/);
  assert.equal(events[0][1].ok, false);
});

test('a program cut off mid-stream is reported as truncation, not as a syntax error', async () => {
  const source =
    'root = Col([v])\nv = Visualization("line", "Long", {"categories":["a","b"],"series":[{"name":"n","data":[1,';
  const validation = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'chart', type: 'openui', source }],
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.failure.stage, 'openui_truncated');
  const outcome = await executeIntelligentUi(
    { version: 1, nodes: [{ id: 'chart', type: 'openui', source }] },
    { id: 'c2' },
    { emitter: { event() {} } },
  );
  assert.equal(outcome.result.errorCode, 'arguments_truncated');
  assert.match(outcome.result.correction, /cut off/);
  assert.match(outcome.result.correction, /fewer data points/);
  assert.equal(outcome.result.detail.truncated, true);
});

test('accepted surfaces return normalized specs tagged with their node', async () => {
  const source = program('bar', 'Alias', { labels: ['甲', '乙'], values: ['3', 5] });
  const outcome = await executeIntelligentUi(
    { version: 1, nodes: [{ id: 'chart', type: 'openui', source }] },
    { id: 'c3' },
    { emitter: { event() {} } },
  );
  assert.equal(outcome.result.status, 'completed');
  const [spec] = outcome.result.visualizations;
  assert.equal(spec.nodeId, 'chart');
  assert.equal(spec.index, 0);
  assert.deepEqual(spec.payload, { categories: ['甲', '乙'], series: [{ data: [3, 5] }] });
});

test('validation outcomes are counted by tool, outcome, stage and template', async () => {
  const before =
    visualizationValidationTally()['render_intelligent_ui|rejected|visualization|bar'] || 0;
  const source = program('bar', 'Broken', { categories: ['a'], series: [{ data: ['nope'] }] });
  await executeIntelligentUi(
    { version: 1, nodes: [{ id: 'chart', type: 'openui', source }] },
    { id: 'c4' },
    { emitter: { event() {} } },
  );
  assert.equal(
    visualizationValidationTally()['render_intelligent_ui|rejected|visualization|bar'],
    before + 1,
  );
});

test('transport-level truncation detection', () => {
  assert.equal(
    looksTruncatedToolArguments('{"version":1,"nodes":[{"id":"a","source":"root = Col(['),
    true,
  );
  assert.equal(looksTruncatedToolArguments('{"a":1'), true);
  assert.equal(looksTruncatedToolArguments('{"a":1}'), false);
  assert.equal(looksTruncatedToolArguments('not json'), false);
  assert.match(truncatedArgumentsHint('render_intelligent_ui'), /downsample/);
  assert.doesNotMatch(truncatedArgumentsHint('web_search'), /downsample/);
});

test('all-missing heatmap and radar measurements are rejected instead of drawing empty charts', () => {
  for (const [template, payload] of [
    ['heatmap', { xCategories: ['A'], yCategories: ['Row'], values: [[null]] }],
    [
      'radar',
      {
        indicators: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
        series: [{ data: [null, null, null] }],
      },
    ],
  ]) {
    const result = validateVisualizationSpec({
      version: 1,
      template,
      title: 'Missing',
      accessibilitySummary: 'Missing',
      payload,
    });
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'semantic');
    assert.match(JSON.stringify(result.issues), /numeric/);
  }
});

test('function corrections preserve functions rather than instructing a switch to numeric series', async () => {
  const { intelligentUiFeedback } = await import('../src/services/intelligentUiFeedback.js');
  const feedback = intelligentUiFeedback('Bad formula', {
    stage: 'visualization',
    componentType: 'visualization',
    componentKind: 'function',
    sourceChars: 0,
    failures: [
      {
        template: 'function',
        stage: 'payload_shape',
        title: 'Formula',
        issues: [{ path: 'payload.functions', message: 'Required' }],
      },
    ],
  });
  assert.match(feedback.correction, /functions.*expression/);
  assert.doesNotMatch(feedback.correction, /keep series as an array|keep series as an array/i);
});

test('line tools preserve explicitly measured horizontal distances and paired series', () => {
  const render = (payload, template = 'line') =>
    validateIntelligentUi({ nodes: [{ type: 'visualization', template, payload }] });
  const result = render({
    xValues: [10, 0, 1, 4],
    series: [{ data: [19, 4, 6, null] }, { data: [8, null, 5, 7] }],
    xLabel: 'time (s)',
    yLabel: 'current (mA)',
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.visualizations[0].payload, {
    xAxisType: 'value',
    categories: [0, 1, 4, 10],
    series: [{ data: [4, 6, null, 19] }, { data: [null, 5, 7, 8] }],
    xLabel: 'time (s)',
    yLabel: 'current (mA)',
  });
  const labels = render({ categories: [2020, 2022, 2030], series: [{ data: [2, 3, 4] }] });
  assert.equal(labels.ok, true);
  assert.equal(labels.visualizations[0].payload.xAxisType, undefined);
  const area = render(
    {
      xAxis: { type: 'value', data: ['1e-3', '4e-3', '0'] },
      y: [8, 9, null],
    },
    'area',
  );
  assert.equal(area.ok, true, area.error);
  assert.deepEqual(area.visualizations[0].payload.categories, [0, 0.001, 0.004]);
  assert.deepEqual(area.visualizations[0].payload.series[0].data, [null, 8, 9]);
  for (const [xValues, data, expected] of [
    [[0, 0, 10], [1, 2, 4], /numeric x coordinates must be finite and unique/],
    [[0, 'unknown', 10], [1, 2, 4], /numeric x coordinates must be finite and unique/],
    [[0, 1, 10], [1, 4], /provide one value per x coordinate/],
  ]) {
    const bad = render({ xValues, series: [{ data }] });
    assert.equal(bad.ok, false);
    assert.match(bad.error, expected);
  }
});

test('native bound state validates the real formula and keeps the template literal', () => {
  const nodes = (expression, state = { a: 3, t: 2 }) => [
    { id: 'p', type: 'panel', state },
    {
      id: 'v',
      type: 'visualization',
      parent: 'p',
      template: 'function',
      payload: { functions: [{ expression, domain: [0, 0.5] }] },
    },
  ];
  for (const expression of ['1/({a}-1)+x', '{a}x^2', 'sin({a}x)', 'sqrt({a}-2+x)', '{t}^2']) {
    const result = validateIntelligentUi({ nodes: nodes(expression) });
    assert.equal(result.ok, true, `${expression}: ${result.error ?? ''}`);
    /* The stored expression must keep the {key} template — the surface binds
       live slider state at render; freezing the sampled value would break
       the widget. */
    assert.equal(result.visualizations[0].payload.functions[0].expression, expression);
  }
  /* Negative bindings are parenthesised: -2^2 would misread as -(2^2). */
  const negative = validateIntelligentUi({ nodes: nodes('sqrt({a}^2-1)+x', { a: -2 }) });
  assert.equal(negative.ok, true, negative.error);
  /* The old `1` stand-in accepted `1/({a}-3)+x` at a=3 — a real
     division-by-zero. The actually-bound value must reject it, while a=1
     still makes the valid `1/({a}-1)` template fail there. */
  const divisionByZero = validateIntelligentUi({ nodes: nodes('1/({a}-3)+x') });
  assert.equal(divisionByZero.ok, false);
  const stillInvalid = validateIntelligentUi({ nodes: nodes('1/({a}-1)+x', { a: 1 }) });
  assert.equal(stillInvalid.ok, false);
  const badSyntax = validateIntelligentUi({ nodes: nodes('1/({a}-1)+x)') });
  assert.equal(badSyntax.ok, false);
  /* A placeholder with no binding stays braced and unparseable — never
     silently sampled as the neutral `1`. */
  const unbound = validateIntelligentUi({ nodes: nodes('{missing}^2+x') });
  assert.equal(unbound.ok, false);
});

test('node-level function aliases collect into the payload without mutating input', () => {
  const input = {
    nodes: [
      { type: 'panel', id: 'p' },
      { id: 's', parent: 'p', type: 'slider', bind: 'a', min: '-3', max: 3, value: '-2' },
      {
        id: 'v',
        parent: 'p',
        type: 'visualization',
        template: 'function',
        formula: 'sqrt({state:a}^2-1)+x',
        domain: ['0', '2*pi'],
        xLabel: 'x (rad)',
      },
    ],
  };
  const saved = structuredClone(input);
  const normalized = normalizeIntelligentUiArgs(input);
  assert.deepEqual(input, saved);
  assert.deepEqual(normalizeIntelligentUiArgs(normalized), normalized);
  assert.deepEqual(initialStateForNodes(normalized.nodes), { a: -2 });
  const result = validateIntelligentUi(normalized);
  assert.ok(result.ok, result.error);
  const payload = result.visualizations[0].payload;
  assert.equal(payload.xLabel, 'x (rad)');
  assert.deepEqual(payload.functions[0].domain, [0, 2 * Math.PI]);
  assert.equal(payload.functions[0].expression, input.nodes[2].formula);
});

test('function field aliases and payload authority are preserved end to end', () => {
  const panel = { type: 'panel', id: 'p' };
  /* A node-level string functions field and domain collect into payload. */
  const direct = validateIntelligentUi({
    nodes: [
      panel,
      {
        id: 'v',
        parent: 'p',
        type: 'visualization',
        template: 'function',
        functions: 'x^2',
        domain: [0, 1],
      },
    ],
  });
  assert.ok(direct.ok, direct.error);
  assert.equal(direct.visualizations[0].payload.functions[0].expression, 'x^2');
  assert.deepEqual(direct.visualizations[0].payload.functions[0].domain, [0, 1]);
  /* A canonical payload beats node-level aliases in the same group. */
  const canonical = validateIntelligentUi({
    nodes: [
      panel,
      {
        id: 'v',
        parent: 'p',
        type: 'visualization',
        template: 'function',
        expression: 'x^3',
        domain: [9, 9],
        payload: { functions: ['sin(x)'], xRange: [1, 2] },
      },
    ],
  });
  assert.ok(canonical.ok, canonical.error);
  assert.equal(canonical.visualizations[0].payload.functions[0].expression, 'sin(x)');
  assert.deepEqual(canonical.visualizations[0].payload.functions[0].domain, [1, 2]);
  /* Chart shorthand with an inline function source becomes a visualization. */
  const shorthand = validateIntelligentUi({
    nodes: [
      panel,
      {
        id: 'v',
        parent: 'p',
        type: 'chart',
        chartType: 'function',
        expression: 'x^2',
        domain: [0, 1],
      },
    ],
  });
  assert.ok(shorthand.ok, shorthand.error);
  assert.equal(shorthand.visualizations[0].payload.functions[0].expression, 'x^2');
});

test('function domains and slider defaults share one honest contract', async () => {
  const panel = { type: 'panel', id: 'p' };
  const viz = (expression, domain, extra = {}) => ({
    id: 'v',
    parent: 'p',
    type: 'visualization',
    template: 'function',
    expression,
    domain,
    ...extra,
  });
  /* sqrt(x) over a fully negative domain has no finite values: the user-facing
     feedback must name the empty range, not a malformed interval. */
  const empty = validateIntelligentUi({ nodes: [panel, viz('sqrt(x)', [-4, -1])] });
  assert.equal(empty.ok, false);
  const feedback = intelligentUiFeedback(empty.error, empty.failure);
  assert.match(feedback.userMessage, /无有效数值/);
  /* An equal-endpoint domain survives normalization so the semantic check
     rejects it with a real path instead of silently deleting it. */
  const collapsed = validateIntelligentUi({ nodes: [panel, viz('x^2', [1, 1])] });
  assert.equal(collapsed.ok, false);
  assert.ok(collapsed.failure.issues.some((issue) => issue.path.endsWith('.domain')));
  /* A bound slider without a value or root state keeps the placeholder
     unbound — the formula then fails validation rather than guessing 1. */
  const unbound = validateIntelligentUi({
    nodes: [
      panel,
      { id: 's', parent: 'p', type: 'slider', bind: 'a', min: -3, max: 3 },
      viz('{a}x^2', [0, 1]),
    ],
  });
  assert.equal(unbound.ok, false);
  /* Authoritative root state wins over a slider hint, even out of range. */
  const rooted = validateIntelligentUi({
    nodes: [
      { type: 'panel', id: 'p', state: { a: 1 } },
      { id: 's', parent: 'p', type: 'slider', bind: 'a', min: -3, max: 3, value: 999 },
      viz('{a}x^2', [0, 1]),
    ],
  });
  assert.ok(rooted.ok, rooted.error);
  /* But an out-of-range root value is named at the binding itself. */
  const outOfRange = validateIntelligentUi({
    nodes: [
      { type: 'panel', id: 'p', state: { a: 999 } },
      { id: 's', parent: 'p', type: 'slider', bind: 'a', min: -3, max: 3 },
      viz('{a}x^2', [0, 1]),
    ],
  });
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.failure.issues.some((issue) => issue.path === 'nodes.s.bind'));
  /* Dangerous keys are still never admitted through the slider fallback. */
  const normalized = normalizeIntelligentUiArgs({
    nodes: [
      { type: 'panel', id: 'p' },
      { id: 's', parent: 'p', type: 'slider', bind: '__proto__', value: 1 },
    ],
  });
  assert.deepEqual(initialStateForNodes(normalized.nodes), {});
});

test('declared but uninitialized slider names cannot be silently rewritten as x', () => {
  for (const expression of ['{t}^2', '{state:t}^2', '{theta}^2', '{r}^2', '{z}^2']) {
    const slider = {
      id: 's',
      type: 'slider',
      bind: expression.match(/(?:state:)?(\w+)\}/)[1],
    };
    const plot = { id: 'v', type: 'visualization', template: 'function', expression };
    const result = validateIntelligentUi({ nodes: [slider, plot] });
    assert.equal(result.ok, false, expression);
    assert.match(result.error, /bound slider/);
    assert.match(intelligentUiFeedback(result.error, result.failure).userMessage, /滑块缺少初始值/);
    const initialized = validateIntelligentUi({ nodes: [{ ...slider, value: 0 }, plot] });
    assert.ok(initialized.ok, initialized.error);
    assert.equal(initialized.visualizations[0].payload.functions[0].expression, expression);
  }
  assert.equal(validateIntelligentUi({ template: 'function', expression: 't^2' }).ok, true);
});
