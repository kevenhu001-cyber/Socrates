import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INTELLIGENT_UI_TOOL, validateIntelligentUi } from '../src/services/intelligentUi.js';
import { createDemonstrationRuntime } from '../../packages/core/src/demonstration.js';
import { DEMONSTRATION_GUIDANCE } from '../src/services/demonstrationGuide.js';
import { uiContractContent } from '../src/services/uiContract.js';
const examples = JSON.parse(
  readFileSync(
    new URL('../../docs/examples/algorithmic-demonstrations.json', import.meta.url),
    'utf8',
  ),
);
test('the advanced mathematical DSL stays discoverable and executable', () => {
  const schema = INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties;
  assert.ok(schema.type.enum.includes('demonstration'));
  assert.match(schema.program.description, /sum\(i,first,last,expression\)/);
  assert.match(schema.program.description, /derivatives/);
  assert.match(schema.program.description, /get_ui_contract/);
  for (const program of Object.values(examples))
    assert.equal(
      validateIntelligentUi({
        version: 1,
        nodes: [{ id: 'new-model', type: 'demonstration', program }],
      }).ok,
      true,
    );
  const sample = JSON.parse(DEMONSTRATION_GUIDANCE.split('\n').at(-1));
  assert.equal(createDemonstrationRuntime(sample).evaluate('intensity'), 1);
});
test('the program parameter is a real schema, so arrays keep their shape', () => {
  const program = INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties.program;
  /* A free-form object gave providers no anchors and let repeated siblings
    collapse into {"item": [...]}. Named, typed properties prevent that. */
  assert.deepEqual(program.required, ['version', 'views']);
  assert.deepEqual(program.properties.version.enum, [1]);
  assert.equal(program.properties.parameters.type, 'array');
  assert.equal(program.properties.parameters.items.type, 'object');
  assert.equal(program.properties.views.type, 'array');
  assert.deepEqual(program.properties.views.items.properties.kind.enum, [
    'controls',
    'plot',
    'field',
    'trajectory',
    'scene',
    'metrics',
  ]);
  assert.equal(program.properties.views.items.properties.curves.type, 'array');
  assert.equal(program.properties.views.items.properties.values.type, 'array');
  assert.equal(program.properties.dynamics.properties.initial.type, 'object');
  assert.equal(program.properties.presets.items.properties.values.type, 'object');
  /* The guidance must state the serialization rule before the first attempt. */
  assert.match(program.description, /version is the number 1/);
  assert.match(program.description, /views is a JSON array/);
  assert.doesNotMatch(program.description, /- \{"kind":/);
});
test('the focused event timeline contract ships a runnable model', async () => {
  const guide = await uiContractContent({ kind: 'demonstration', section: 'events' });
  assert.equal(guide.ok, true);
  assert.equal(guide.pages, 1);
  const program = JSON.parse(guide.output.split('\n').at(-1));
  assert.equal(
    validateIntelligentUi({
      version: 1,
      nodes: [{ id: 'tank', type: 'demonstration', program }],
    }).ok,
    true,
  );
  const runtime = createDemonstrationRuntime(program);
  assert.equal(runtime.eventTimes.length, 3);
  assert.ok(Math.abs(runtime.eventTimes[0] - 0.575) < 1e-8);
  assert.equal(runtime.evaluate('level', runtime.eventTimes[0]), 0);
});
test('teaching recipes validate and match their analytical checkpoints', async () => {
  const guide = await uiContractContent({ kind: 'demonstration', section: 'teaching' });
  assert.equal(guide.ok, true);
  assert.equal(guide.pages, 1);
  const programs = guide.output
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map(JSON.parse);
  assert.equal(programs.length, 3);
  for (const program of programs) {
    assert.equal(
      validateIntelligentUi({
        version: 1,
        nodes: [{ id: 'teaching-demo', type: 'demonstration', program }],
      }).ok,
      true,
    );
  }
  const [cooling, oscillator, charging] = programs.map((program) =>
    createDemonstrationRuntime(program),
  );
  assert.ok(Math.abs(cooling.evaluate('temperature', Math.log(2) / 0.05) - 50) < 1e-5);
  assert.ok(oscillator.evaluate('energy', 3) < oscillator.evaluate('energy', 0));
  assert.ok(Math.abs(charging.evaluate('voltage', 1) - 5 * (1 - Math.exp(-1))) < 1e-5);
});
test('a static electrical schematic scene validates without dynamics', () => {
  const program = {
    version: 1,
    views: [
      {
        kind: 'scene',
        x: [0, 6],
        y: [0, 4],
        objects: [
          { kind: 'acSource', from: [1, 3], to: [1, 1], label: '$U_s$' },
          { kind: 'resistor', from: [1, 3], to: [3, 3], label: '$R$' },
          { kind: 'capacitor', from: [3, 3], to: [5, 3], label: '$C$' },
          {
            kind: 'path',
            points: [
              [5, 3],
              [5, 1],
              [1, 1],
            ],
          },
        ],
      },
    ],
  };
  const result = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'demo', type: 'demonstration', program }],
  });
  assert.equal(result.ok, true, result.error);
  const objectKinds =
    INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties.program.properties
      .views.items.properties.objects.items.properties.kind.enum;
  for (const kind of ['acSource', 'resistor', 'capacitor', 'inductor'])
    assert.ok(objectKinds.includes(kind), `${kind} should be in the provider schema`);
  assert.match(DEMONSTRATION_GUIDANCE, /orthogonal grid/);
});

