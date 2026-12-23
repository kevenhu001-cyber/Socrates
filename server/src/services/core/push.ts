/* web-push v4 is ESM-only with named exports (no default): a default import
   typechecks against @types/web-push but throws at production startup
   under Node's ESM loader, which tsx-based tests do not reproduce. */
import { sendNotification, setVapidDetails } from 'web-push';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { notificationTokens, users } from '../../db/schema/index.js';

/* Web Push delivery for browser subscriptions.
 *
 * Delivery is configured entirely by environment: without
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY the feature is off and every send
 * is a no-op (the browser side hides its subscribe affordance when the
 * public-key endpoint reports null). Generate a pair once per deployment
 * with `npx web-push generate-vapid-keys`.
 *
 * Stored tokens for platform 'web' are the JSON-serialized
 * PushSubscription ({endpoint, keys:{p256dh,auth}}); other platforms keep
 * their native token format and are skipped here. */

export interface PushPayload {
  title: string;
  body?: string;
  url?: string;
}

let configured = false;

function vapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@topodrive.top',
  };
}

export function pushPublicKey(): string | null {
  return vapidConfig()?.publicKey ?? null;
}

function ensureConfigured(): boolean {
  const config = vapidConfig();
  if (!config) return false;
  if (!configured) {
    setVapidDetails(config.subject, config.publicKey, config.privateKey);
    configured = true;
  }
  return true;
}

interface StoredSubscription {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
}

function parseSubscription(
  token: string,
): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  try {
    const parsed = JSON.parse(token) as StoredSubscription;
    if (typeof parsed.endpoint !== 'string') return null;
    if (typeof parsed.keys?.p256dh !== 'string' || typeof parsed.keys?.auth !== 'string')
      return null;
    return {
      endpoint: parsed.endpoint,
      keys: { p256dh: parsed.keys.p256dh, auth: parsed.keys.auth },
    };
  } catch {
    return null;
  }
}

/** Best-effort fan-out to every web subscription the user registered.
 *  Expired subscriptions (404/410 from the push service) are pruned so a
 *  dead browser does not accumulate rows forever. Never throws: callers
 *  run this after the durable result is already committed. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<void> {
  if (!ensureConfigured()) return;
  const db = getDb();
  /* Token deletion used to be the only enforcement of the notifications
     preference, which made delivery depend on every toggle race playing out
     in the right order. The preference is the invariant: a user who turned
     notifications off gets no pushes, whatever rows exist. */
  const [user] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  const prefs = (user?.preferences ?? {}) as { notifications?: unknown };
  if (prefs.notifications === false) return;
  const rows = await db
    .select()
    .from(notificationTokens)
    .where(eq(notificationTokens.userId, userId));
  const webRows = rows.filter((row) => row.platform === 'web');
  if (!webRows.length) return;
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body ?? '',
    url: payload.url ?? '/',
  });
  await Promise.allSettled(
    webRows.map(async (row) => {
      const subscription = parseSubscription(row.token);
      if (!subscription) return;
      try {
        await sendNotification(subscription, body);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await db.delete(notificationTokens).where(eq(notificationTokens.id, row.id));
        }
      }
    }),
  );
}
