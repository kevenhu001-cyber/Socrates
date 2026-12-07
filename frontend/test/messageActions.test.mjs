import test from 'node:test';
import assert from 'node:assert/strict';

import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;

const { messageApiPath, sendFeedback } =
  await import('../src/chat/turn/messageActions.ts');
const { dispatchSession, sessionStore } = await import('../src/store/index.ts');

test('messageApiPath leaves client ids unscoped without a uuid session', () => {
  const previousSession = sessionStore.getState().currentSessionId;
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: 'local-1' });
  try {
    assert.equal(messageApiPath('msg-1', '/feedback'), '/api/messages/msg-1/feedback');
  } finally {
    dispatchSession({
      type: 'session/set',
      key: 'currentSessionId',
      value: previousSession ?? null,
    });
  }
});

test('messageApiPath scopes client ids to a uuid session', () => {
  const previousSession = sessionStore.getState().currentSessionId;
  const uuid = '12345678-1234-1234-1234-1234567890ab';
  dispatchSession({ type: 'session/set', key: 'currentSessionId', value: uuid });
  try {
    assert.equal(
      messageApiPath('msg-1'),
      '/api/messages/msg-1?sessionId=' + encodeURIComponent(uuid),
    );
  } finally {
    dispatchSession({
      type: 'session/set',
      key: 'currentSessionId',
      value: previousSession ?? null,
    });
  }
});

test('feedback reports an unsuccessful save when the backend is unavailable', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Network unavailable');
  });
  assert.equal(await sendFeedback('', 'up'), false);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await sendFeedback('msg-1', 'up'), false);
});
