import { Router } from 'express';
import { eq, and } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { artifacts, files } from '../../db/schema/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { NotFound } from '../../lib/errors.js';
import { displayFileName } from '../../lib/fileName.js';

const router = Router();
router.use(requireAuth);

/* GET /api/studio/resolve/:id — one-shot resolution for the studio shell.
 * Studio documents come from two families: JSON artifacts (checklists,
 * markdown, legacy writing/slides) and real Office files (.docx/.pptx) in
 * the files table. Resolving both server-side keeps an expected 404 out of
 * the browser console on every studio open — the client used to probe the
 * artifacts endpoint first and fall through to files. Artifacts win on id
 * collision, matching the previous client behavior. */
router.get('/resolve/:id', async (req, res, next) => {
  try {
    const db = getDb();
    const [artifact] = await db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.id, req.params.id), eq(artifacts.userId, req.userId!)))
      .limit(1);
    if (artifact) return res.json({ kind: 'artifact', artifact });
    const [file] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, req.params.id), eq(files.userId, req.userId!)))
      .limit(1);
    if (file)
      return res.json({ kind: 'file', file: { ...file, name: displayFileName(file.name) } });
    throw new NotFound('Studio document not found');
  } catch (err) {
    next(err);
  }
});

export default router;
