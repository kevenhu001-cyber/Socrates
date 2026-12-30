import test, { after } from 'node:test';

// Importing the native dispatcher starts the shared PostgreSQL listener.
after(async () => {
  const { shutdownPubsub } = await import('../src/lib/pubsub.js');
  await shutdownPubsub();
});
import assert from 'node:assert/strict';
import { validateIntelligentUi, INTELLIGENT_UI_TOOL } from '../src/services/intelligentUi.js';
import { normalizeIntelligentUiArgs } from '../src/services/intelligentUiNormalize.js';
import { executeIntelligentUi } from '../src/routes/chat/pipeline/executors/intelligentUi.js';
import { appendToolRoutingHints } from '../src/routes/chat/prepare/prompts.js';
import { SERVER_SYSTEM_POLICY } from '../src/lib/chatPolicy.js';

const node = { id: 'root', type: 'panel', title: 'A useful view' };
test('native UI validates version, node bounds, identity and parent graph', () => {
  assert.equal(
    validateIntelligentUi({
      version: 1,
      nodes: [node, { id: 'text', type: 'text', parent: 'root', text: 'Hello' }],
    }).ok,
    true,
  );
  assert.equal(
    validateIntelligentUi({
      version: 1,
      nodes: [
        node,
        { id: 'notify', type: 'toggle', parent: 'root', bind: 'notify', label: 'Notify' },
      ],
    }).ok,
    true,
  );
  for (const document of [
    { version: 2, nodes: [node] },
    { version: 1, nodes: [] },
    { version: 1, nodes: [node, node] },
    { version: 1, nodes: [{ ...node, type: 'script' }] },
    { version: 1, nodes: [{ ...node, parent: 'missing' }] },
    { version: 1, nodes: [{ ...node, parent: 'root' }] },
    { version: 1, nodes: Array.from({ length: 81 }, (_, i) => ({ ...node, id: String(i) })) },
  ])
    assert.equal(validateIntelligentUi(document).ok, false);
});
test('unsafe keys, credentials, URL schemes and nested payloads are rejected', () => {
  for (const value of [
    { action: { type: 'open_url', url: 'javascript:alert(1)' } },
    { image: 'https://user:pass@example.com/image.png' },
    { state: JSON.parse('{"__proto__":{"polluted":true}}') },
    { html: '<script>alert(1)</script>' },
  ])
    assert.equal(validateIntelligentUi({ version: 1, nodes: [{ ...node, ...value }] }).ok, false);
});
test('executor sends normal tool results without mixing UI into assistant prose', async () => {
  const events = [];
  const outcome = await executeIntelligentUi(
    { version: 1, nodes: [node] },
    { id: 'ui' },
    { emitter: { event: (...args) => events.push(args) } },
  );
  assert.equal(outcome.result.status, 'completed');
  assert.equal(events[0][0], 'tool_result');
  assert.doesNotMatch(outcome.result.output, /socrates-ui|"type"/);
});

test('native UI validation failures reach persistence outcome accounting', async () => {
  const { createToolRunner } = await import('../src/routes/chat/pipeline/toolRunner.js');
  const outcomes = [];
  const runner = createToolRunner({
    req: {},
    sessionIdFromQuery: null,
    projectIdFromBody: null,
    mode: 'chat',
    emitter: { event() {} },
    abortSignal: new AbortController().signal,
    schemaForTool: () => null,
    connectorConnectionsByProvider: {},
    projectConnectorConnectionsByProvider: {},
    onResult: (id, result) => outcomes.push({ id, result }),
    toolPolicy: { retryDelayMs: () => 0, recordResult() {}, unmarkCall() {} },
  });
  await runner(
    {
      toolName: 'render_intelligent_ui',
      call: { id: 'unsafe', function: { name: 'render_intelligent_ui' } },
      args: { version: 1, nodes: [{ ...node, parent: 'missing' }] },
    },
    ['render_intelligent_ui'],
  );
  assert.equal(outcomes[0].id, 'unsafe');
  assert.equal(outcomes[0].result.status, 'failed');
  assert.equal(outcomes[0].result.errorCode, 'invalid_tool_arguments');
});




test('legacy native UI cannot report successful nonfunctional buttons', () => {
  for (const action of [
    undefined,
    { type: 'calculate' },
    { type: 'set', key: '__proto__', value: 3 },
    { type: 'prompt' },
    { type: 'set', key: 'result' },
  ]) {
    assert.equal(
      validateIntelligentUi({
        version: 1,
        nodes: [{ id: 'action', type: 'button', label: 'Run', action }],
      }).ok,
      false,
    );
  }
});











