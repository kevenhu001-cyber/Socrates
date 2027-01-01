import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareToolBatch, withActivityCaptions } from '../src/routes/chat/pipeline/prepareToolBatch.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import { createConnectorActivation } from '../src/services/integrations/connectorCatalog.js';

function makeContext() {
  const entries = new Map([
    ['web_search', { enabled: true, pure: true }],
    ['code_interpreter', { enabled: true, pure: false }],
    ['web_fetch', { enabled: true, pure: true }],
    ['save_memory', { enabled: true, pure: false }],
  ]);
  return {
    toolRegistry: entries,
    toolNames: [...entries.keys()],
    toolPolicy: createToolTurnPolicy(),
    schemaForTool: () => null,
    connectorCatalog: { byTool: new Map([['web_fetch', {}]]) },
    connectorActivation: createConnectorActivation(),
  };
}

function call(id, name, args) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

test('batch canonicalizes aliases, rejects duplicates and auto-activates discovered connectors', () => {
  const ctx = makeContext();
  const prepared = prepareToolBatch(
    [
      call('one', 'search', { query: 'weather' }),
      call('two', 'web_search', { query: 'weather' }),
      call('three', 'web_fetch', { url: 'https://example.com/' }),
      call('four', 'save_memory', { text: 'fact' }),
    ],
    ctx,
    ['web_search'],
  );
  assert.equal(prepared[0].toolName, 'web_search');
  assert.equal(prepared[0].rejection, null);
  assert.ok(prepared[0].registeredArgumentsHash);
  assert.equal(prepared[1].rejection.code, 'duplicate_tool_call');
  assert.equal(prepared[2].rejection, null);
  assert.ok(prepared[2].registeredArgumentsHash);
  assert.equal(ctx.connectorActivation.has('web_fetch'), true);
  assert.equal(prepared[3].rejection.code, 'tool_not_available');
  assert.equal(prepared[3].rejection.retryable, false);
  assert.equal(ctx.toolPolicy.snapshot().callsUsed, 2);
});

test('fuzzy connector names cannot auto-activate discovery-gated tools', () => {
  const ctx = makeContext();
  const [prepared] = prepareToolBatch(
    [call('one', 'web_fetc', { url: 'https://example.com/' })],
    ctx,
    ['web_search'],
  );
  assert.equal(ctx.connectorActivation.has('web_fetch'), false);
  assert.equal(prepared.toolName, 'web_fetch');
  assert.equal(prepared.rejection.code, 'tool_not_available');
  /* Retryable keeps the runner from charging the typo to the connector's
     failure budget; a later exact call can still activate and run. */
  assert.equal(prepared.rejection.retryable, true);
  assert.equal(prepared.registeredArgumentsHash, null);
  const [exact] = prepareToolBatch(
    [call('two', 'web_fetch', { url: 'https://example.com/' })],
    ctx,
    ['web_search'],
  );
  assert.equal(ctx.connectorActivation.has('web_fetch'), true);
  assert.equal(exact.rejection, null);
});

test('normalized connector names still auto-activate', () => {
  const ctx = makeContext();
  const [prepared] = prepareToolBatch(
    [call('one', 'WEB_FETCH', { url: 'https://example.com/' })],
    ctx,
    ['web_search'],
  );
  assert.equal(ctx.connectorActivation.has('web_fetch'), true);
  assert.equal(prepared.rejection, null);
});

test('fuzzy resolution cannot authorize an effectful tool', () => {
  const ctx = makeContext();
  const [prepared] = prepareToolBatch([call('one', 'code_interprete', { code: 'print(1)' })], ctx, [
    'code_interpreter',
  ]);
  assert.equal(prepared.rejection.code, 'unknown_tool');
  assert.equal(prepared.registeredArgumentsHash, null);
  assert.equal(ctx.toolPolicy.snapshot().callsUsed, 0);
});

test('model caption travels outside execution, validation, replay arguments and duplicate keys', () => {
  const ctx = makeContext();
  const schema = { type: 'object', properties: { query: { type: 'string' } }, additionalProperties: false };
  ctx.schemaForTool = () => schema;
  const defs = [{ function: { name: 'web_search', parameters: schema } }];
  const [offered] = withActivityCaptions(defs, 'Public activity caption');
  assert.equal(offered.function.parameters.properties.activitySummary.type, 'string');
  assert.equal(schema.properties.activitySummary, undefined);
  const [first, repeat] = prepareToolBatch([
    call('a', 'web_search', { query: 'orbit', activitySummary: '查找月球轨道参数。' }),
    call('b', 'web_search', { query: 'orbit', activitySummary: '核对月球轨道' }),
  ], ctx, ['web_search']);
  assert.equal(first.summary, '查找月球轨道参数');
  assert.deepEqual(first.args, { query: 'orbit' });
  assert.deepEqual(JSON.parse(first.call.function.arguments), first.args);
  assert.equal(repeat.rejection.code, 'duplicate_tool_call');
  assert.equal(repeat.summary, undefined);
});

test('code captions never become executable input, even when unsuitable for display', () => {
  const [first, second] = prepareToolBatch([
    call('a', 'code_interpreter', { code: 'print(2)', activitySummary: 'Calculate the mean' }),
    call('b', 'code_interpreter', { code: 'print(3)', activitySummary: 'https://example.org/private' }),
  ], makeContext(), ['code_interpreter']);
  assert.equal(first.summary, 'Calculate the mean');
  assert.deepEqual(first.args, { code: 'print(2)' });
  assert.equal(second.summary, undefined);
  assert.deepEqual(second.args, { code: 'print(3)' });
});

test('unsafe caption text falls back without preventing valid calls', () => {
  const unsuitable = [
    'Read /home/private/notes',
    'Read C:\\Users\\private\\notes',
    'Read notes for learner@example.test',
    'Read www.example.test/notes',
    'Compare \u202evalues',
  ];
  const entries = prepareToolBatch(unsuitable.map((activitySummary, index) =>
    call(String(index), 'web_search', { query: `question ${index}`, activitySummary }),
  ), makeContext(), ['web_search']);
  for (const [index, entry] of entries.entries()) {
    assert.equal(entry.rejection, null);
    assert.equal(entry.summary, undefined);
    assert.deepEqual(JSON.parse(entry.call.function.arguments), { query: `question ${index}` });
  }
});
