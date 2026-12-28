// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { appRouteFixture } from './_appRouteFixture.js';
import { sessions, messages, examEvidence, mistakes } from '../src/db/schema/index.js';

/* Regression suite for the save-path IDOR: a client-supplied UUID that
 * already belongs to another user must be rejected, not conflict-updated.
 * Before the fix the "foreign owner" case fell into the no-row sibling
 * fallback, kept `sid = id`, and the keyed-only-on-id upsert overwrote the
 * victim's session metadata while the attacker's messages were attached
 * to the victim's session. */
const f = appRouteFixture();

test('exam submission grades the saved key once and keeps resolved or removed mistakes removed', async () => {
  const id = randomUUID();
  const questions = [
    {
      type: 'multiple-choice',
      q: 'Pick two',
      opts: [
        { letter: 'A', text: 'one' },
        { letter: 'B', text: 'two' },
      ],
      answer: 'B',
    },
    { type: 'error' },
    { type: 'fill-blank', q: 'Capital?', answers: ['Paris'] },
    { type: 'short-answer', q: 'Explain', answer: 'inertia' },
    { type: 'fill-blank', q: 'No key', answers: [] },
    { type: 'fill-blank', q: '2+2?', answers: ['4', 'four'] },
  ];
  const draft = { questions, submitted: false, answers: {} };
  const submit = {
    ...draft,
    submitted: true,
    answers: { 0: 0, 2: ' PARIS ', 3: 'wrong', 4: 'a', 5: '3' },
    score: 100,
    results: { 0: true },
  };
  const save = (examData) =>
    f.request('/api/sessions', {
      method: 'POST',
      body: { id, topic: 'Practice', kind: 'exam', examData },
    });
  const evidence = () => f.request(`/api/mistakes/exam/${id}`);
  assert.equal((await save(draft)).status, 200);
  assert.deepEqual((await evidence()).body.items, []);
  assert.equal((await save({ ...submit, questions: questions.slice(1) })).status, 409);
  assert.equal((await save(submit)).status, 200);
  assert.equal((await save(submit)).status, 200);
  const rows = (await evidence()).body.items;
  assert.deepEqual(
    rows.map((row) => [row.questionIndex, row.correct]),
    [
      [0, false],
      [2, true],
      [5, false],
    ],
  );
  assert.match(rows[0].questionContent, /B\. two/);
  assert.deepEqual((await f.request(`/api/mistakes/exam/${id}`, { as: f.other })).body.items, []);
  const list = () => f.request(`/api/mistakes?sessionId=${id}&openFirst=true&limit=1`);
  assert.equal((await list()).body.openTotal, 2);
  const [choice] = await f.db.select().from(mistakes).where(eq(mistakes.id, rows[0].mistakeId));
  assert.equal(choice.userAnswer, 'A. one');
  assert.equal(choice.correctAnswer, 'B. two');
  await f.request(`/api/mistakes/${rows[0].mistakeId}`, {
    method: 'PATCH',
    body: { isResolved: true },
  });
  const page = (await list()).body;
  assert.equal(page.total, 2);
  assert.equal(page.openTotal, 1);
  assert.equal(page.items[0].id, rows[2].mistakeId);
  await f.request(`/api/mistakes/${rows[2].mistakeId}`, { method: 'DELETE' });
  assert.equal((await save(submit)).status, 200);
  assert.equal((await save(draft)).status, 409);
  assert.equal((await evidence()).body.items[2].mistakeId, null);
  assert.equal((await list()).body.openTotal, 0);
  assert.equal((await list()).body.total, 1);
  await f.request(`/api/sessions/${id}`, { method: 'DELETE' });
  assert.equal(
    (await f.db.select().from(examEvidence).where(eq(examEvidence.sessionId, id))).length,
    0,
  );
});

test('partial exam saves archive only the first submission, never imported historical grades', async () => {
  const data = {
    questions: [{ type: 'fill-blank', q: '2+2?', answers: ['4'] }],
    answers: { 0: '5' },
  };
  for (const submitted of [false, true]) {
    const [session] = await f.db
      .insert(sessions)
      .values({
        userId: f.owner.id,
        kind: 'exam',
        examData: { ...data, submitted },
      })
      .returning();
    const patch = await f.request(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      body: { examData: { ...data, submitted: true } },
    });
    assert.equal(patch.status, 200);
    const history = await f.request(`/api/mistakes/exam/${session.id}`);
    assert.equal(history.body.items.length, submitted ? 0 : 1);
  }
});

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