test('native chart envelopes accept renderer aliases without guessing unknown templates', () => {
  const chart = { type: 'chart', kind: 'barChart', data: { series: [{ data: [1, 2] }] } };
  const graph = {
    type: 'visualization',
    template: ' FUNCTION_GRAPH ',
    payload: { functions: [{ expression: 'x^2' }] },
  };
  const result = validateIntelligentUi({ nodes: [chart, graph] });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(
    result.visualizations.map((item) => item.template),
    ['bar', 'function'],
  );
  for (const template of ['unknown', 'constructor']) {
    assert.equal(validateIntelligentUi({ nodes: [{ ...graph, template }] }).ok, false);
  }
});

test('compact node IDs are stable and collision-free, explicit IDs are retained', () => {
  const input = {
    nodes: [
      { type: 'panel', id: 'n2' },
      { type: 'text', text: 'A', parent: 'n2' },
      { type: 'text', text: 'B', parent: 'n2' },
    ],
  };
  const once = normalizeIntelligentUiArgs(input);
  const twice = normalizeIntelligentUiArgs(input);
  assert.deepEqual(once, twice);
  assert.deepEqual(
    once.nodes.map((node) => node.id),
    ['n2', 'n2_2', 'n3'],
  );
  assert.equal(validateIntelligentUi(input).ok, true);
  assert.equal(
    validateIntelligentUi({
      nodes: [
        { type: 'text', id: 'same', text: 'A' },
        { type: 'text', id: 'same', text: 'B' },
      ],
    }).ok,
    false,
  );
});




test('XML-style demonstration payloads are normalized into a valid program', () => {
  const args = {
    version: '1',
    nodes: [
      {
        id: ' nr ',
        type: 'Demonstration',
        title: 'Newton rings',
        program: {
          version: '1',
          parameters: {
            item: [{ id: 'lam', label: 'λ', value: '550', min: '380', max: '750', step: '10' }],
          },
          definitions: { ringI: 'lam * x' },
          views: {
            item: [
              { kind: 'controls' },
              {
                kind: 'plot',
                x: { item: ['-0.003', '0.003'] },
                y: { item: ['0', '1.05'] },
                curves: { item: [{ expression: 'ringI', label: 'I(r)' }] },
              },
            ],
          },
        },
      },
    ],
  };
  const normalized = normalizeIntelligentUiArgs(args);
  assert.equal(normalized.version, 1);
  assert.equal(normalized.nodes[0].id, 'nr');
  assert.equal(normalized.nodes[0].type, 'demonstration');
  assert.equal(normalized.nodes[0].program.version, 1);
  assert.equal(normalized.nodes[0].program.parameters[0].value, 550);
  assert.deepEqual(normalized.nodes[0].program.views[1].x, [-0.003, 0.003]);
  assert.equal(validateIntelligentUi(args).ok, true);
});

test('a demonstration without a program version defaults to version 1', () => {
  const args = {
    version: 1,
    nodes: [{ id: 'demo', type: 'demonstration', program: { views: [{ kind: 'controls' }] } }],
  };
  assert.equal(validateIntelligentUi(args).ok, true);
});

test('demonstration failures name the node and produce targeted feedback', async () => {
  const events = [];
  const outcome = await executeIntelligentUi(
    {
      version: 1,
      nodes: [{ id: 'demo', type: 'demonstration', program: { version: 1, views: [] } }],
    },
    { id: 'bad-demo' },
    { emitter: { event: (...args) => events.push(args) } },
  );
  assert.equal(outcome.result.status, 'failed');
  assert.equal(outcome.result.detail.stage, 'demonstration');
  assert.equal(outcome.result.detail.nodeId, 'demo');
  assert.match(outcome.result.error, /Demonstration node "demo"/);
  assert.match(outcome.result.correction, /version/);
  assert.match(outcome.result.correction, /JSON arrays/);
  assert.match(outcome.result.userMessage, /演示程序/);
  assert.notEqual(outcome.result.userMessage, '可视化结构不符合要求，已请模型修正。');
});

