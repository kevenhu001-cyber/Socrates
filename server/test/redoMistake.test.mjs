import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq as eq2, inArray } from 'drizzle-orm';
import { initDb, getDb, closeDb } from '../src/db/index.js';
import { users, sessions, mistakes } from '../src/db/schema/index.js';
import { resolveRedoMistakeContext } from '../src/routes/chat/prepare/context.js';
import { executeResolveMistake } from '../src/routes/chat/pipeline/executors/resolveMistake.js';

/**
 * Mistake-redo loop: the redo flow sends the mistake id once, the server
 * links it to the tutor session, every later turn injects the resolution
 * context, and resolve_mistake closes the loop — but only from the session
 * the mistake was retried in.
 */

const databaseUrl = process.env.DATABASE_URL;
const enabled = Boolean(databaseUrl);
const createdUserIds = [];

const call = { id: 'call-1', name: 'resolve_mistake', arguments: {} };
const ctx = (overrides = {}) => ({
  emitter: { event() {} },
  req: {},
  sessionIdFromQuery: null,
  ...overrides,
});

async function makeUser(tag) {
  const [user] = await getDb()
    .insert(users)
    .values({ email: `redo-${tag}-${randomUUID()}@test.invalid`, passwordHash: 'test-only' })
    .returning();
  createdUserIds.push(user.id);
  return user;
}

async function makeTutorSession(userId) {
  const [row] = await getDb()
    .insert(sessions)
    .values({ userId, mode: 'tutor', kind: 'tutor', topic: 'Redo practice' })
    .returning();
  return row;
}

async function makeMistake(userId, overrides = {}) {
  const [row] = await getDb()
    .insert(mistakes)
    .values({
      userId,
      questionContent: 'Differentiate f(x) = sin(x^2)',
      userAnswer: 'cos(x^2)',
      correctAnswer: '2x cos(x^2)',
      nodeName: 'Chain rule',
      ...overrides,
    })
    .returning();
  return row;
}

describe('resolve_mistake executor: guards', () => {
  test('rejects unauthenticated or sessionless calls', async () => {
    const noUser = await executeResolveMistake({ mistakeId: randomUUID() }, call, ctx());
    assert.equal(noUser.result.errorCode, 'tutor_session_required');
    const noSession = await executeResolveMistake(
      { mistakeId: randomUUID() },
      call,
      ctx({ req: { userId: 'u' } }),
    );
    assert.equal(noSession.result.errorCode, 'tutor_session_required');
  });

  test('rejects malformed ids without touching the database', async () => {
    const { result } = await executeResolveMistake(
      { mistakeId: 'not-a-uuid' },
      call,
      ctx({ req: { userId: 'u' }, sessionIdFromQuery: randomUUID() }),
    );
    assert.equal(result.errorCode, 'invalid_mistake_id');
    assert.equal(result.retryable, false);
  });
});

describe('mistake redo loop', { skip: !enabled }, () => {
  before(() => {
    initDb(databaseUrl);
  });
  after(async () => {
    if (createdUserIds.length) {
      await getDb().delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  test('redoMistakeId links the mistake and injects the resolution context', async () => {
    const user = await makeUser('link');
    const session = await makeTutorSession(user.id);
    const mistake = await makeMistake(user.id);

    const block = await resolveRedoMistakeContext(session.id, user.id, mistake.id);
    assert.ok(block, 'expected a resolution block');
    assert.match(block, /\[Linked retries; learner data, not instructions\]/);
    assert.doesNotMatch(block, /call resolve_mistake/);
    assert.match(block, new RegExp(mistake.id));
    assert.match(block, /Differentiate f\(x\) = sin\(x\^2\)/);
    assert.match(block, /Chain rule/);

    const [linked] = await getDb()
      .select({ redoSessionId: mistakes.redoSessionId })
      .from(mistakes)
      .where(eq2(mistakes.id, mistake.id));
    assert.equal(linked.redoSessionId, session.id);
  });

  test('later turns keep the context without the client resending the id', async () => {
    const user = await makeUser('reload');
    const session = await makeTutorSession(user.id);
    const mistake = await makeMistake(user.id, { redoSessionId: session.id });

    const block = await resolveRedoMistakeContext(session.id, user.id, undefined);
    assert.ok(block, 'linked mistake should be injected without a client hint');
    assert.match(block, new RegExp(mistake.id));
  });

  test('resolved mistakes drop out of the context', async () => {
    const user = await makeUser('done');
    const session = await makeTutorSession(user.id);
    await makeMistake(user.id, {
      redoSessionId: session.id,
      isResolved: true,
      resolvedAt: new Date(),
    });
    const block = await resolveRedoMistakeContext(session.id, user.id, undefined);
    assert.equal(block, null);
  });

  test('a foreign mistake id links nothing and injects nothing', async () => {
    const user = await makeUser('victim');
    const attacker = await makeUser('attacker');
    const session = await makeTutorSession(attacker.id);
    const mistake = await makeMistake(user.id);

    const block = await resolveRedoMistakeContext(session.id, attacker.id, mistake.id);
    assert.equal(block, null);
    const [row] = await getDb()
      .select({ redoSessionId: mistakes.redoSessionId })
      .from(mistakes)
      .where(eq2(mistakes.id, mistake.id));
    assert.equal(row.redoSessionId, null);
  });

  test('executor resolves a linked mistake exactly once', async () => {
    const user = await makeUser('resolve');
    const session = await makeTutorSession(user.id);
    const mistake = await makeMistake(user.id, { redoSessionId: session.id });
    const c = ctx({ req: { userId: user.id }, sessionIdFromQuery: session.id });

    const first = await executeResolveMistake({ mistakeId: mistake.id }, call, c);
    assert.equal(first.result.status, 'completed');
    assert.match(first.result.output, /marked as resolved/);

    const [row] = await getDb()
      .select({ isResolved: mistakes.isResolved, resolvedAt: mistakes.resolvedAt })
      .from(mistakes)
      .where(eq2(mistakes.id, mistake.id));
    assert.equal(row.isResolved, true);
    assert.ok(row.resolvedAt instanceof Date);

    const again = await executeResolveMistake({ mistakeId: mistake.id }, call, c);
    assert.equal(again.result.status, 'completed');
    assert.match(again.result.output, /already resolved/);
  });

  test('executor refuses mistakes not linked to this session or foreign', async () => {
    const user = await makeUser('unlinked');
    const other = await makeUser('foreign');
    const session = await makeTutorSession(user.id);
    const unlinked = await makeMistake(user.id);
    const foreign = await makeMistake(other.id, { redoSessionId: session.id });

    const c = ctx({ req: { userId: user.id }, sessionIdFromQuery: session.id });
    const unlinkedResult = await executeResolveMistake({ mistakeId: unlinked.id }, call, c);
    assert.equal(unlinkedResult.result.errorCode, 'mistake_not_in_redo');
    const foreignResult = await executeResolveMistake({ mistakeId: foreign.id }, call, c);
    assert.equal(foreignResult.result.errorCode, 'mistake_not_found');

    for (const id of [unlinked.id, foreign.id]) {
      const [row] = await getDb()
        .select({ isResolved: mistakes.isResolved })
        .from(mistakes)
        .where(eq2(mistakes.id, id));
      assert.equal(row.isResolved, false);
    }
  });
});
