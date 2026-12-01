import test from 'node:test';
import assert from 'node:assert/strict';

import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;

const { deleteUserMessage, findMessageIndex, reseatSavedArtifact, rollbackMessagesAfter } =
  await import('../src/chat/turn/messageActions.ts');
const { dispatchSession, sessionStore } = await import('../src/store/index.ts');

function appendMessage(clientId, role, rawText) {
  dispatchSession({
    type: 'session/append-message',
    payload: { clientId, role, rawText },
  });
}

function mountRow(clientId, reactOwned) {
  const row = dom.window.document.createElement('div');
  row.setAttribute('data-client-id', clientId);
  if (reactOwned) row.setAttribute('data-react-owned', 'true');
  dom.window.document.body.appendChild(row);
  return row;
}

test('findMessageIndex resolves client ids and misses unknown ones', () => {
  appendMessage('find-u1', 'user', 'hello');
  assert.ok(findMessageIndex('find-u1') >= 0);
  assert.equal(findMessageIndex('find-missing'), -1);
});

test('rollbackMessagesAfter drops later turns from state without detaching React rows', () => {
  appendMessage('rb-u1', 'user', 'q');
  appendMessage('rb-a1', 'assistant', 'a');
  appendMessage('rb-u2', 'user', 'q2');
  const legacyRow = mountRow('rb-a1', false);
  const reactRow = mountRow('rb-u2', true);
  try {
    /* Returns the dropped entries, not a count: the edit path feeds each
       dropped clientId to the mutation outbox so a failed server-side
       prune can be replayed on reconnect. */
    const dropped = rollbackMessagesAfter('rb-u1');
    assert.equal(dropped.length, 2);
    assert.deepEqual(
      dropped.map((m) => m.clientId),
      ['rb-a1', 'rb-u2'],
    );
    /* Rows are React-owned: the state truncation is the contract and the
       renderer removes them on its next commit. Detaching here would crash it. */
    assert.equal(legacyRow.parentNode, dom.window.document.body);
    assert.equal(reactRow.parentNode, dom.window.document.body);
    const ids = sessionStore.getState().messages.map((m) => m && m.clientId);
    assert.ok(!ids.includes('rb-a1'));
    assert.ok(!ids.includes('rb-u2'));
  } finally {
    legacyRow.remove();
    reactRow.remove();
  }
});

test('deleteUserMessage removes the entry from state and leaves the row to React', () => {
  appendMessage('del-u1', 'user', 'bye');
  const row = mountRow('del-u1', false);
  deleteUserMessage('del-u1');
  assert.equal(row.parentNode, dom.window.document.body);
  const ids = sessionStore.getState().messages.map((m) => m && m.clientId);
  assert.ok(!ids.includes('del-u1'));
});

test('reseatSavedArtifact anchors nodes after their inline row', () => {
  const container = dom.window.document.createElement('div');
  const row = dom.window.document.createElement('div');
  row.setAttribute('data-tcid', 't1');
  container.appendChild(row);
  const tail = dom.window.document.createElement('div');
  tail.textContent = 'tail';
  container.appendChild(tail);

  const node = dom.window.document.createElement('div');
  node.setAttribute('data-tool-anchor', 't1');
  reseatSavedArtifact(container, node);
  assert.equal(row.nextElementSibling, node);

  const loose = dom.window.document.createElement('div');
  reseatSavedArtifact(container, loose);
  assert.equal(container.lastElementChild, loose);
});
