import assert from 'node:assert/strict';
import test from 'node:test';
import { ImportDeadlineError, retryImport } from '../src/util/retryImport.ts';

test('transient module transport failures retry without reloading the document', async () => {
  let attempts = 0;
  const result = await retryImport(async () => {
    if (++attempts < 3)
      throw new TypeError('Failed to fetch dynamically imported module: /assets/editor.js');
    return { editor: true };
  });
  assert.deepEqual(result, { editor: true });
  assert.equal(attempts, 3);
});

test('evaluation errors are not retried and transport retries are bounded', async () => {
  let attempts = 0;
  const error = new ReferenceError('Cannot access editor before initialization');
  await assert.rejects(
    retryImport(async () => {
      attempts++;
      throw error;
    }),
    (actual) => actual === error,
  );
  assert.equal(attempts, 1);
  attempts = 0;
  await assert.rejects(
    retryImport(async () => {
      attempts++;
      throw new TypeError('Importing a module script failed.');
    }),
  );
  assert.equal(attempts, 3);
});

test('a stalled import reaches a terminal deadline without starting more attempts', async () => {
  let attempts = 0;
  let resolve;
  const result = retryImport(
    () => {
      attempts++;
      return new Promise((done) => {
        resolve = done;
      });
    },
    { timeoutMs: 10 },
  );
  await assert.rejects(result, ImportDeadlineError);
  resolve('late');
  await Promise.resolve();
  assert.equal(attempts, 1);
});

test('a retry delay cannot start another import after the deadline', async () => {
  let attempts = 0;
  let finishWait;
  const result = retryImport(
    async () => {
      attempts++;
      throw new TypeError('Failed to fetch dynamically imported module');
    },
    {
      timeoutMs: 10,
      wait: () =>
        new Promise((resolve) => {
          finishWait = resolve;
        }),
    },
  );
  await assert.rejects(result, ImportDeadlineError);
  finishWait();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(attempts, 1);
});
