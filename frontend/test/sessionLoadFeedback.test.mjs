import assert from 'node:assert/strict';
import test from 'node:test';
import {
  showSessionLoadFeedback,
  useSessionLoadFeedback,
} from '../src/session/sessionLoadFeedback.ts';
import { beginSessionLoadIntent, cancelSessionLoadIntent } from '../src/session/loadIntent.ts';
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
