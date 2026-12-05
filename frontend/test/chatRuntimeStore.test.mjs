/* test/chatRuntimeStore.test.mjs — the publish → snapshot contract the React
   message list depends on.
   Session messages are immutable domain snapshots; runtime publishes decide
   when React observes the latest store identity and stream lifecycle state. */
import assert from 'node:assert/strict';
import test from 'node:test';

const frames = new Map();
let nextFrameId = 1;
function fakeWindow() {
  return {
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  };
}

globalThis.window = fakeWindow();

const { dispatchPatches, dispatchSession, updateSessionMessage } =
  await import('../src/store/index.ts');
dispatchPatches({ session: { currentSessionId: 's-1', phase: 'chat' } });

const { chatRuntimeStore, getChatRuntimeSnapshot } =
  await import('../src/store/chatRuntimeStore.ts');

function runFrames() {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach((frame) => frame && frame());
}

/** Drain whatever a previous test left scheduled, then hand back the bridge. */
function freshBridge() {
  runFrames();
  chatRuntimeStore.__resetForTests();
  return chatRuntimeStore;
}

function message(clientId, rawText) {
  return { clientId, role: 'assistant', type: 'streaming', rawText, toolCalls: [] };
}

test('a tool-run publish re-reads the immutable message list', () => {
  const bridge = freshBridge();
  const messages = [message('m-1', 'he')];
  dispatchSession({ type: 'session/replace-messages', payload: messages });
  bridge.publish({ type: 'stream-started', messageId: 'm-1' });

  const before = bridge.getSnapshot();
  dispatchSession({
    type: 'session/update-message',
    index: 0,
    clientId: 'm-1',
    patch: { rawText: 'hello', toolCalls: [{ id: 'tc-1', name: 'web_search', phase: 'running' }] },
  });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-1' });
  runFrames();
  const after = bridge.getSnapshot();

  assert.ok(after.revision > before.revision, 'the commit bumps the revision');
  assert.equal(after.messages[0].rawText, 'hello', 'the snapshot re-read legacy state');
  assert.equal(after.lastEvent, 'tool-run-updated');
  /* A tool change is not a text-streaming change: the stream keeps its status. */
  assert.equal(after.stream.status, 'streaming');
  assert.equal(after.stream.messageId, 'm-1');
});

test('stream and tool-run publishes coalesce to one commit per frame', () => {
  const bridge = freshBridge();
  const messages = [message('m-2', '')];
  dispatchSession({ type: 'session/replace-messages', payload: messages });
  const start = bridge.getSnapshot().revision;

  for (let i = 1; i <= 5; i++) {
    updateSessionMessage(0, 'm-2', { rawText: 'x'.repeat(i) }, true);
    bridge.publish({ type: 'stream-delta', messageId: 'm-2', textLength: i });
  }
  dispatchSession({
    type: 'session/update-message',
    index: 0,
    clientId: 'm-2',
    patch: { _toolRunRev: 1 },
  });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-2' });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-2' });

  assert.equal(bridge.getSnapshot().revision, start, 'nothing commits before the frame');
  runFrames();
  /* One for the coalesced delta, one for the coalesced tool-run set. */
  assert.equal(bridge.getSnapshot().revision, start + 2);
  assert.equal(bridge.getSnapshot().stream.textLength, 5, 'the last delta wins');
});

test('a message-added and a stream-started in one frame are both observed', () => {
  const bridge = freshBridge();
  const seen = [];
  const stop = bridge.subscribe(() => {
    seen.push(bridge.getSnapshot().lastEvent);
  });

  dispatchSession({
    type: 'session/replace-messages',
    payload: [{ clientId: 'u-1', role: 'user', type: 'user', rawText: 'hi' }],
  });
  /* The click frame: addMessage() publishes message-added, the turn start
     publishes stream-started. Both can land in the same animation frame. */
  bridge.publish({ type: 'message-added', messageId: 'u-1' });
  bridge.publish({ type: 'stream-started', messageId: 'a-1' });

  assert.deepEqual(seen, [], 'nothing commits before the frame');
  runFrames();
  stop();

  /* The legacy lifecycle contract: a subscriber must observe the message
     being added AND the stream starting. A single coalescing slot let the
     later event overwrite the earlier one, so the pair silently lost one
     notification — and the e2e spec that asserts the contract then failed
     at random, depending on where the frame boundary fell. */
  assert.deepEqual(seen, ['message-added', 'stream-started']);
});

