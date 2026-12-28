import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb, type Database } from '../db/index.js';
import { learningConcepts, recallEvidence, sessions } from '../db/schema/index.js';
import { Conflict } from '../lib/errors.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export async function recentRecall(userId: string, sessionId: string, name: string) {
  return getDb()
    .select({ grade: recallEvidence.grade, reviewedAt: recallEvidence.reviewedAt })
    .from(learningConcepts)
    .innerJoin(sessions, eq(sessions.id, learningConcepts.sessionId))
    .innerJoin(recallEvidence, eq(recallEvidence.conceptId, learningConcepts.id))
    .where(
      and(eq(sessions.userId, userId), eq(sessions.id, sessionId), eq(learningConcepts.name, name)),
    )
    .orderBy(desc(recallEvidence.reviewedAt), desc(recallEvidence.id))
    .limit(5);
}

/** Called under the owning session's row lock. A retry must never rewind a later review. */
export async function recordRecall(
  tx: Transaction,
  sessionId: string,
  name: string,
  node: Record<string, unknown>,
  grade: number,
  attemptId?: string,
  previous?: string | null,
) {
  const links = Array.isArray(node.links)
    ? node.links
        .slice(0, 24)
        .flatMap((link) =>
          typeof link?.target === 'string' && typeof link.relation === 'string'
            ? [{ target: link.target.slice(0, 180), relation: link.relation.slice(0, 80) }]
            : [],
        )
    : [];
  const [concept] = await tx
    .insert(learningConcepts)
    .values({ sessionId, name, links })
    .onConflictDoUpdate({
      target: [learningConcepts.sessionId, learningConcepts.name],
      set: { links },
    })
    .returning({ id: learningConcepts.id });
  const reviewedAt = new Date();
  const inserted = await tx
    .insert(recallEvidence)
    .values({ id: attemptId, conceptId: concept.id, grade, reviewedAt })
    .onConflictDoNothing()
    .returning({ id: recallEvidence.id });
  if (!inserted.length && attemptId) {
    const [match] = await tx
      .select({ id: recallEvidence.id })
      .from(recallEvidence)
      .where(
        and(
          eq(recallEvidence.conceptId, concept.id),
          eq(recallEvidence.id, attemptId),
          eq(recallEvidence.grade, grade),
        ),
      );
    if (!match) throw new Conflict('Review attempt already used');
    return null;
  }
  if (previous !== undefined && previous !== (node.last_reviewed_at ?? null)) {
    throw new Conflict('Review changed; reload the deck');
  }
  return reviewedAt.toISOString();
}

/** Only the current session's visible concepts, never notes or another project's answers. */
export async function recallContext(sessionId: string, userId: string, names: string[]) {
  if (!names.length) return new Map();
  const rows = await getDb()
    .selectDistinctOn([learningConcepts.id], {
      name: learningConcepts.name,
      grade: recallEvidence.grade,
      at: recallEvidence.reviewedAt,
    })
    .from(learningConcepts)
    .innerJoin(sessions, eq(sessions.id, learningConcepts.sessionId))
    .innerJoin(recallEvidence, eq(recallEvidence.conceptId, learningConcepts.id))
    .where(
      and(
        eq(sessions.id, sessionId),
        eq(sessions.userId, userId),
        inArray(learningConcepts.name, names),
      ),
    )
    .orderBy(learningConcepts.id, desc(recallEvidence.reviewedAt));
  return new Map(rows.map(({ name, grade, at }) => [name, { selfRatingOutOf5: grade, at }]));
}
