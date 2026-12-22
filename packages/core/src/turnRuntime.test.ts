import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceTurnEvent } from './turnRuntime.js';

const event = (seq: number, payload: Record<string, unknown>) => ({
  version: 1,
  turnId: 'turn-test',
  seq,
  at: seq,
  ...payload,
});

const panel = (id: string, text: string) => ({ id, type: 'panel', title: text });

describe('turn runtime UI surfaces', () => {
  it('accepts the final validated commit after a provisional preview abort', () => {
    const events = [
      event(1, { type: 'ui.begin', surfaceId: 'ui', toolCallId: 'ui', textOffset: 0 }),
      event(2, { type: 'ui.abort', surfaceId: 'ui' }),
      event(3, { type: 'ui.commit', surfaceId: 'ui', nodes: [panel('root', 'Recovered')] }),
    ];
    const runtime = events.reduce(reduceTurnEvent, null);
    assert.equal(runtime?.uiSurfaces[0].phase, 'committed');
    assert.deepEqual(runtime?.uiSurfaces[0].nodes, [panel('root', 'Recovered')]);
  });

  it('keeps a valid large commit instead of dropping it at the old snapshot cap', () => {
    const node = panel('big', 'x'.repeat(45_000));
    let runtime = reduceTurnEvent(
      null,
      event(1, { type: 'ui.begin', surfaceId: 'ui', toolCallId: 'ui', textOffset: 0 }),
    );
    runtime = reduceTurnEvent(
      runtime,
      event(2, { type: 'ui.commit', surfaceId: 'ui', nodes: [node] }),
    );
    /* Two commits plus surrounding evidence can exceed the old 150 KB cap. */
    runtime = reduceTurnEvent(
      runtime,
      event(3, { type: 'ui.begin', surfaceId: 'ui-2', toolCallId: 'ui-2', textOffset: 0 }),
    );
    runtime = reduceTurnEvent(
      runtime,
      event(4, { type: 'ui.commit', surfaceId: 'ui-2', nodes: [panel('two', 'y'.repeat(45_000))] }),
    );
    assert.equal(runtime?.uiSurfaces.length, 2);
    assert.equal(runtime?.uiSurfaces[1].phase, 'committed');
  });

  it('retires an older committed surface before dropping a new commit at the cap', () => {
    let runtime = null;
    let seq = 0;
    for (let index = 0; index < 12; index += 1) {
      seq += 1;
      runtime = reduceTurnEvent(
        runtime,
        event(seq, {
          type: 'ui.begin',
          surfaceId: `surface-${index}`,
          toolCallId: `surface-${index}`,
          textOffset: 0,
        }),
      );
      seq += 1;
      runtime = reduceTurnEvent(
        runtime,
        event(seq, {
          type: 'ui.commit',
          surfaceId: `surface-${index}`,
          nodes: [panel(`node-${index}`, 'z'.repeat(45_000))],
        }),
      );
    }
    assert.ok(runtime);
    const latest = runtime.uiSurfaces.find((surface) => surface.id === 'surface-11');
    assert.equal(latest?.phase, 'committed');
    assert.ok(runtime.uiSurfaces.length < 12);
  });
});
