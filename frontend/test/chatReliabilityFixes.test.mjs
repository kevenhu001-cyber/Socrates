import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://app.example.test/',
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.sessionStorage = dom.window.sessionStorage;

const { dispatchSession } = await import('../src/store/index.ts');
const { saveState } = await import('../src/session/saveState.ts');
const { ensureSessionSavedBeforeStream, saveCurrentSession } =
  await import('../src/session/persistence.ts');
const { runStreamAttempt } = await import('../src/chat/streamAttempt.ts');

test('ensureSessionSavedBeforeStream resets failed post signature and recovers on retry', async () => {
  globalThis.window.CURRENT_USER = {
    id: 'user-1',
    email: 'u@example.test',
    name: 'User',
  };
  saveState.saveInFlight = null;
  saveState.pendingSnapshots.clear();
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: 'sess-retry-1' });
  dispatchSession({ type: 'session/set', key: 'topic', value: 'Quantum tunneling' });

  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    const method = String(init?.method || 'GET').toUpperCase();
    if (target.includes('/api/v2/sessions') && method === 'POST') {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ message: 'db temporarily busy' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: 'sess-retry-1', updatedAt: Date.now() }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const result = await ensureSessionSavedBeforeStream();
    assert.equal(result.ok, true);
    assert.equal(
      calls,
      2,
      'must retry POST /api/sessions instead of skipping via stale _lastPosted',
    );
  } finally {
    globalThis.fetch = origFetch;
    delete globalThis.window.CURRENT_USER;
  }
});

test('a new turn waits for its own save while the previous conversation is saving', async () => {
  globalThis.window.CURRENT_USER = { id: 'user-1' };
  const setSession = (id) => {
    dispatchSession({ type: 'session/set', key: 'currentSessionId', value: id });
    dispatchSession({ type: 'session/set', key: 'topic', value: id });
  };
  const saves = [];
  let releasePrevious;
  const previous = new Promise((resolve) => {
    releasePrevious = resolve;
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/v2/sessions') && init?.method === 'POST') {
      const id = JSON.parse(init.body).id;
      saves.push(id);
      if (id === 'previous-session') await previous;
      return Response.json({ id });
    }
    return Response.json({});
  };

  try {
    setSession('previous-session');
    const previousSave = saveCurrentSession();
    setSession('current-session');
    const confirmation = ensureSessionSavedBeforeStream('current-session');
    releasePrevious();
    await previousSave;
    assert.deepEqual(await confirmation, { ok: true });
    assert.deepEqual(saves, ['previous-session', 'current-session']);
  } finally {
    releasePrevious();
    globalThis.fetch = originalFetch;
    delete globalThis.window.CURRENT_USER;
  }
});

