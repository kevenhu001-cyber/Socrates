import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchUi, uiStore } from '../src/store/index.ts';

function makeHarness({
  away = false,
  turnHold = false,
  turnSettling = false,
  retry = false,
  resizeAvailable = true,
} = {}) {
  const previousAway = uiStore.getState()._userScrolledAway;
  dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: away });
  const frames = [];
  let frameClock = 0;
  const previousNow = Date.now;
  const epoch = previousNow();
  Date.now = () => epoch + frameClock;
  const observers = [];
  const mutations = [];
  const scrollListeners = new Set();
  const previous = {
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    window: globalThis.window,
    document: globalThis.document,
  };
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      observers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {}
    deliver(entries = []) {
      this.callback(entries, this);
    }
  }
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      mutations.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {}
  }
  globalThis.ResizeObserver = resizeAvailable ? FakeResizeObserver : undefined;
  globalThis.MutationObserver = FakeMutationObserver;
  globalThis.requestAnimationFrame = (callback) => {
    frames.push(callback);
    return frames.length;
  };
  globalThis.cancelAnimationFrame = () => {};

  const message = {
    offsetHeight: 100,
    getAttribute(name) {
      return name === 'data-viewport-anchor' && retry ? 'retry' : null;
    },
  };
  const list = {
    scrollHeight: 1000,
    scrollTop: 400,
    clientHeight: 600,
    dataset: {},
    addEventListener(type, listener) {
      if (type === 'scroll') scrollListeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'scroll') scrollListeners.delete(listener);
    },
    querySelectorAll(selector) {
      return selector === ':scope > .msg' ? [message] : [];
    },
    querySelector(selector) {
      return selector === '.turn-viewport-anchor' && (turnHold || turnSettling) ? {} : null;
    },
  };
  if (turnHold) list.dataset.turnAnchorHold = 'true';
  if (turnSettling) list.dataset.turnAnchorSettling = 'true';
  const chatView = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        getPropertyValue() {
          return '';
        },
      },
    },
    querySelector(selector) {
      return selector === '#chatView, .chat-view' ? chatView : null;
    },
    getElementById() {
      return list;
    },
  };
  globalThis.window = {};

  function restore() {
    Date.now = previousNow;
    dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: previousAway });
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  }
  /* Frame timestamps must advance: the content-follow animation keeps a
     ~300 ms idle window after reaching the bottom before it settles, so a
     constant timestamp would keep scheduling frames forever. */
  function flushFrames() {
    let count = 0;
    while (frames.length) {
      assert.ok(++count < 250, 'content follow settles within four simulated seconds');
      frames.shift()((frameClock += 16));
    }
  }
  function fireGrowth({ grow = true, scrollBeforeResize = false, amount = 20, flush = true } = {}) {
    const messageObserver = observers.find((observer) => observer.targets.includes(message));
    assert.ok(messageObserver, 'the newest message is observed');
    if (grow) {
      message.offsetHeight += amount;
      list.scrollHeight += amount;
    }
    if (scrollBeforeResize) for (const listener of scrollListeners) listener();
    /* Use the platform ResizeObserver callback contract: entries array, then observer. */
    messageObserver.deliver([{ target: message, contentRect: { height: message.offsetHeight } }]);
    assert.ok(frames.length, 'observer delivery schedules content-follow evaluation');
    if (flush) flushFrames();
  }
  function fireScroll() {
    for (const listener of scrollListeners) listener();
  }
  function fireComposerResize() {
    observers.find((observer) => observer.targets.includes(list)).deliver([{ target: list }]);
  }
  function fireMutation({ amount = 20, flush = true } = {}) {
    const observer = mutations.find((candidate) => candidate.targets.includes(message));
    assert.ok(observer, 'mutation fallback watches the newest message');
    message.offsetHeight += amount;
    list.scrollHeight += amount;
    observer.callback();
    if (flush) flushFrames();
  }
  return {
    list,
    restore,
    fireGrowth,
    flushFrames,
    frames,
    fireScroll,
    fireComposerResize,
    fireMutation,
  };
}

