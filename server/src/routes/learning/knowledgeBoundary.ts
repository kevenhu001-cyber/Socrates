import { knowledgeEvidenceMessageId } from '../../lib/knowledgeEvidence.js';
import { Router } from 'express';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { hasKnowledgeSubstance } from '../../lib/knowledgeSubstance.js';
import { getDb } from '../../db/index.js';
import { sessions } from '../../db/schema/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { BadRequest, Conflict } from '../../lib/errors.js';
import { recentRecall, recordRecall } from '../../services/learningRecall.js';
import { isUuid } from '../../lib/validate.js';

const VALID_STATUSES = new Set(['fuzzy', 'internalized', 'blank']);

const router = Router();

router.use(requireAuth);

// Keep private concept names out of request URLs and access logs.
const RecallHistorySchema = z.object({
  sessionId: z.string().uuid(),
  name: z.string().min(1).max(180),
});

router.post('/recall-history', async (req, res, next) => {
  try {
    const { sessionId, name } = RecallHistorySchema.parse(req.body);
    const items = await recentRecall(req.userId!, sessionId, name);
    return res.set('Cache-Control', 'private, no-store').json({ items });
  } catch (err) {
    next(err);
  }
});

const UpdateKnowledgeNodeSchema = z.object({
  sessionId: z.string().uuid(),
  nodeIndex: z.number().int().nonnegative(),
  confidenceScore: z.number().int().min(0).max(5).optional(),
  userNote: z.string().max(20000).optional(),
  /* The recall deck passes this when a grade is a genuine self-test;
     manual confidence edits leave it off so only real recall reschedules
     the concept's next review. */
  recordReview: z.boolean().optional(),
  recallGrade: z.number().int().min(0).max(5).optional(),
  expectedName: z.string().min(1).max(180).optional(),
  attemptId: z.string().uuid().optional(),
  previousReview: z.string().datetime().nullable().optional(),
});

/* ─── Aggregate kbNodes across sessions for the current user ───
 * kbNodes is a JSONB array on each session row. We pull the rows
 * with Drizzle, then flatten / filter in JS — the array is small
 * (capped at a few thousand nodes per session) so client-side
 * aggregation is cheap and avoids fiddly JSONB SQL. */
router.get('/', async (req, res, next) => {
  try {
    const db = getDb();
    const { status, sessionId } = req.query;

    if (status !== undefined && !VALID_STATUSES.has(String(status))) {
      throw new BadRequest('status must be one of: fuzzy, internalized, blank');
    }
    if (sessionId !== undefined && !isUuid(String(sessionId))) {
      throw new BadRequest('sessionId must be a valid uuid');
    }

    const conditions = [eq(sessions.userId, req.userId!)];
    if (sessionId) conditions.push(eq(sessions.id, String(sessionId)));

    const rows = await db
      .select({
        id: sessions.id,
        title: sessions.title,
        kbNodes: sessions.kbNodes,
      })
      .from(sessions)
      .where(and(...conditions));

    const items = [];
    const summary: Record<string, number> = { total: 0, fuzzy: 0, internalized: 0, blank: 0 };

    for (const row of rows) {
      const nodes = Array.isArray(row.kbNodes) ? row.kbNodes : [];
      for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
        const node = nodes[nodeIndex];
        if (!node || typeof node !== 'object') continue;
        /* Placeholder nodes — a bare name with no definition, evidence,
           links, notes or scores — are not knowledge. They surface nowhere;
           the next update_knowledge_map write prunes them from storage. */
        if (!hasKnowledgeSubstance(node)) continue;
        /* Forward tolerance: unknown status strings round-trip verbatim so a
           newer writer's vocabulary survives older readers (the PATCH write
           path preserves them too). Only missing/non-string statuses fall
           back to blank; the summary buckets below count only the known
           three, while total covers every node. */
        const nodeStatus = typeof node.status === 'string' ? node.status : 'blank';
        const nodeName =
          typeof node.name === 'string'
            ? node.name
            : typeof node.nodeName === 'string'
              ? node.nodeName
              : null;
        const entry = {
          nodeName,
          status: nodeStatus,
          sessionId: row.id,
          sessionTitle: row.title || null,
          evidenceMessageId: knowledgeEvidenceMessageId(node, req.userId!, row.id),
          nodeIndex,
          questions: typeof node.questions === 'number' ? node.questions : 0,
          verifiedCount: typeof node.verifiedCount === 'number' ? node.verifiedCount : 0,
          confidenceScore:
            typeof node.confidence_score === 'number'
              ? Math.max(0, Math.min(5, node.confidence_score))
              : 0,
          definition: typeof node.definition === 'string' ? node.definition : null,
          lastEvidence: typeof node.lastEvidence === 'string' ? node.lastEvidence : null,
          lastAssessedAt: typeof node.lastAssessedAt === 'string' ? node.lastAssessedAt : null,
          recallGrade: typeof node.recall_grade === 'number' ? node.recall_grade : null,
          lastReviewedAt: typeof node.last_reviewed_at === 'string' ? node.last_reviewed_at : null,
          links: Array.isArray(node.links)
            ? node.links.slice(0, 24).flatMap((link: unknown) => {
                if (!link || typeof link !== 'object') return [];
                const value = link as Record<string, unknown>;
                if (typeof value.target !== 'string' || typeof value.why !== 'string') return [];
                return [
                  {
                    target: value.target.slice(0, 180),
                    relation: typeof value.relation === 'string' ? value.relation.slice(0, 80) : '',
                    why: value.why.slice(0, 500),
                  },
                ];
              })
            : [],
          systemNote: typeof node.system_note === 'string' ? node.system_note : null,
          userNote: typeof node.user_note === 'string' ? node.user_note : null,
          history: Array.isArray(node.history) ? node.history.slice(-30) : [],
        };
        summary.total += 1;
        if (summary[nodeStatus] !== undefined) summary[nodeStatus] += 1;
        if (status && nodeStatus !== String(status)) continue;
        items.push(entry);
      }
    }

    return res.json({ items, summary });
  } catch (err) {
    next(err);
  }
});

