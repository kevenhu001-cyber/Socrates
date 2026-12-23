import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/index.js';
import { notificationTokens } from '../../db/schema/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { BadRequest } from '../../lib/errors.js';
import { pushPublicKey } from '../../services/core/push.js';

/*
 * Previous gap: POST /api/notifications/register accepted `req.body.token` and
 * `req.body.platform` as raw user input with no validation. That let clients
 * submit oversized blobs, type-confused objects (PG would coerce arrays to
 * "[object Array]" in TEXT columns), or arbitrary string payloads into a
 * column whose downstream consumers trust the shape. The zod schema below
 * is the validation boundary; `strict()` rejects unknown keys so we never
 * silently accept a renamed/extra field that future code might assume is
 * safe. The DB NOT NULL constraints on (token, platform) are the source
 * of truth for required fields; zod mirrors them.
 */
const NotificationRegisterSchema = z
  .object({
    token: z.string().min(10).max(4096),
    platform: z.enum(['web', 'ios', 'android']),
  })
  .strict();

const router = Router();
router.use(requireAuth);

/* GET /api/notifications/public-key — VAPID public key for browser push
 * subscription, or null when push delivery is not configured. */
router.get('/public-key', (_req, res) => {
  return res.json({ publicKey: pushPublicKey() });
});

/* POST /api/notifications/register */
router.post('/register', async (req, res, next) => {
  try {
    const parsed = NotificationRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new BadRequest(
        'Invalid notification payload: ' + (parsed.error.issues[0]?.message || 'validation failed'),
      );
    }
    const { token, platform } = parsed.data;
    const { deviceId, channels } = req.body;
    const db = getDb();
    /* Re-registration is the self-heal path after sign-out or a cleared
       browser profile: the same endpoint must not accumulate duplicate rows,
       or every push would fan out to it once per row. */
    const [existing] = await db
      .select()
      .from(notificationTokens)
      .where(and(eq(notificationTokens.userId, req.userId!), eq(notificationTokens.token, token)))
      .limit(1);
    if (existing) return res.status(200).json(existing);
    const [n] = await db
      .insert(notificationTokens)
      .values({
        userId: req.userId!,
        platform,
        token,
        deviceId,
        channels: channels || [],
      })
      .returning();
    return res.status(201).json(n);
  } catch (err) {
    next(err);
  }
});

/* DELETE /api/notifications/unregister — with an optional `{token}` body the
   deletion is scoped to that one subscription (sign-out on a shared browser
   must not receive the account's pushes any more, but the user's other
   devices keep theirs); without it every subscription of the user is removed
   (the settings toggle). */
const NotificationUnregisterSchema = z
  .object({ token: z.string().min(10).max(4096).optional() })
  .strict();

router.delete('/unregister', async (req, res, next) => {
  try {
    const parsed = NotificationUnregisterSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new BadRequest(
        'Invalid notification payload: ' + (parsed.error.issues[0]?.message || 'validation failed'),
      );
    }
    const db = getDb();
    await db
      .delete(notificationTokens)
      .where(
        parsed.data.token
          ? and(eq(notificationTokens.userId, req.userId!), eq(notificationTokens.token, parsed.data.token))
          : eq(notificationTokens.userId, req.userId!),
      );
    return res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
