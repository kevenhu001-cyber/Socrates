import { Router } from 'express';
import { eq, and, gt, or } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/index.js';
import { messages, feedback, sessions } from '../../db/schema/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { writeLimiter } from '../../middleware/rateLimit.js';
import { NotFound, BadRequest } from '../../lib/errors.js';
import { isUuid } from '../../lib/validate.js';
import { sanitizeStoredHtml, sanitizePlainText } from '../../lib/sanitize.js';
import { invalidateForMessage, ttsTextHash } from '../../services/embeddings/ttsStore.js';

/* mirrors the per-message `attachments` shape
 * defined in routes/sessions.js (SessionPayloadSchema → messages[].attachments).
 * The POST/PUT session-save path was already Zod-validated upstream,
 * but the PATCH /api/messages/:id path previously trusted the client
 * blindly: any object array passed `if (Array.isArray(attachments))`
 * and was `slice(0, 20)`'d before being written to the messages.attachments
 * JSONB column. That meant a forged PATCH could persist Date objects,
 * circular refs, or arbitrary-sized strings, bloating the row and
 * breaking downstream renderers. Re-using the exact same schema here
 * keeps the two write paths in lockstep. */
const attachmentSchema = z.object({
  id: z.string().max(100),
  /* the frontend classifies attachments as
     image | text | document (attachments.js#classify); 'pdf' survives only
     in legacy rows. The old enum rejected every 'document' attachment on
     the PATCH path even though the session-save path accepted it. */
  kind: z.enum(['image', 'text', 'document', 'pdf', 'file']),
  docKind: z.string().max(20).optional(),
  name: z.string().max(500),
  mime: z.string().max(200),
  /* Durable files-table reference (POST /api/files). The model re-reads
     the attachment through read_attachment; the UI resolves it against
     /api/files/:id/raw. */
  fileId: z.string().max(100).optional(),
  dataUrl: z.string().max(2_000_000).optional(),
  text: z.string().max(500_000).optional(),
  truncated: z.boolean().optional(),
  error: z.string().max(300).optional(),
  size: z
    .number()
    .int()
    .nonnegative()
    .max(50 * 1024 * 1024),
});
const attachmentsSchema = z.array(attachmentSchema).max(20);

/* UUID format guard — the messages.id column is a Postgres uuid type. The
 * SPA also has stable client ids such as `msg-...`; those are resolved by
 * findOwnedMessage below when scoped with the current session id. */

const router = Router();
router.use(requireAuth);

/* Resolve both canonical database UUIDs and the SPA's stable clientId. The
 * latter is needed during the first page lifetime, before a session reload
 * has returned the database-generated message id. Client ids are only
 * accepted together with the owning session id, then ownership is checked
 * exactly as it is for UUIDs. */
async function findOwnedMessage(
  db: ReturnType<typeof getDb>,
  rawId: string | string[],
  userId: string,
  sessionId?: unknown,
) {
  /* `:id` in Express route paths is a single segment so it cannot
   * legitimately be an array; reject ambiguous values early so the
   * downstream drizzle `eq()` calls see a plain string. */
  const id = typeof rawId === 'string' ? rawId : '';
  let msg;
  if (isUuid(id)) {
    [msg] = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  }
  /* Client-generated ids can also be UUID-shaped. When the id was not found
     as a database row id, retry as a session-scoped clientId before giving up. */
  if (!msg) {
    if (!isUuid(sessionId)) {
      if (isUuid(id)) throw new NotFound('Message not found');
      throw new BadRequest('Invalid message id');
    }
    [msg] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.sessionId, sessionId), eq(messages.clientId, id)))
      .limit(1);
  }
  if (!msg) throw new NotFound('Message not found');

  const [sess] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, msg.sessionId), eq(sessions.userId, userId)))
    .limit(1);
  if (!sess) throw new NotFound('Message not found');
  return { msg, sess };
}

/* PATCH /api/messages/:id — edit a user message and optionally rewind.
 *
 * The route only persists the edit (and drops the rows after it when
 * `discardFollowing` is set). Regenerating an answer is a chat turn, so it
 * goes through POST /api/chat/stream like every other turn: the model gets
 * the tool loop, the context-window budget and durable-turn recovery. An
 * SSE reply from this route was a second, tool-less path that replayed
 * stored HTML and skipped both, and no client used it.
 */
