import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exchangeClerkSession, CLERK_BRIDGE_TTL_MS } from '../src/services/core/clerkAuth.js';

test('Clerk exchange is disabled by default and cannot create a session', async () => {
  const previous = process.env.CLERK_AUTH_ENABLED;
  delete process.env.CLERK_AUTH_ENABLED;
  try {
    await assert.rejects(exchangeClerkSession('anything', 'https://example.com'), { status: 404 });
  } finally {
    if (previous !== undefined) process.env.CLERK_AUTH_ENABLED = previous;
  }
});

test('Clerk bridge rejects an untrusted origin before token validation', async () => {
  const keys = ['CLERK_AUTH_ENABLED', 'CLERK_SECRET_KEY', 'CLERK_ISSUER', 'CLERK_ALLOWED_ORIGINS'];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    CLERK_AUTH_ENABLED: 'true',
    CLERK_SECRET_KEY: 'not-a-real-secret',
    CLERK_ISSUER: 'https://example.com',
    CLERK_ALLOWED_ORIGINS: 'https://app.example.com',
  });
  try {
    await assert.rejects(exchangeClerkSession('anything', 'https://attacker.example.com'), {
      status: 401,
    });
    await assert.rejects(exchangeClerkSession(null, 'https://app.example.com'), { status: 401 });
    assert.equal(CLERK_BRIDGE_TTL_MS, 3_600_000);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
});
