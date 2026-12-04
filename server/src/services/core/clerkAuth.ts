import { createClerkClient, verifyToken } from '@clerk/backend';
import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { users } from '../../db/schema/index.js';
import { Conflict, Forbidden, NotFound, Unauthorized } from '../../lib/errors.js';
import { hashPassword } from '../../lib/crypto.js';
import { createBrowserSession, publicUser } from './auth.js';

// A staged browser bridge, not a replacement for scoped mobile/agent tokens.
// Keep the legacy session short during the pilot; Clerk remains the identity
// issuer. The old password system remains available until the migration cutover.
export const CLERK_BRIDGE_TTL_MS = 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function exchangeClerkSession(token: unknown, origin: string | undefined) {
  const secretKey = process.env.CLERK_SECRET_KEY;
  const issuer = process.env.CLERK_ISSUER;
  const allowed = (process.env.CLERK_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.CLERK_AUTH_ENABLED !== 'true' || !secretKey || !issuer || !allowed.length) {
    throw new NotFound('Clerk authentication is not enabled');
  }
  if (!origin || !allowed.includes(origin) || typeof token !== 'string' || token.length > 8192) {
    throw new Unauthorized('Invalid Clerk sign-in request');
  }

  let claims;
  try {
    claims = await verifyToken(token, { secretKey, issuer, authorizedParties: allowed });
  } catch {
    throw new Unauthorized('Invalid or expired Clerk session');
  }
  if (!claims.sub || !claims.sid || claims.azp !== origin) {
    throw new Unauthorized('Invalid Clerk session');
  }
  const client = createClerkClient({ secretKey });
  const session = await client.sessions.getSession(claims.sid);
  if (session.status !== 'active' || session.userId !== claims.sub) {
    throw new Unauthorized('Clerk session is not active');
  }
  const profile = await client.users.getUser(claims.sub);
  const primary = profile.emailAddresses.find(
    (address) => address.id === profile.primaryEmailAddressId,
  );
  if (primary?.verification?.status !== 'verified') {
    throw new Forbidden('CLERK_EMAIL_UNVERIFIED', 'Verify your primary email in Clerk first');
  }
  const email = primary.emailAddress.trim().toLowerCase();
  const db = getDb();
  const [linked] = await db.select().from(users).where(eq(users.clerkUserId, profile.id)).limit(1);
  let user = linked;
  if (!user && profile.externalId) {
    // Only a trusted server-side migration may set externalId to a Socrates
    // UUID. Never attach an existing account merely because its email matches.
    if (!UUID_RE.test(profile.externalId)) throw new Conflict('Invalid migrated account identity');
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.id, profile.externalId))
      .limit(1);
    if (
      !existing ||
      existing.isGuest ||
      !existing.verifiedAt ||
      existing.email.toLowerCase() !== email
    ) {
      throw new Conflict('Existing account requires migration review');
    }
    if (existing.clerkUserId && existing.clerkUserId !== profile.id) {
      throw new Conflict('This account is already linked to another identity');
    }
    const [updated] = await db
      .update(users)
      .set({ clerkUserId: profile.id })
      .where(and(eq(users.id, existing.id), isNull(users.clerkUserId)))
      .returning();
    user = updated;
    if (!user) {
      [user] = await db.select().from(users).where(eq(users.clerkUserId, profile.id)).limit(1);
    }
  } else if (!user) {
    // A random, unknown password keeps the old login route from accepting a
    // fabricated password for provisioned Clerk accounts.
    const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
    const [created] = await db
      .insert(users)
      .values({
        email,
        clerkUserId: profile.id,
        displayName: [profile.firstName, profile.lastName].filter(Boolean).join(' ') || null,
        verifiedAt: new Date(),
        passwordHash,
      })
      .onConflictDoNothing()
      .returning();
    user = created;
    if (!user) {
      [user] = await db.select().from(users).where(eq(users.clerkUserId, profile.id)).limit(1);
    }
  }
  if (!user || user.isGuest || user.email.toLowerCase() !== email) {
    throw new Conflict('Account already exists or email changed; complete account migration first');
  }
  const sid = await createBrowserSession(user.id, CLERK_BRIDGE_TTL_MS);
  return { sid, user: publicUser(user) };
}
