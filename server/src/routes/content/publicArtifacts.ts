import { Router } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { artifacts } from '../../db/schema/index.js';

const router = Router();

type ArtifactRow = typeof artifacts.$inferSelect;

/** The public projection. Owner and session identifiers never leave the
 * server; the token is the only credential the reader holds. */
export function publicArtifactView(row: ArtifactRow | null | undefined) {
  if (!row) return null;
  if (row.visibility !== 'public' && row.visibility !== 'unlisted') return null;
  return {
    kind: 'artifact' as const,
    id: row.id,
    type: row.type,
    title: row.title,
    source: row.source,
    language: row.language,
    version: row.version,
    visibility: row.visibility,
    updatedAt: row.updatedAt,
  };
}

/* GET /api/public/artifacts/:token — read a shared artifact by its token.
 *
 * A private row is reported exactly like a missing one: the token is the
 * credential, and the owner's library must not be enumerable from `/a/`. */
router.get('/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token || '');
    if (!token || token.length > 200) {
      return res.status(404).json({ code: 'NOT_FOUND', message: 'Artifact not found' });
    }
    const [row] = await getDb()
      .select()
      .from(artifacts)
      .where(and(
        eq(artifacts.shareToken, token),
        inArray(artifacts.visibility, ['public', 'unlisted']),
      ))
      .limit(1);
    const view = publicArtifactView(row);
    if (!view) {
      return res.status(404).json({ code: 'NOT_FOUND', message: 'Artifact not found' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json(view);
  } catch (error) {
    next(error);
  }
});

export default router;