test('runStreamAttempt forwards sessionId to createChatTurn when recovering before turn_bound', async () => {
  const createdPayloads = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.includes('/api/v2/chat/stream')) {
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(': open\n\n'));
          controller.error(new TypeError('network drop mid-stream'));
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    if (target.includes('/api/v2/chat-turns') && init?.method === 'POST') {
      createdPayloads.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({
          turn: {
            id: 'turn-srv-1',
            sessionId: 'sess-bound-1',
            clientTurnId: 'ct-1',
            status: 'completed',
            fullText: 'Recovered text',
          },
          created: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (target.includes('/api/v2/chat-turns/turn-srv-1')) {
      return new Response(
        JSON.stringify({
          turn: {
            id: 'turn-srv-1',
            sessionId: 'sess-bound-1',
            clientTurnId: 'ct-1',
            status: 'completed',
            fullText: 'Recovered text',
          },
          events: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 200 });
  };

  const turnController = new AbortController();
  try {
    const outcome = await runStreamAttempt({
      messages: [{ role: 'user', content: 'hi' }],
      onDelta: null,
      onThinking: null,
      opts: {
        sessionId: 'sess-bound-1',
        clientTurn: { id: 'ct-1' },
      },
      attempt: 1,
      lastError: null,
      turnController,
      turnSignal: turnController.signal,
      activeTurn: { current: null },
      bindAttemptSignal: () => null,
      onAbortHandle: () => {},
      waitForRetry: async () => false,
      retryWasCancelled: () => false,
      setLastCallError: () => {},
    });
    assert.equal(createdPayloads.length, 1);
    assert.equal(createdPayloads[0].sessionId, 'sess-bound-1');
    assert.equal(outcome.kind, 'success');
    assert.equal(outcome.result.text, 'Recovered text');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('save queue keeps every conversation and coalesces only the same conversation', async () => {
  const { drainSessionSaves, saveSessionBeforeReset } =
    await import('../src/session/persistence.ts');
  globalThis.window.CURRENT_USER = { id: 'user-1' };
  const select = (id, text) => {
    dispatchSession({
      type: 'session/patch',
      patch: {
        currentSessionId: id,
        topic: id,
        sessionTitle: id,
        messages: [{ clientId: id + '-message', role: 'user', rawText: text }],
      },
    });
  };
  const posted = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/v2/sessions') && init?.method === 'POST') {
      const payload = JSON.parse(init.body);
      posted.push(payload);
      if (payload.id === 'queue-a') await gate;
      return Response.json({ id: payload.id });
    }
    return Response.json({});
  };
  try {
    select('queue-a', 'first');
    saveCurrentSession();
    select('queue-b', 'older B');
    saveSessionBeforeReset();
    select('queue-c', 'only C');
    saveCurrentSession();
    select('queue-b', 'latest B');
    saveCurrentSession();
    assert.equal(saveState.pendingSnapshots.size, 2);
    release();
    await drainSessionSaves();
    assert.deepEqual(
      posted.map((p) => [p.id, p.messages[0].rawText]),
      [
        ['queue-a', 'first'],
        ['queue-b', 'latest B'],
        ['queue-c', 'only C'],
      ],
    );
    assert.equal(saveState.pendingSnapshots.size, 0);
    assert.equal(saveState.saveInFlight, null);
  } finally {
    release();
    globalThis.fetch = originalFetch;
    delete globalThis.window.CURRENT_USER;
  }
});

test('metadata-only save and new-chat deferred capture are not lost by equal row counts', async () => {
  const { drainSessionSaves, saveSessionBeforeReset } =
    await import('../src/session/persistence.ts');
  globalThis.window.CURRENT_USER = { id: 'user-1' };
  dispatchSession({
    type: 'session/patch',
    patch: {
      currentSessionId: 'metadata-session',
      topic: 'Tutor',
      sessionTitle: 'Tutor',
      practiceAttempts: 0,
      messages: [{ clientId: 'metadata-msg', role: 'user', rawText: 'hi' }],
    },
  });
  const posted = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/v2/sessions') && init?.method === 'POST') {
      const payload = JSON.parse(init.body);
      posted.push(payload);
      return Response.json({ id: payload.id });
    }
    return Response.json({});
  };
  try {
    await saveCurrentSession();
    dispatchSession({ type: 'session/set', key: 'practiceAttempts', value: 1 });
    const pending = saveSessionBeforeReset();
    dispatchSession({ type: 'session/reset' });
    await pending;
    await drainSessionSaves();
    assert.deepEqual(
      posted.map((p) => [p.id, p.practiceAttempts]),
      [
        ['metadata-session', 0],
        ['metadata-session', 1],
      ],
    );
    assert.equal(posted[1].messages.length, 0, 'metadata update only, no redundant row rewrite');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.CURRENT_USER;
  }
});

test('account reset discards old queued snapshots and ignores late save acknowledgement', async () => {
  const { clearSessionSaveQueue } = await import('../src/session/saveState.ts');
  const { drainSessionSaves } = await import('../src/session/persistence.ts');
  const { sessionStore } = await import('../src/store/index.ts');
  globalThis.window.CURRENT_USER = { id: 'old-user' };
  const posted = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/v2/sessions') && init?.method === 'POST') {
      const payload = JSON.parse(init.body);
      posted.push(payload.id);
      if (payload.id === 'old-inflight') {
        await gate;
        return Response.json({ id: 'old-canonical' });
      }
      return Response.json({ id: payload.id });
    }
    return Response.json({});
  };
  const select = (id) =>
    dispatchSession({
      type: 'session/patch',
      patch: {
        currentSessionId: id,
        topic: id,
        sessionTitle: id,
        messages: [],
      },
    });
  try {
    select('old-inflight');
    const old = saveCurrentSession();
    select('old-queued');
    saveCurrentSession();
    clearSessionSaveQueue();
    globalThis.window.CURRENT_USER = { id: 'new-user' };
    select('new-owned');
    saveCurrentSession();
    release();
    await old;
    await drainSessionSaves();
    assert.deepEqual(posted, ['old-inflight', 'new-owned']);
    assert.equal(sessionStore.getState().currentSessionId, 'new-owned');
  } finally {
    release();
    globalThis.fetch = originalFetch;
    delete globalThis.window.CURRENT_USER;
  }
});
