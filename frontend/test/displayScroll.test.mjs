import test from 'node:test';
import assert from 'node:assert/strict';
import { scrollToBottomIfPinned } from '../src/chat/turn/scroll.ts';
import { recordScrollIntent } from '../src/chat/turn/scrollCoordinator.ts';
import { dispatchSession } from '../src/store/index.ts';

function withLayout(run) {
  const list = {
    scrollHeight: 2000,
    scrollTop: 700,
    clientHeight: 600,
    dataset: {},
    offsetParent: {},
  };
  let host = list;
  const frames = [];
  const previousDocument = globalThis.document;
  const previousRAF = globalThis.requestAnimationFrame;
  globalThis.document = { getElementById: (id) => (id === 'msgList' ? host : null) };
  globalThis.requestAnimationFrame = (cb) => frames.push(cb);
  try {
    run(list, frames, (replacement) => {
      host = replacement;
    });
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousRAF === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRAF;
  }
}

test('display layout restores the pre-change ratio and coalesces repeated preference changes', () => {
  withLayout((list, frames) => {
    scrollToBottomIfPinned();
    list.scrollHeight = 3400;
    scrollToBottomIfPinned();
    assert.equal(frames.length, 1);
    frames.shift()();
    assert.equal(list.scrollTop, 1400);
  });
});

test('display layout keeps a pinned reader at the new reachable bottom', () => {
  withLayout((list, frames) => {
    list.scrollTop = 1400;
    scrollToBottomIfPinned();
    list.scrollHeight = 3000;
    frames.shift()();
    assert.equal(list.scrollTop, 2400);
  });
});

test('display layout never overrides a newer reader gesture', () => {
  withLayout((list, frames) => {
    scrollToBottomIfPinned();
    recordScrollIntent();
    list.scrollHeight = 3400;
    list.scrollTop = 100;
    frames.shift()();
    assert.equal(list.scrollTop, 100);
  });
});

test('display layout never writes into a replacement transcript', () => {
  withLayout((list, frames, replace) => {
    scrollToBottomIfPinned();
    const replacement = { ...list, scrollTop: 0 };
    replace(replacement);
    frames.shift()();
    assert.equal(replacement.scrollTop, 0);
  });
});

test('display layout never restores a previous session position', () => {
  withLayout((list, frames) => {
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: 'first' });
    scrollToBottomIfPinned();
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: 'second' });
    list.scrollTop = 0;
    frames.shift()();
    assert.equal(list.scrollTop, 0);
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: null });
  });
});
