import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudApiPath, cloudUnsupportedPath } from '../scripts/vercel-api-path.mjs';

test('Vercel API adapter restores API paths and preserves query parameters', () => {
  assert.equal(cloudApiPath('/api/v2/auth/me?cb=1'), '/api/v2/auth/me?cb=1');
  assert.equal(
    cloudApiPath('/api/handler?__socrates_path=v2%2Fauth%2Fme&cb=1'),
    '/api/v2/auth/me?cb=1',
  );
  assert.equal(cloudApiPath('/api/handler'), null);
  assert.equal(cloudApiPath('/api/handler?__socrates_path=..%2Fprivate'), null);
  assert.equal(cloudApiPath('//example.com/api/health'), null);
});

test('cloud runtime fails closed on unsupported local file and agent routes', () => {
  // ADR 0029 — self-hosted auth is DB-backed, so every auth route is allowed.
  assert.equal(cloudUnsupportedPath('/api/v2/auth/login', 'POST'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/auth/me'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/auth/mobile/mfa/verify', 'POST'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/chat/stream', 'POST'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/auth/register', 'POST'), null);
  assert.ok(cloudUnsupportedPath('/api/v2/files/123/raw'));
  assert.ok(cloudUnsupportedPath('/api/v2/scheduled-tasks', 'POST'));
  assert.equal(cloudUnsupportedPath('/api/v2/files'), null);
});
