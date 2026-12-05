import assert from 'node:assert/strict';
import test from 'node:test';
import { createStreamingRenderController } from '../src/chat/turn/streamRender.ts';

function harness() {
  const old = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  const frames = new Map();
  let nextId = 0;
  globalThis.requestAnimationFrame = (cb) => {
    frames.set(++nextId, cb);
    return nextId;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  const patches = [];
  const state = { fullReasoning: '', reasoningDurationSec: undefined };
  let owns = true;
  const renderer = createStreamingRenderController(
    {
      state,
      clientId: 'live',
      stillOwnsSlot: () => owns,
      patchOwnedMessage(patch, deferred) {
        assert.equal(deferred, true);
        patches.push(patch);
        return patch;
      },
    },
    false,
  );
  return {
    state,
    patches,
    frames,
    renderer,
    frame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback();
    },
    loseOwnership() {
      owns = false;
    },
    restore() {
      state.cancelScheduledRender();
      globalThis.requestAnimationFrame = old.raf;
      globalThis.cancelAnimationFrame = old.caf;
    },
  };
}

test('one frame carries text, reasoning and playback without a duplicate state write', () => {
  const h = harness();
  try {
    h.state.fullReasoning = 'first';
    h.state.reasoningDurationSec = 1;
    h.renderer.scheduleThinking(false);
    h.renderer.push('visible');
    assert.equal(h.frames.size, 1);
    h.frame();
    assert.deepEqual(h.patches, [
      {
        rawText: 'visible',
        _playbackState: 'playing',
        reasoningContent: 'first',
        reasoningDurationSec: 1,
      },
    ]);
    h.state.fullReasoning += ' + second';
    h.renderer.scheduleThinking(false);
    h.renderer.scheduleThinking(false);
    assert.equal(h.frames.size, 1);
    h.frame();
    assert.deepEqual(h.patches[1], { reasoningContent: 'first + second', reasoningDurationSec: 1 });
  } finally {
    h.restore();
  }
});

test('a disposed or replaced render controller cannot publish queued content', () => {
  const h = harness();
  try {
    h.renderer.push('late');
    h.loseOwnership();
    h.frame();
    assert.equal(h.patches.length, 0);
    h.state.cancelScheduledRender();
    h.renderer.push('also late');
    h.renderer.scheduleThinking(true);
    h.frame();
    assert.equal(h.patches.length, 0);
  } finally {
    h.restore();
  }
});

test('the error terminal snapshot keeps the arrived suffix beyond the playback cursor', async () => {
  const { dispatchSession, sessionBridge, updateSessionMessage } =
    await import('../src/store/index.ts');
  const { createErrorPath } = await import('../src/chat/turn/errorPath.ts');
  dispatchSession({
    type: 'session/replace-messages',
    payload: [{ clientId: 'failure', role: 'assistant', type: 'streaming', rawText: 'prefix' }],
  });
  let cancelled = 0;
  const state = {
    clientId: 'failure',
    msgIdx: 0,
    list: null,
    ret: {},
    full: 'prefix and buffered suffix',
    fullReasoning: '',
    _elapsedTick: null,
    finished: false,
    _disposed: false,
    ownsMessageSlot: () => true,
    cancelScheduledRender() {
      cancelled++;
    },
    toolRuntime: { cancel() {} },
    patchOwnedMessage: (patch) => updateSessionMessage(0, 'failure', patch),
  };
  createErrorPath(state).replaceWithError('network interrupted');
  const row = sessionBridge.getSnapshot().messages[0];
  assert.equal(row.rawText, state.full);
  assert.equal(row.type, 'assistant');
  assert.equal(row._liveStatus.phase, 'error');
  assert.equal(row._playbackState, 'done');
  assert.equal(cancelled, 1);
});

test('completion replaces rather than mutates a recursively frozen active branch variant', async () => {
  const { dispatchSession, sessionBridge, updateSessionMessage } =
    await import('../src/store/index.ts');
  const { createFinishLifecycle } = await import('../src/chat/turn/finishLifecycle.ts');
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: 'branch-session' });
  dispatchSession({ type: 'session/set', key: 'phase', value: 'topic' });
  dispatchSession({
    type: 'session/replace-messages',
    payload: [
      {
        clientId: 'branch',
        role: 'assistant',
        type: 'streaming',
        rawText: '',
        branchInfo: { currentIndex: 1, variants: [{ rawText: 'original' }, { rawText: '' }] },
      },
    ],
  });
  const before = sessionBridge.getSnapshot().messages[0].branchInfo;
  assert.ok(Object.isFrozen(before.variants[1]));
  let settled = 0;
  const state = {
    clientId: 'branch',
    msgIdx: 0,
    ret: {},
    full: 'complete branch',
    fullReasoning: '',
    finished: false,
    _disposed: false,
    _elapsedTick: null,
    ownsMessageSlot: () => true,
    cancelScheduledRender() {},
    toolRuntime: { dispose() {} },
    patchOwnedMessage: (patch) => updateSessionMessage(0, 'branch', patch),
  };
  const lifecycle = createFinishLifecycle(
    state,
    'branch-session',
    {
      run() {
        state.patchOwnedMessage({ rawText: state.full, type: 'assistant' });
        return { visibleFinal: state.full };
      },
    },
    {
      capture() {},
      settle() {
        settled++;
      },
    },
  );
  lifecycle.finish();
  const after = sessionBridge.getSnapshot().messages[0].branchInfo;
  assert.equal(before.variants[1].rawText, '');
  assert.equal(after.variants[0].rawText, 'original');
  assert.equal(after.variants[1].rawText, 'complete branch');
  assert.equal(settled, 1);
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: null });
});