test('physics nodes survive quoted numeric parameters', () => {
  const args = {
    version: 1,
    nodes: [
      {
        id: 'p',
        type: 'physics',
        scene: 'rayleigh',
        parameters: { separation: '2.4', wavelength: '550' },
        separation: '2.4',
      },
    ],
  };
  assert.equal(validateIntelligentUi(args).ok, true);
});


test('physical scene objects validate and patch through the Intelligent UI tool contract', async () => {
  const { readFileSync } = await import('node:fs');
  const { INTELLIGENT_UI_TOOL } = await import('../src/services/intelligentUi.js');
  const { applyIntelligentUiPatch } = await import('../../packages/core/src/intelligentUiPatch.js');
  const examples = JSON.parse(
    readFileSync(
      new URL('../../docs/examples/intelligent-ui-physics.json', import.meta.url),
      'utf8',
    ),
  );
  for (const program of Object.values(examples)) {
    const input = { version: 1, nodes: [{ id: 'physical', type: 'demonstration', program }] };
    assert.equal(validateIntelligentUi(input).ok, true);
  }
  const schema = INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties.program;
  assert.ok(schema.properties.views.items.properties.kind.enum.includes('scene'));
  assert.equal(schema.properties.views.items.properties.objects.maxItems, 32);
  const nodes = [{ id: 'physical', type: 'demonstration', program: examples.oscillator }];
  const changed = structuredClone(examples.oscillator);
  changed.parameters[0].value = 2;
  const patch = applyIntelligentUiPatch(nodes, [
    { op: 'patch', nodeId: 'physical', props: { program: changed } },
  ]);
  assert.equal(patch.ok, true);
  assert.equal(patch.nodes[0].program.parameters[0].value, 2);
  assert.equal(nodes[0].program.parameters[0].value, 1);
  const bad = structuredClone(examples.oscillator);
  bad.views[0].objects[1].to = ['missing', 0];
  assert.equal(
    validateIntelligentUi({
      version: 1,
      nodes: [{ id: 'physical', type: 'demonstration', program: bad }],
    }).ok,
    false,
  );
});

test('learning cards normalize aliases and return located grading errors with the correct repair contract', async () => {
  const { intelligentUiFeedback } = await import('../src/services/intelligentUiFeedback.js');
  const quiz = {
    id: 'quiz',
    type: 'quiz',
    question: 'Choose',
    choices: ['First', 'Second'],
    answer: 'B',
  };
  assert.equal(validateIntelligentUi({ version: 1, nodes: [quiz] }).ok, true);
  const normalized = normalizeIntelligentUiArgs({ version: 1, nodes: [quiz] });
  assert.equal(normalized.nodes[0].type, 'learning');
  assert.equal(normalized.nodes[0].kind, 'quiz');
  const result = validateIntelligentUi({ version: 1, nodes: [{ ...quiz, answer: 'E' }] });
  assert.equal(result.ok, false);
  assert.equal(result.failure.stage, 'learning');
  assert.match(result.error, /nodes.quiz.correct/);
  const feedback = intelligentUiFeedback(result.error, result.failure);
  assert.match(feedback.correction, /type:"learning"/);
  assert.match(feedback.correction, /never invent an answer/i);
  assert.equal(feedback.detail.stage, 'learning');
  /* Advanced learning guidance is available on demand rather than embedded
     into every tool definition. */
  const kindDescription =
    INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties.kind.description;
  assert.ok(kindDescription.includes('get_ui_contract'));
});




test('static tables in intelligent_ui trigger telemetry warning, while interactive tables pass clean', () => {
  const staticTable = {
    version: 1,
    nodes: [{ id: 'tbl', type: 'table', columns: [{ key: 'a', label: 'A' }], rows: [{ a: '1' }] }],
  };
  const staticResult = validateIntelligentUi(staticTable);
  assert.equal(staticResult.ok, true);
  assert.ok(
    staticResult.warnings.some((w) => w.includes('static table rendered via intelligent_ui')),
  );

  const interactiveTable = {
    version: 1,
    state: { selected: '1' },
    nodes: [
      {
        id: 'tbl',
        type: 'table',
        bind: 'selected',
        columns: [{ key: 'a', label: 'A' }],
        rows: [{ a: '1' }],
      },
    ],
  };
  const interactiveResult = validateIntelligentUi(interactiveTable);
  assert.equal(interactiveResult.ok, true);
  assert.equal(
    interactiveResult.warnings.some((w) => w.includes('static table rendered via intelligent_ui')),
    false,
  );
});
