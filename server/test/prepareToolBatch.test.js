import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareToolBatch } from '../src/routes/chat/pipeline/prepareToolBatch.js';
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
    toolPolicy: createToolTurnPolicy({ maxTotalCalls: 4 }),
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
