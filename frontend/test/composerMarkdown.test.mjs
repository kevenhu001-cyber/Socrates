import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCachedComposerMarkdown,
  scheduleComposerNotification,
  cancelComposerNotification,
} from '../src/react/composer-input/composerMarkdown.ts';

test('document identity shares serialization across notification and immediate send reads', () => {
  let serializations = 0;
  const editor = { state: { doc: {} }, getMarkdown: () => `draft-${++serializations}` };
  assert.equal(getCachedComposerMarkdown(editor), 'draft-1');
  assert.equal(getCachedComposerMarkdown(editor), 'draft-1');
  editor.state.doc = {};
  assert.equal(getCachedComposerMarkdown(editor), 'draft-2');
  assert.equal(serializations, 2);
});

test('draft notifications coalesce on the microtask queue', async () => {
  let calls = 0;
  const editor = { isDestroyed: false };
  scheduleComposerNotification(editor, () => {
    calls += 100;
  });
  scheduleComposerNotification(editor, () => {
    calls += 1;
  });
  await Promise.resolve();
  assert.equal(calls, 1);

  scheduleComposerNotification(editor, () => {
    calls += 10;
  });
  cancelComposerNotification(editor);
  await Promise.resolve();
  assert.equal(calls, 1);

  scheduleComposerNotification(editor, () => {
    calls += 10;
  });
  editor.isDestroyed = true;
  await Promise.resolve();
  assert.equal(calls, 1);
});

test('a draft notification lands before the next task can click Send', async () => {
  const order = [];
  const editor = { isDestroyed: false };
  scheduleComposerNotification(editor, () => order.push('notify'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  order.push('click');
  assert.deepEqual(order, ['notify', 'click']);
});
