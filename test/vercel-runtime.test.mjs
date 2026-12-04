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

test('cloud runtime fails closed on unsupported local file and legacy auth routes', () => {
  assert.equal(cloudUnsupportedPath('/api/v2/auth/clerk/session', 'POST'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/auth/me'), null);
  assert.equal(cloudUnsupportedPath('/api/v2/chat/stream', 'POST'), null);
  assert.ok(cloudUnsupportedPath('/api/v2/Auth/Register', 'POST'));
  assert.ok(cloudUnsupportedPath('/api/v2/files/123/raw'));
  assert.ok(cloudUnsupportedPath('/api/v2/scheduled-tasks', 'POST'));
  assert.equal(cloudUnsupportedPath('/api/v2/files'), null);
});
