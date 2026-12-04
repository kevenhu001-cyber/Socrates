import assert from 'node:assert/strict';
import test from 'node:test';
import {
  showSessionLoadFeedback,
  useSessionLoadFeedback,
} from '../src/session/sessionLoadFeedback.ts';
import {
  beginSessionLoadIntent,
  cancelSessionLoadIntent,
  hasPendingSessionLoadIntent,
  runSessionLoadIntent,
} from '../src/session/loadIntent.ts';
import { saveState } from '../src/session/saveState.ts';
import { LOADING_FEEDBACK_DELAY_MS } from '../src/ui/motion/index.ts';

test('latest session owns delayed feedback and an abort handoff keeps it visible', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = new AbortController();
  const b = new AbortController();
  const doneA = showSessionLoadFeedback(a.signal);
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS);
  assert.equal(useSessionLoadFeedback.getState().visible, true);
  a.abort();
  const doneB = showSessionLoadFeedback(b.signal);
  t.mock.timers.tick(1);
  doneA();
  assert.equal(useSessionLoadFeedback.getState().visible, true);
  doneB();
  assert.equal(useSessionLoadFeedback.getState().visible, false);
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
  showSessionLoadFeedback(a.signal);
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
});

test('page intent invalidates a lazy or in-flight session restore without aborting completed maintenance', () => {
  const old = beginSessionLoadIntent();
  const current = beginSessionLoadIntent();
  assert.equal(old(), false);
  assert.equal(current(), true);
  const abort = new AbortController();
  const previous = { ...saveState };
  try {
    Object.assign(saveState, { loadingSession: true, loadAbortCtl: abort, loadSessionId: 'old' });
    cancelSessionLoadIntent();
    assert.equal(current(), false);
    assert.equal(abort.signal.aborted, true);
    assert.equal(saveState.loadingSession, false);
    assert.equal(saveState.loadSessionId, null);
    const maintenance = new AbortController();
    Object.assign(saveState, { loadingSession: false, loadAbortCtl: maintenance });
    cancelSessionLoadIntent();
    assert.equal(maintenance.signal.aborted, false);
  } finally {
    Object.assign(saveState, previous);
  }
});

test('feedback starts before the lazy importer resolves and a newer click takes ownership', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveA;
  let resolveB;
  let commitA = false;
  let commitB = false;
  const a = runSessionLoadIntent(async (current) => {
    await new Promise((resolve) => {
      resolveA = resolve;
    });
    commitA = current();
  });
  assert.equal(hasPendingSessionLoadIntent(), true);
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS - 1);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
  t.mock.timers.tick(1);
  assert.equal(useSessionLoadFeedback.getState().visible, true);

  const b = runSessionLoadIntent(async (current) => {
    await new Promise((resolve) => {
      resolveB = resolve;
    });
    commitB = current();
  });
  t.mock.timers.tick(1);
  resolveA();
  await a;
  assert.equal(commitA, false);
  assert.equal(hasPendingSessionLoadIntent(), true);
  assert.equal(useSessionLoadFeedback.getState().visible, true);
  resolveB();
  await b;
  assert.equal(commitB, true);
  assert.equal(hasPendingSessionLoadIntent(), false);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
});

test('canceling or failing a lazy session navigation cannot leave a painted loading state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resume;
  const pending = runSessionLoadIntent(async (current) => {
    await new Promise((resolve) => {
      resume = resolve;
    });
    assert.equal(current(), false);
  });
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS);
  assert.equal(useSessionLoadFeedback.getState().visible, true);
  cancelSessionLoadIntent();
  t.mock.timers.tick(1);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
  assert.equal(hasPendingSessionLoadIntent(), false);
  resume();
  await pending;

  await assert.rejects(
    runSessionLoadIntent(async () => {
      throw new Error('import failed');
    }),
    /import failed/,
  );
  t.mock.timers.tick(LOADING_FEEDBACK_DELAY_MS);
  assert.equal(useSessionLoadFeedback.getState().visible, false);
  assert.equal(hasPendingSessionLoadIntent(), false);
});