test('ResizeObserver follows a pinned reader when the newest message grows without a mutation', async () => {
  const h = makeHarness();
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.fireGrowth({ flush: false });
      assert.equal(h.list.scrollTop, 400, 'growth does not immediately jump the viewport');
      h.flushFrames();
      assert.equal(h.list.scrollTop, 420, 'the damped follow reaches the true bottom');
      assert.equal(h.frames.length, 0, 'the follow settles without a polling loop');
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('a queued scroll event cannot consume growth before ResizeObserver sees it', async () => {
  const h = makeHarness();
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.fireGrowth({ grow: false });
      h.fireGrowth({ scrollBeforeResize: true });
      assert.equal(h.list.scrollTop, 420, 'the new height must still trigger content-follow');
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('coalesced resize notifications follow the final height using one content frame', async () => {
  const h = makeHarness();
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.fireGrowth({ grow: false });
      h.fireGrowth({ grow: false, flush: false });
      h.fireGrowth({ amount: 20, flush: false });
      assert.equal(h.frames.length, 1, 'notifications coalesce without a polling loop');
      h.flushFrames();
      assert.equal(h.list.scrollTop, 420, 'the frame sees growth after the first notification');
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('ResizeObserver content growth does not follow when user intent or an anchor owns the viewport', async (t) => {
  for (const [name, options] of [
    ['reader scrolled away', { away: true }],
    ['turn anchor hold', { turnHold: true }],
    ['turn anchor settling', { turnSettling: true }],
    ['retry viewport anchor', { retry: true }],
  ]) {
    await t.test(name, async () => {
      const h = makeHarness(options);
      try {
        const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
        const dispose = initChatComposerReserve({ list: h.list });
        try {
          h.fireGrowth();
          assert.equal(h.list.scrollTop, 400, 'the existing viewport position is preserved');
          assert.notEqual(h.list.dataset.autoScrolling, 'true');
        } finally {
          dispose();
        }
      } finally {
        h.restore();
      }
    });
  }
});

test('ResizeObserver does not follow when the newest message did not grow', async () => {
  const h = makeHarness();
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.fireGrowth({ grow: false });
      assert.equal(h.list.scrollTop, 400);
      assert.notEqual(h.list.dataset.autoScrolling, 'true');
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('a first bottom scroll delivered after viewport shrink retains the pre-resize geometry', async () => {
  const h = makeHarness();
  try {
    let top = 0;
    Object.defineProperty(h.list, 'scrollTop', {
      get: () => top,
      set: (value) => {
        top = Math.max(0, Math.min(value, h.list.scrollHeight - h.list.clientHeight));
      },
    });
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.list.scrollTop = h.list.scrollHeight;
      h.list.clientHeight -= 188;
      // The queued scroll event runs before ResizeObserver. The reader was
      // pinned in the old 600px viewport, not in the new 412px viewport yet.
      h.fireScroll();
      h.fireComposerResize();
      h.flushFrames();
      assert.equal(h.list.scrollHeight - h.list.scrollTop - h.list.clientHeight, 0);
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('a viewport shrink overlapping a genuine upward scroll never restores the bottom', async (t) => {
  for (const away of [false, true]) {
    await t.test(`user intent flag: ${away}`, async () => {
      const h = makeHarness({ away });
      try {
        const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
        const dispose = initChatComposerReserve({ list: h.list });
        try {
          h.list.scrollTop -= 240;
          h.list.clientHeight -= 188;
          const readingTop = h.list.scrollTop;
          h.fireScroll();
          h.fireComposerResize();
          h.flushFrames();
          assert.equal(h.list.scrollTop, readingTop);
        } finally {
          dispose();
        }
      } finally {
        h.restore();
      }
    });
  }
});

test('a composer shrink re-pins a reader whose transcript height settled after the last sample', async () => {
  const h = makeHarness();
  try {
    let top = 0;
    Object.defineProperty(h.list, 'scrollTop', {
      get: () => top,
      set: (value) => {
        top = Math.max(0, Math.min(value, h.list.scrollHeight - h.list.clientHeight));
      },
    });
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      /* The transcript is sampled while the reader still sits at the top. */
      h.fireScroll();
      /* content-visibility reveals the real row heights afterwards: the
         transcript ends up shorter than the sample, and no observer fires to
         refresh it. */
      h.list.scrollHeight = 846;
      /* The reader jumps to the bottom; that scroll event is still queued. */
      top = 846 - 600;
      /* The composer grows before the queued scroll event is delivered. */
      h.list.clientHeight -= 188;
      h.fireScroll();
      h.fireComposerResize();
      h.flushFrames();
      assert.equal(
        h.list.scrollHeight - h.list.scrollTop - h.list.clientHeight,
        0,
        'a reader who was at the bottom stays at the bottom',
      );
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('a composer shrink re-pins a reader even when a later sample replaced the pre-shrink viewport height', async () => {
  const h = makeHarness();
  try {
    let top = 0;
    Object.defineProperty(h.list, 'scrollTop', {
      get: () => top,
      set: (value) => {
        top = Math.max(0, Math.min(value, h.list.scrollHeight - h.list.clientHeight));
      },
    });
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      /* The observer's first delivery records the viewport height it saw
         while the transcript was laid out. */
      h.fireComposerResize();
      h.fireScroll();
      top = h.list.scrollHeight - h.list.clientHeight;
      h.list.clientHeight -= 188;
      /* A content follow samples the transcript AFTER the shrink, so the
         shared metrics no longer carry the pre-shrink viewport height. */
      h.fireGrowth({ grow: false });
      h.fireComposerResize();
      h.flushFrames();
      assert.equal(
        h.list.scrollHeight - h.list.scrollTop - h.list.clientHeight,
        0,
        'the pre-shrink viewport height survives the later sample',
      );
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('a downward scroll that was not pinned before viewport shrink keeps its reading position', async () => {
  const h = makeHarness();
  try {
    h.list.scrollTop = 0;
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.list.scrollTop = 200;
      h.list.clientHeight -= 188;
      h.fireScroll();
      h.fireComposerResize();
      h.flushFrames();
      assert.equal(h.list.scrollTop, 200);
      // The old geometry is only for this observer delivery. It must not
      // survive and make a later history position look like the old bottom.
      h.list.scrollTop = 400;
      h.list.clientHeight -= 20;
      h.fireScroll();
      h.fireComposerResize();
      h.flushFrames();
      assert.equal(h.list.scrollTop, 400);
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('mutation fallback follows content without ResizeObserver and uses one pending frame', async () => {
  const h = makeHarness({ resizeAvailable: false });
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    try {
      h.fireMutation({ flush: false });
      h.fireMutation({ flush: false });
      assert.equal(h.frames.length, 1);
      h.flushFrames();
      assert.equal(h.list.scrollTop, 440);
    } finally {
      dispose();
    }
  } finally {
    h.restore();
  }
});

test('resize and mutation notifications coalesce and cannot move a disposed transcript', async () => {
  const h = makeHarness();
  try {
    const { initChatComposerReserve } = await import('../src/chat/turn/scroll.ts');
    const dispose = initChatComposerReserve({ list: h.list });
    h.fireMutation({ flush: false });
    h.fireGrowth({ flush: false });
    assert.equal(h.frames.length, 1);
    dispose();
    h.flushFrames();
    h.fireMutation();
    h.fireComposerResize();
    h.flushFrames();
    assert.equal(h.list.scrollTop, 400);
  } finally {
    h.restore();
  }
});
