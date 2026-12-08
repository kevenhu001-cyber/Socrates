import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreferenceWriter } from '../src/react/settings/settingsPreferenceWriter.ts';

const preferences = '/api/users/me/preferences';
const me = '/api/users/me';
function fixture() {
  let owner = { preferences: { theme: 'system', language: 'en' }, customInstructions: '' };
  let state;
  const writes = [];
  const nextWrite = async (n) => {
    // The queue uses chained microtasks but no timers.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(writes.length, n);
    return writes.at(-1);
  };
  const writer = createPreferenceWriter(
    () => owner,
    (path, body, signal) =>
      new Promise((resolve, reject) => writes.push({ path, body, signal, resolve, reject })),
    (status, retry) => { state = { status, retry }; },
  );
  return {
    save: (patch) => writer.save(owner, patch),
    who: () => owner,
    switchTo: (account) => { owner = account; writer.syncAccount(); },
    writer, writes, nextWrite, state: () => state,
  };
}

test('earlier failed field survives unrelated success; retry resends exactly that field once', async () => {
  const f = fixture();
  const t = f.save({ theme: 'dark' });
  const l = f.save({ language: 'zh' });
  (await f.nextWrite(1)).reject(Error('mock offline'));
  await t;
  assert.equal(f.state().status, 'saving');
  const second = await f.nextWrite(2);
  assert.deepEqual(second.body, { language: 'zh' });
  second.resolve({ preferences: { theme: 'system', language: 'zh' } });
  await l;
  assert.equal(f.state().status, 'error');
  const retry = f.state().retry;
  retry();
  retry();
  const third = await f.nextWrite(3);
  assert.deepEqual(third.body, { theme: 'dark' });
  third.resolve({ preferences: { theme: 'dark', language: 'zh' } });
  await f.nextWrite(3);
  assert.deepEqual(f.who().preferences, { theme: 'dark', language: 'zh' });
  assert.equal(f.state().status, 'saved');
  retry();
  await f.nextWrite(3);
});

test('a newer choice cannot reach the server or be acknowledged before the older write settles', async () => {
  const f = fixture();
  const old = f.save({ theme: 'light' });
  const current = f.save({ theme: 'dark' });
  const first = await f.nextWrite(1);
  assert.deepEqual(first.body, { theme: 'light' });
  first.resolve({ preferences: { theme: 'light' } });
  await old;
  assert.equal(f.state().status, 'saving');
  const second = await f.nextWrite(2);
  assert.deepEqual(second.body, { theme: 'dark' });
  second.resolve({ preferences: { theme: 'dark' } });
  await current;
  assert.equal(f.who().preferences.theme, 'dark');
  assert.equal(f.state().status, 'saved');
});

test('a later intentional value removes only that field from an outstanding multi-field failure', async () => {
  const f = fixture();
  const a = f.save({ theme: 'light', language: 'zh', customInstructions: 'brief' });
  (await f.nextWrite(1)).reject(Error('preferences offline'));
  const ins = await f.nextWrite(2);
  assert.equal(ins.path, me);
  assert.deepEqual(ins.body, { customInstructions: 'brief' });
  ins.reject(Error('instructions offline'));
  await a;
  const b = f.save({ theme: 'dark' });
  (await f.nextWrite(3)).resolve({ preferences: { theme: 'dark' } });
  await b;
  f.state().retry();
  const pref = await f.nextWrite(4);
  assert.equal(pref.path, preferences);
  assert.deepEqual(pref.body, { language: 'zh' });
  pref.resolve({ preferences: { theme: 'dark', language: 'zh' } });
  const last = await f.nextWrite(5);
  assert.equal(last.path, me);
  assert.deepEqual(last.body, { customInstructions: 'brief' });
  last.resolve({ customInstructions: 'brief', preferences: { theme: 'system' } });
  await f.nextWrite(5);
  assert.deepEqual(f.who(), { preferences: { theme: 'dark', language: 'zh' }, customInstructions: 'brief' });
  assert.equal(f.state().status, 'saved');
});

test('account change discards old callbacks, in-flight results, queued writes, and retries', async () => {
  const f = fixture();
  const oldUser = f.who();
  const failed = f.save({ customInstructions: 'old private instructions' });
  (await f.nextWrite(1)).reject(Error('offline'));
  await failed;
  const oldRetry = f.state().retry;
  const old = f.save({ theme: 'dark' });
  const later = f.save({ language: 'zh' });
  const inflight = await f.nextWrite(2);
  const nextOwner = { preferences: { theme: 'system' } };
  f.switchTo(nextOwner);
  assert.equal(inflight.signal.aborted, true);
  assert.equal(f.state().status, 'idle');
  oldRetry();
  await f.writer.save(oldUser, { customInstructions: 'stale editor timer' });
  const active = f.save({ theme: 'light' });
  (await f.nextWrite(3)).resolve({ preferences: { theme: 'light' } });
  await active;
  inflight.resolve({ preferences: { theme: 'dark' } });
  await Promise.all([old, later]);
  await f.nextWrite(3);
  assert.deepEqual(nextOwner, { preferences: { theme: 'light' } });
  assert.equal(f.state().status, 'saved');
});

test('signed-out/local-only changes issue no account writes and do not claim a sync', async () => {
  const f = fixture();
  f.switchTo(null);
  await f.save({ theme: 'light' });
  await f.nextWrite(0);
  assert.equal(f.state().status, 'idle');
});