test('a frame that adds many messages still produces one lifecycle commit', () => {
  const bridge = freshBridge();
  const seen = [];
  const stop = bridge.subscribe(() => {
    seen.push(bridge.getSnapshot().lastEvent);
  });
  const start = bridge.getSnapshot().revision;

  const rows = Array.from({ length: 12 }, (_, index) => ({
    clientId: `u-${index}`,
    role: 'user',
    type: 'user',
    rawText: `m${index}`,
  }));
  dispatchSession({ type: 'session/replace-messages', payload: rows });
  for (const row of rows) {
    bridge.publish({ type: 'message-added', messageId: row.clientId });
  }

  runFrames();
  stop();

  /* One commit for the frame, not one per message: the snapshot already
     carries every row, and committing each event would walk the whole
     message list once per event — the cost the single slot was there to
     avoid. The lifecycle slot keeps one entry per event type. */
  assert.deepEqual(seen, ['message-added']);
  assert.equal(bridge.getSnapshot().revision, start + 1);
  assert.equal(bridge.getSnapshot().messages.length, 12);
});

test('tool updates for multiple messages still produce one snapshot commit', () => {
  const bridge = freshBridge();
  dispatchSession({
    type: 'session/replace-messages',
    payload: [message('m-tool-1', ''), message('m-tool-2', '')],
  });
  const start = bridge.getSnapshot().revision;

  dispatchSession({
    type: 'session/update-message',
    index: 0,
    clientId: 'm-tool-1',
    patch: { _toolRunRev: 1 },
  });
  dispatchSession({
    type: 'session/update-message',
    index: 1,
    clientId: 'm-tool-2',
    patch: { _toolRunRev: 1 },
  });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-tool-1' });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-tool-2' });

  runFrames();
  assert.equal(bridge.getSnapshot().revision, start + 1);
  assert.equal(bridge.getSnapshot().messages[0]._toolRunRev, 1);
  assert.equal(bridge.getSnapshot().messages[1]._toolRunRev, 1);
});

test('stream-delta commits are paced by the adaptive render interval', async () => {
  const bridge = freshBridge();
  dispatchSession({ type: 'session/replace-messages', payload: [message('m-pace', '')] });
  bridge.publish({ type: 'stream-started', messageId: 'm-pace' });
  bridge.publish({ type: 'stream-delta', messageId: 'm-pace', textLength: 3 });
  runFrames();
  const first = bridge.getSnapshot().revision;

  /* A delta inside the cadence window stays pending across frames — the
     paint path now honors getStreamRenderInterval, not just the state
     mirror. */
  bridge.publish({ type: 'stream-delta', messageId: 'm-pace', textLength: 6 });
  runFrames();
  assert.equal(bridge.getSnapshot().revision, first, 'a too-early delta does not commit');

  /* Once the 50ms first-screen interval elapses, the pacing timer hands the
     delta to the normal rAF seam and the next frame commits it. */
  await new Promise((resolve) => setTimeout(resolve, 60));
  runFrames();
  assert.equal(
    bridge.getSnapshot().stream.textLength,
    6,
    'the paced delta commits at its deadline',
  );
});

test('a terminal event flushes pending work before it commits', () => {
  const bridge = freshBridge();
  const messages = [message('m-3', 'partial')];
  dispatchSession({ type: 'session/replace-messages', payload: messages });

  bridge.publish({ type: 'stream-delta', messageId: 'm-3', textLength: 7 });
  bridge.publish({ type: 'tool-run-updated', messageId: 'm-3' });
  dispatchSession({
    type: 'session/update-message',
    index: 0,
    clientId: 'm-3',
    patch: { rawText: 'complete answer', type: 'assistant' },
  });
  bridge.publish({ type: 'stream-finished', messageId: 'm-3', textLength: 15 });

  const snap = bridge.getSnapshot();
  assert.equal(snap.stream.status, 'completed');
  assert.equal(snap.stream.textLength, 15);
  assert.equal(snap.messages[0].rawText, 'complete answer');
  runFrames();
  assert.equal(bridge.getSnapshot().stream.status, 'completed', 'the frame commits nothing late');
});

