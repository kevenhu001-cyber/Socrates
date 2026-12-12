// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { appRouteFixture } from './_appRouteFixture.js';
import { sessions, messages } from '../src/db/schema/index.js';

/* Regression suite for the save-path IDOR: a client-supplied UUID that
 * already belongs to another user must be rejected, not conflict-updated.
 * Before the fix the "foreign owner" case fell into the no-row sibling
 * fallback, kept `sid = id`, and the keyed-only-on-id upsert overwrote the
 * victim's session metadata while the attacker's messages were attached
 * to the victim's session. */
const f = appRouteFixture();

function savePayload(id, extra = {}) {
  return {
    id,
    topic: 'attacker topic',
    title: 'attacker title',
    messages: [
      {
        role: 'user',
        rawText: 'attacker-injected message',
        content: 'attacker-injected message',
        clientId: `attacker-${randomUUID()}`,
      },
    ],
    ...extra,
  };
}

test('save rejects a UUID owned by another user and leaves the victim session untouched', async () => {
  const victimId = randomUUID();
  await f.db.insert(sessions).values({
    id: victimId,
    userId: f.owner.id,
    topic: 'victim topic',
    title: 'victim title',
  });
  const [victimMessage] = await f.db
    .insert(messages)
    .values({
      sessionId: victimId,
      role: 'user',
      rawText: 'victim original',
      content: 'victim original',
      clientId: 'victim-client-id',
    })
    .returning();

  const res = await f.request('/api/sessions', {
    method: 'POST',
    as: f.other,
    body: savePayload(victimId),
  });
  assert.equal(res.status, 404, `expected 404, got ${res.status}: ${res.text}`);

  const [after] = await f.db.select().from(sessions).where(eq(sessions.id, victimId)).limit(1);
  assert.equal(after.userId, f.owner.id);
  assert.equal(after.title, 'victim title');
  assert.equal(after.topic, 'victim topic');

  const rows = await f.db.select().from(messages).where(eq(messages.sessionId, victimId));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, victimMessage.id);
  assert.equal(rows[0].rawText, 'victim original');
});

test('save rejects a foreign UUID even when topic and title match a recent sibling-less draft', async () => {
  /* The sibling fallback only applies when the caller owns a session with
   * the same topic+title created within 5 seconds. A foreign victim row
   * must be rejected regardless of what the attacker owns. */
  const victimId = randomUUID();
  await f.db.insert(sessions).values({
    id: victimId,
    userId: f.owner.id,
    topic: 'shared topic',
    title: 'shared topic',
  });
  const res = await f.request('/api/sessions', {
    method: 'POST',
    as: f.other,
    body: savePayload(victimId, { topic: 'shared topic', title: 'shared topic' }),
  });
  assert.equal(res.status, 404);
  const [after] = await f.db.select().from(sessions).where(eq(sessions.id, victimId)).limit(1);
  assert.equal(after.userId, f.owner.id);
});

test('owner can still upsert their own session and a fresh UUID still creates', async () => {
  const ownId = randomUUID();
  const create = await f.request('/api/sessions', {
    method: 'POST',
    body: savePayload(ownId, { topic: 'mine', title: 'mine' }),
  });
  assert.equal(create.status, 200, `expected 200, got ${create.status}: ${create.text}`);
  assert.equal(create.body.id, ownId);

  const update = await f.request('/api/sessions', {
    method: 'POST',
    body: savePayload(ownId, { topic: 'mine', title: 'mine renamed' }),
  });
  assert.equal(update.status, 200);
  const [after] = await f.db.select().from(sessions).where(eq(sessions.id, ownId)).limit(1);
  assert.equal(after.title, 'mine renamed');
  const rows = await f.db.select().from(messages).where(eq(messages.sessionId, ownId));
  assert.ok(rows.length >= 1);
});
