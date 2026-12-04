import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionCookieName, csrfCookieName, shouldUseSharedDomain } from '../src/lib/cookieEnv.ts';

test('cloud cookie names are isolated without changing standalone defaults', () => {
  const previous = process.env.SOCRATES_RUNTIME;
  const req = { headers: { host: 'app.topodrive.top' } };
  try {
    delete process.env.SOCRATES_RUNTIME;
    assert.equal(sessionCookieName(), 'sid');
    assert.equal(csrfCookieName(), 'csrf');
    assert.equal(shouldUseSharedDomain(req), true);
    process.env.SOCRATES_RUNTIME = 'vercel';
    assert.equal(sessionCookieName(), '__Host-socrates-sid');
    assert.equal(csrfCookieName(), '__Host-socrates-csrf');
    assert.equal(shouldUseSharedDomain(req), false);
  } finally {
    if (previous === undefined) delete process.env.SOCRATES_RUNTIME;
    else process.env.SOCRATES_RUNTIME = previous;
  }
});