/* ─── Update one knowledge node in its owning tutor session ─── */
router.patch('/node', async (req, res, next) => {
  try {
    const parsed = UpdateKnowledgeNodeSchema.parse(req.body);
    const result = await getDb().transaction(async (tx) => {
      const [session] = await tx
        .select({
          id: sessions.id,
          title: sessions.title,
          kbNodes: sessions.kbNodes,
        })
        .from(sessions)
        .where(and(eq(sessions.id, parsed.sessionId), eq(sessions.userId, req.userId!)))
        .for('update')
        .limit(1);

      if (!session) throw new BadRequest('Session not found');
      const nodes = Array.isArray(session.kbNodes) ? session.kbNodes.slice() : [];
      if (parsed.nodeIndex >= nodes.length)
        throw new BadRequest('Knowledge node index is out of range');
      const current = nodes[parsed.nodeIndex];
      if (!current || typeof current !== 'object')
        throw new BadRequest('Knowledge node is invalid');

      const updated = { ...current } as Record<string, unknown>;
      const name = updated.name ?? updated.nodeName;
      if (parsed.expectedName !== undefined && name !== parsed.expectedName) {
        throw new Conflict('Knowledge node changed; reload the deck');
      }
      if (parsed.recordReview) {
        if (typeof name !== 'string' || !name.trim() || name.length > 180) {
          throw new BadRequest('A named concept is required');
        }
        const grade = parsed.recallGrade ?? parsed.confidenceScore ?? updated.confidence_score;
        if (typeof grade !== 'number' || !Number.isInteger(grade) || grade < 0 || grade > 5) {
          throw new BadRequest('A recall grade from 0 to 5 is required');
        }
        const stamp = await recordRecall(
          tx,
          session.id,
          name,
          updated,
          grade,
          parsed.attemptId,
          parsed.previousReview,
        );
        if (!stamp) return { replayed: true };
        updated.last_reviewed_at = stamp;
        updated.recall_grade = grade;
      }
      if (parsed.confidenceScore !== undefined) updated.confidence_score = parsed.confidenceScore;
      if (parsed.userNote !== undefined) updated.user_note = parsed.userNote;
      nodes[parsed.nodeIndex] = updated;

      await tx
        .update(sessions)
        .set({ kbNodes: nodes, updatedAt: new Date() })
        .where(and(eq(sessions.id, parsed.sessionId), eq(sessions.userId, req.userId!)));

      return {
        nodeName:
          typeof updated.name === 'string'
            ? updated.name
            : typeof updated.nodeName === 'string'
              ? updated.nodeName
              : null,
        status: typeof updated.status === 'string' ? updated.status : 'blank',
        sessionId: session.id,
        sessionTitle: session.title || null,
        recallGrade: typeof updated.recall_grade === 'number' ? updated.recall_grade : null,
        nodeIndex: parsed.nodeIndex,
        questions: typeof updated.questions === 'number' ? updated.questions : 0,
        verifiedCount: typeof updated.verifiedCount === 'number' ? updated.verifiedCount : 0,
        confidenceScore:
          typeof updated.confidence_score === 'number' ? updated.confidence_score : 0,
        systemNote: typeof updated.system_note === 'string' ? updated.system_note : null,
        userNote: typeof updated.user_note === 'string' ? updated.user_note : null,
        lastReviewedAt:
          typeof updated.last_reviewed_at === 'string' ? updated.last_reviewed_at : null,
        history: Array.isArray(updated.history) ? updated.history.slice(-30) : [],
      };
    });
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