test('a stale terminal event cannot release a newer streaming turn', () => {
  const bridge = freshBridge();
  dispatchSession({
    type: 'session/replace-messages',
    payload: [message('m-new', 'new turn')],
  });

  bridge.publish({ type: 'stream-started', messageId: 'm-new' });
  runFrames();
  assert.equal(bridge.getSnapshot().isStreaming, true);

  bridge.publish({ type: 'stream-finished', messageId: 'm-old', textLength: 12 });
  assert.equal(bridge.getSnapshot().stream.messageId, 'm-new');
  assert.equal(bridge.getSnapshot().stream.status, 'streaming');
  assert.equal(bridge.getSnapshot().isStreaming, true);
});

test('retry replacement removes the failed row and clears its terminal stream state', () => {
  const bridge = freshBridge();
  dispatchSession({
    type: 'session/replace-messages',
    payload: [message('m-retry', 'partial answer')],
  });
  bridge.publish({
    type: 'stream-failed',
    messageId: 'm-retry',
    textLength: 14,
    error: 'upstream reset',
  });
  assert.equal(bridge.getSnapshot().stream.status, 'failed');

  dispatchSession({
    type: 'session/remove-message-at',
    index: 0,
    clientId: 'm-retry',
  });
  bridge.publish({
    type: 'stream-retry-replaced',
    messageId: 'm-retry',
    messageIndex: 0,
  });

  const after = bridge.getSnapshot();
  assert.equal(after.messageCount, 0);
  assert.equal(after.messages.length, 0);
  assert.equal(after.stream.status, 'idle');
  assert.equal(after.stream.messageId, null);
  assert.equal(after.lastEvent, 'stream-retry-replaced');
});

test('the module store is a singleton shared by publishers and React adapters', async () => {
  const again = (await import('../src/store/chatRuntimeStore.ts')).chatRuntimeStore;
  assert.equal(again, chatRuntimeStore);
  assert.equal(getChatRuntimeSnapshot(), again.getSnapshot());
});

test('fast start and first text in a single frame preserve visible length and order', () => {
  const bridge = freshBridge();
  dispatchSession({ type: 'session/replace-messages', payload: [message('fast', 'first')] });
  const seen = [];
  const stop = bridge.subscribe(() => seen.push(bridge.getSnapshot().lastEvent));
  bridge.publish({ type: 'stream-started', messageId: 'fast' });
  bridge.publish({ type: 'stream-delta', messageId: 'fast', textLength: 5 });
  runFrames();
  stop();
  assert.deepEqual(seen, ['stream-started', 'stream-delta']);
  assert.equal(bridge.getSnapshot().stream.textLength, 5);
});

test('an older queued or late delta cannot replace the new stream or revive a completed turn', () => {
  const bridge = freshBridge();
  dispatchSession({
    type: 'session/replace-messages',
    payload: [message('old', 'old'), message('new', 'new')],
  });
  bridge.publish({ type: 'stream-started', messageId: 'old' });
  runFrames();
  bridge.publish({ type: 'stream-delta', messageId: 'old', textLength: 3 });
  bridge.publish({ type: 'stream-started', messageId: 'new' });
  bridge.publish({ type: 'stream-delta', messageId: 'new', textLength: 3 });
  bridge.publish({ type: 'stream-delta', messageId: 'old', textLength: 99 });
  runFrames();
  assert.equal(bridge.getSnapshot().stream.messageId, 'new');
  assert.equal(bridge.getSnapshot().stream.textLength, 3);
  bridge.publish({ type: 'stream-finished', messageId: 'new', textLength: 3 });
  bridge.publish({ type: 'stream-delta', messageId: 'new', textLength: 99 });
  runFrames();
  assert.equal(bridge.getSnapshot().stream.status, 'completed');
  assert.equal(bridge.getSnapshot().stream.textLength, 3);
});