router.patch('/:id', writeLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const { content, discardFollowing, attachments } = req.body;
    if (!content) throw new BadRequest('content is required');

    const { msg } = await findOwnedMessage(db, req.params.id, req.userId!, req.query.sessionId);

    /* SECURITY: sanitise both the rendered content (HTML) and the
     * rawText (plain markdown source). The browser normally runs
     * DOMPurify before send, but defence-in-depth: a misconfigured
     * client / extension / replay tool shouldn't be able to inject
     * raw <script> / onload= handlers into a stored message that
     * another browser will then render. */
    const safeContent = sanitizeStoredHtml(content);
    const safeRaw = sanitizePlainText(content);
    /* the cached read-aloud audio is keyed by the
       sha256 of the trimmed text the read-aloud path feeds to
       /api/tts. After the sanitized plain text is known, drop every
       tts_results row whose hash no longer matches — same-shape edits
       (attachment-only, metadata-only) keep their cached audio. The
       helper swallows ownership / DB errors so a stale row at worst
       triggers one re-synthesize on the next read-aloud, never an
       HTTP error here. */
    try {
      await invalidateForMessage(msg.id, ttsTextHash(safeRaw));
    } catch (err) {
      console.warn('[messages] tts invalidation failed:', (err as Error).message);
    }
    /* when the client explicitly sends `attachments`,
     * overwrite the stored array; otherwise keep the existing one so
     * a plain text-edit doesn't drop the thumbnails. We cap to 20 and
     * require the same shape SessionPayloadSchema enforces. The empty-
     * array branch (`attachments = []`) is still an explicit "clear
     * all attachments" — safeParse accepts an empty array and writes
     * it through, so that path remains correct. */
    const updateSet: Record<string, unknown> = {
      content: safeContent,
      rawText: safeRaw,
      editedAt: new Date(),
    };
    if (Array.isArray(attachments)) {
      const parsed = attachmentsSchema.safeParse(attachments);
      if (!parsed.success) {
        throw new BadRequest(
          'Invalid attachments: ' + (parsed.error.issues[0]?.message || 'validation failed'),
        );
      }
      updateSet.attachments = parsed.data;
    }
    await db.update(messages).set(updateSet).where(eq(messages.id, msg.id));

    /* when the client passes `discardFollowing`, drop every row authored
     * after the edited user turn so the next reload does not surface a
     * stale tail. The client replays the turn through /api/chat/stream;
     * without this cleanup the server would keep the old reply around
     * forever. */
    if (discardFollowing) {
      /* Editing/regenerating a user turn rewinds the conversation to that
       * exact point. Delete every later row — assistant, user, system or
       * tool — rather than only assistant replies. Otherwise a mid-thread
       * edit appears correct until reload, when stale later user turns
       * re-enter the history and fork the conversation behind the UI.
       *
       * One statement, not one DELETE per row. The old loop read every id in
       * the session and round-tripped once per later message, so rewinding a
       * long conversation paid O(n) database latency for O(1) work. The
       * `(createdAt, id)` tuple matches the old ORDER BY exactly, including
       * the tie-break for messages stored in the same millisecond. */
      await db
        .delete(messages)
        .where(
          and(
            eq(messages.sessionId, msg.sessionId),
            or(
              gt(messages.createdAt, msg.createdAt),
              and(eq(messages.createdAt, msg.createdAt), gt(messages.id, msg.id)),
            ),
          ),
        );
    }

    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* DELETE /api/messages/:id */
router.delete('/:id', async (req, res, next) => {
  try {
    const db = getDb();
    const { msg } = await findOwnedMessage(db, req.params.id, req.userId!, req.query.sessionId);

    await db.delete(messages).where(eq(messages.id, msg.id));
    return res.status(204).end();
  } catch (err) {
    next(err);
  }
});

/* PUT /api/messages/:id/feedback */
router.put('/:id/feedback', async (req, res, next) => {
  try {
    const { rating, reason, categories } = req.body;
    if (!['up', 'down', 'none'].includes(rating))
      throw new BadRequest('rating must be up/down/none');
    const db = getDb();
    /* Verify the message exists AND belongs to the caller's session before
       inserting feedback. This also resolves clientId-based SPA actions. */
    const { msg } = await findOwnedMessage(db, req.params.id, req.userId!, req.query.sessionId);

    await db
      .insert(feedback)
      .values({
        messageId: msg.id,
        rating,
        reason: reason || null,
        categories: categories || null,
      })
      .onConflictDoUpdate({
        target: feedback.messageId,
        set: { rating, reason: reason || null, categories: categories || null },
      });

    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
