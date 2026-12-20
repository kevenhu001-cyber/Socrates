import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { initDb, getDb, closeDb } from '../src/db/index.js';
import { users, sessions } from '../src/db/schema/index.js';
import { resolveTutorKnowledgeMapContext } from '../src/routes/chat/prepare/context.js';

/**
 * Cross-session learner memory: the tutor used to open every new
 * conversation blank because only the active session's knowledge nodes were
 * injected. The context now aggregates concept states across the learner's
 * other sessions as prior evidence, deduplicated by concept name and with
 * the current session's working memory always winning.
 */

const databaseUrl = process.env.DATABASE_URL;
const enabled = Boolean(databaseUrl);
const createdUserIds = [];

async function makeUser(tag) {
  const [user] = await getDb()
    .insert(users)
    .values({ email: `kbctx-${tag}-${randomUUID()}@test.invalid`, passwordHash: 'test-only' })
    .returning();
  createdUserIds.push(user.id);
  return user;
}

async function makeSession(userId, kbNodes, { topic = '', title = '', updatedAt } = {}) {
  const [row] = await getDb()
    .insert(sessions)
    .values({
      userId,
      mode: 'tutor',
      kind: 'tutor',
      topic,
      title,
      kbNodes,
      ...(updatedAt ? { updatedAt } : {}),
    })
    .returning();
  return row;
}

describe('resolveTutorKnowledgeMapContext', { skip: !enabled }, () => {
  before(() => {
    initDb(databaseUrl);
  });
  after(async () => {
    if (createdUserIds.length) {
      await getDb().delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  test('injects cross-session concepts as prior evidence, deduped and gap-first', async () => {
    const user = await makeUser('cross');
    const current = await makeSession(
      user.id,
      [
        {
          name: 'Chain rule',
          status: 'fuzzy',
          definition: 'd/dx f(g(x))',
          lastEvidence: 'missing inner factor',
          lastAssessedAt: '2026-02-01T10:00:00Z',
        },
      ],
      { topic: 'Derivatives drill' },
    );
    await makeSession(
      user.id,
      [
        {
          name: 'Chain rule',
          status: 'blank',
          definition: 'older stale copy',
          lastAssessedAt: '2026-01-01T10:00:00Z',
        },
        {
          name: 'Integrals by substitution',
          status: 'fuzzy',
          confidence_score: 2,
          lastEvidence: 'mixes up integration bounds',
          lastAssessedAt: '2026-01-20T10:00:00Z',
        },
      ],
      { topic: 'Integration basics', updatedAt: new Date('2026-01-20T10:00:00Z') },
    );
    await makeSession(
      user.id,
      [
        {
          name: 'Limit definition',
          status: 'internalized',
          confidence_score: 5,
          lastEvidence: 'explained epsilon-delta unaided',
          lastAssessedAt: '2026-01-25T10:00:00Z',
        },
      ],
      { topic: 'Limits', updatedAt: new Date('2026-01-25T10:00:00Z') },
    );

    const block = await resolveTutorKnowledgeMapContext(current.id, user.id);
    assert.ok(block, 'expected an injected block');
    assert.match(block, /\[Current Tutor knowledge network/);
    assert.match(block, /\[Learner knowledge from earlier sessions/);
    assert.match(block, /Integrals by substitution/);
    assert.match(block, /Limit definition/);
    assert.match(block, /mixes up integration bounds/);
    /* The current session already tracks Chain rule: it must not reappear
       in the cross-session brief, and its stale copy from the older session
       must never surface at all. */
    const crossPart = block.split('[Learner knowledge from earlier sessions')[1];
    assert.doesNotMatch(crossPart, /Chain rule/);
    assert.doesNotMatch(block, /older stale copy/);
    /* Gap-first ordering: the fuzzy concept precedes the internalized one. */
    assert.ok(
      crossPart.indexOf('Integrals by substitution') < crossPart.indexOf('Limit definition'),
      'fuzzy concepts should rank ahead of internalized ones',
    );
  });

  test('injects the brief even when the current session has no nodes yet', async () => {
    const user = await makeUser('fresh');
    const current = await makeSession(user.id, [], { topic: 'New conversation' });
    await makeSession(
      user.id,
      [
        {
          name: 'Eigenvalues',
          status: 'blank',
          definition: 'scales of eigenvectors',
          lastEvidence: 'could not start the computation',
          lastAssessedAt: '2026-01-15T10:00:00Z',
        },
      ],
      { topic: 'Linear algebra' },
    );
    const block = await resolveTutorKnowledgeMapContext(current.id, user.id);
    assert.ok(block, 'cross-session brief should stand alone');
    assert.doesNotMatch(block, /\[Current Tutor knowledge network/);
    assert.match(block, /Eigenvalues/);
  });

  test('isolates owners: another user’s knowledge never leaks into the brief', async () => {
    const user = await makeUser('owner');
    const other = await makeUser('other');
    const current = await makeSession(user.id, [], { topic: 'Current' });
    await makeSession(
      other.id,
      [
        {
          name: 'Secret other-user concept',
          status: 'fuzzy',
          definition: 'must never appear',
          lastEvidence: 'x',
        },
      ],
      { topic: 'Other session' },
    );
    const block = await resolveTutorKnowledgeMapContext(current.id, user.id);
    if (block) assert.doesNotMatch(block, /Secret other-user concept/);
  });

  test('placeholder nodes without substance stay out of the brief', async () => {
    const user = await makeUser('hollow');
    const current = await makeSession(user.id, [], { topic: 'Current' });
    await makeSession(
      user.id,
      [{ name: 'Hollow placeholder' }, { name: '' }],
      { topic: 'Empty session' },
    );
    const block = await resolveTutorKnowledgeMapContext(current.id, user.id);
    if (block) assert.doesNotMatch(block, /Hollow placeholder/);
  });

  test('returns null when the learner has no knowledge anywhere', async () => {
    const user = await makeUser('empty');
    const current = await makeSession(user.id, [], { topic: 'Current' });
    const block = await resolveTutorKnowledgeMapContext(current.id, user.id);
    assert.equal(block, null);
  });
});
