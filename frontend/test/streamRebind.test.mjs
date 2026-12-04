import assert from 'node:assert/strict';
import test from 'node:test';

import { shouldRebindServerTurn } from '../src/chat/stream.ts';

/* A transport break says nothing about the server-side turn: it is still
   running and will persist its answer. Interrupting it and generating a second
   reply throws away a paid run and can leave two answers in one session. */
test('a pure transport retry re-attaches to the turn the server already owns', () => {
  assert.equal(
    shouldRebindServerTurn({
      boundTurnId: 'turn-1',
      requestedTurnId: null,
      error: new Error('socket hang up'),
    }),
    true,
  );
});

test('an answer from our own server re-generates instead of re-attaching', () => {
  const providerError = Object.assign(new Error('upstream failed'), { status: 502 });
  assert.equal(
    shouldRebindServerTurn({ boundTurnId: 'turn-1', requestedTurnId: null, error: providerError }),
    false,
  );
  const quota = Object.assign(new Error('quota'), { status: 429 });
  assert.equal(
    shouldRebindServerTurn({ boundTurnId: 'turn-1', requestedTurnId: null, error: quota }),
    false,
  );
});

test('a retry before any turn was bound keeps creating a new one', () => {
  assert.equal(
    shouldRebindServerTurn({
      boundTurnId: null,
      requestedTurnId: null,
      error: new Error('network'),
    }),
    false,
  );
});

test('a caller-chosen turn id is never replaced by the bound one', () => {
  assert.equal(
    shouldRebindServerTurn({
      boundTurnId: 'turn-1',
      requestedTurnId: 'turn-caller',
      error: new Error('network'),
    }),
    false,
  );
});