test('a plot missing every required field reports all three in one rejection', () => {
  const program = { version: 1, views: [{ kind: 'plot' }] };
  const result = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'demo', type: 'demonstration', program }],
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /views\[0\]\.x/);
  assert.match(result.error, /views\[0\]\.y/);
  assert.match(result.error, /views\[0\]\.curves/);
  assert.ok(Array.isArray(result.failure.issues));
  assert.equal(result.failure.issues.length, 3);
});
test('a trajectory missing every required field reports all five in one rejection', () => {
  const program = { version: 1, views: [{ kind: 'trajectory' }] };
  const result = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'demo', type: 'demonstration', program }],
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /views\[0\]\.x/);
  assert.match(result.error, /views\[0\]\.y/);
  assert.match(result.error, /views\[0\]: trajectory requires program\.dynamics/);
  assert.match(result.error, /views\[0\]\.horizontal/);
  assert.match(result.error, /views\[0\]\.vertical/);
  assert.ok(Array.isArray(result.failure.issues));
  assert.equal(result.failure.issues.length, 5);
});
test('shape failures report global view limits once', () => {
  const program = {
    version: 1,
    views: [
      { kind: 'controls' },
      { kind: 'controls' },
      { kind: 'field', x: [0, 1], y: [0, 1], expression: 'x' },
      { kind: 'field', x: [0, 1], y: [0, 1], expression: 'x' },
      { kind: 'field', x: [0, 1], y: [0, 1], expression: 'x' },
      {
        kind: 'plot',
        x: [0, 1],
        y: [0, 1],
        curves: Array.from({ length: 13 }, () => ({ expression: 'x' })),
      },
    ],
  };
  const result = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'demo', type: 'demonstration', program }],
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /at most one controls view/);
  assert.match(result.error, /at most two field views/);
  assert.match(result.error, /at most twelve curves/);
});
test('invalid model-authored algorithms produce actionable validation failures', () => {
  const program = { ...examples.grating, definitions: { bad: 'document.cookie' } };
  const result = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'bad', type: 'demonstration', program }],
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /syntax/);
  const unknown = validateIntelligentUi({
    version: 1,
    nodes: [
      {
        id: 'bad',
        type: 'demonstration',
        program: { ...examples.grating, definitions: { bad: 'unknownValue' } },
      },
    ],
  });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /Unknown variable/);
});

test('all new physics guidance uses the same program format and includes editable model composition', async () => {
  const { PHYSICS_EXAMPLES } = await import('../../packages/core/src/physicsExamples.js');
  assert.match(DEMONSTRATION_GUIDANCE, /One format for new physics content/);
  assert.match(DEMONSTRATION_GUIDANCE, /examples are editable starting points/);
  assert.ok(DEMONSTRATION_GUIDANCE.includes(JSON.stringify(PHYSICS_EXAMPLES.coupledOscillators)));
  assert.ok(DEMONSTRATION_GUIDANCE.includes(JSON.stringify(PHYSICS_EXAMPLES.chargedParticle)));
  for (const [id, program] of Object.entries(PHYSICS_EXAMPLES))
    assert.equal(
      validateIntelligentUi({ version: 1, nodes: [{ id, type: 'demonstration', program }] }).ok,
      true,
      id,
    );
  const properties =
    INTELLIGENT_UI_TOOL.function.parameters.properties.nodes.items.properties.program.properties;
  assert.ok(properties.views.items.properties.objects.items.properties.kind.enum.includes('path'));
  assert.equal(properties.views.items.properties.objects.items.properties.points.maxItems, 64);
  assert.ok(properties.presets.items.properties.values.additionalProperties.anyOf);
});
