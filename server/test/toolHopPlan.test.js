import assert from 'node:assert/strict';
import test from 'node:test';
import { planToolHop } from '../src/routes/chat/pipeline/toolHopPlan.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import { createConnectorActivation } from '../src/services/integrations/connectorCatalog.js';

function context() {
  return {
    toolPolicy: createToolTurnPolicy({
      maxIterations: 2,
      maxTotalCalls: 3,
      maxCallsPerIteration: 2,
    }),
    toolDefs: ['z_search', 'a_read', 'deferred'].map((name) => ({ function: { name } })),
    initialToolNames: ['z_search', 'a_read'],
    connectorActivation: createConnectorActivation(),
  };
}

test('tool plan uses only real enabled schema and the remaining call budget', () => {
  const ctx = context();
  ctx.connectorActivation.activate('deferred');
  ctx.connectorActivation.activate('missing');
  const first = planToolHop(ctx, 0, false);
  assert.deepEqual(first.names, ['a_read', 'deferred', 'z_search']);
  assert.equal(first.roundCallLimit, 2);
  assert.equal(first.limits.iterationsUsed, 1);
  ctx.toolPolicy.registerCall('a_read', 'first');
  ctx.toolPolicy.registerCall('a_read', 'second');
  const second = planToolHop(ctx, 1, false);
  /* The execution cap shrinks as calls are spent; the prompt budget keeps
     the static configured cap so the system-prompt appendix stays
     byte-stable across hops. */
  assert.equal(second.roundCallLimit, 1);
  assert.equal(second.limits.maxCallsPerIteration, 2);
  assert.deepEqual(planToolHop(ctx, 2, false).names, []);
});

test('text continuation and unavailable tools do not consume tool rounds', () => {
  const ctx = context();
  const plan = planToolHop(ctx, 0, true);
  assert.equal(plan.toolsAllowed, false);
  assert.equal(plan.roundCallLimit, 0);
  assert.equal(plan.limits, null);
  assert.equal(ctx.toolPolicy.snapshot().iterationsUsed, 0);
  ctx.toolDefs = [];
  assert.equal(planToolHop(ctx, 0, false).toolsAllowed, false);
  assert.equal(ctx.toolPolicy.snapshot().iterationsUsed, 0);
});

test('only a committed surface in this turn makes a patch callable', () => {
  const patch = 'patch_intelligent_ui';
  const check = (iteration, phase) => {
    const ctx = context();
    ctx.initialToolNames.push(patch);
    ctx.toolDefs.push({ function: { name: patch } });
    const runtime = { uiSurfaces: phase ? [{ phase }] : [] };
    const hop = planToolHop(ctx, iteration, false, runtime);
    return hop.names.includes(patch);
  };
  assert.equal(check(0, 'committed'), false); // earlier turn, not a new render
  assert.equal(check(1), false);
  assert.equal(check(1, 'streaming'), false);
  assert.equal(check(1, 'aborted'), false);
  assert.equal(check(1, 'committed'), true);
});
