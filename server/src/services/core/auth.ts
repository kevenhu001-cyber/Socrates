import { eq, and, or, not, gte, ne, sql, inArray, isNull, isNotNull, desc } from 'drizzle-orm';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '../../db/index.js';
import {
  users,
  authSessions,
  verificationTokens,
  pendingRegistrations,
  files,
  loginFailures,
  userIdentities,
  webauthnCredentials,
  userTotp,
} from '../../db/schema/index.js';
import type { User } from '../../types/http.js';
import {
  hashPassword,
  comparePassword,
  generateSessionToken,
  generateShortToken,
  generateLoginCode,
  sha256Hex,
} from '../../lib/crypto.js';
import { BadRequest, Unauthorized, Forbidden, NotFound, Conflict } from '../../lib/errors.js';
import { invalidateAuthCache, invalidateAuthCacheForUser } from '../../lib/authCache.js';
import { sanitizeLogValue } from '../../lib/logRedaction.js';
import { isEmail } from '../../lib/validate.js';
import { assertPasswordNotBreached } from './pwnedPasswords.js';
import { issueMfaToken, totpStatus } from './mfa.js';
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendLoginCode,
  sendDuplicateRegistrationEmail,
} from './email.js';
import { checkLockout, recordFailure, recordSuccess } from './loginLockout.js';

/**
 * Mask an email for log output — enough context to correlate log
 * lines (so `alice@foo` and `alice@bar` look distinct) without
 * leaking the raw address into shared log destinations.
 */
function maskEmail(e: string): string {
  if (typeof e !== 'string' || !e) return '';
  const at = e.indexOf('@');
  if (at < 0) return e.slice(0, 1) + '***';
  if (at <= 1) return '***' + e.slice(at);
  return e[0] + '***' + e.slice(at);
}

const SESSION_TTL_DAYS = 30;
/* ADR 0029 browser session model: the sid cookie is a short-lived access
 * credential (7 days) and `socrates_rt` is a rotating refresh credential
 * whose absolute lifetime is fixed at login (90 days). Rotations copy the
 * consumed row's expiresAt so refresh can never extend the family's
 * absolute window. Mobile access/refresh TTLs are unchanged. */
const BROWSER_ACCESS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BROWSER_REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MOBILE_ACCESS_TTL_MS = 15 * 60 * 1000;
const MOBILE_REFRESH_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
const VERIFY_TTL_HOURS = 24;
const RESET_TTL_HOURS = 1;
const CODE_TTL_MINUTES = 10;
const MOBILE_OAUTH_EXCHANGE_TTL_HOURS = 5 / 60;
/* last_seen_at is display metadata for the session list — throttled so a
 * busy client cannot turn every authenticated request into a write. */
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

export type MobileTokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
};

type BuiltMobileTokenPair = MobileTokenPair & {
  pairId: string;
  accessExpiresAt: Date;
  refreshExpiresAtDate: Date;
};

/* Minimum password length — must match the front-end gate
 * (index.html:8065/8243) and the input minlength="8" attribute. */
const MIN_PASSWORD_LENGTH = 8;

/* M1 audit fix.
 * bcrypt's algorithm silently TRUNCATES the plaintext at 72 BYTES
 * (not 72 characters — UTF-8 multi-byte chars count as multiple).
 * A 1000-char password "aaaa…aX" and a 73-char password "aaaa…aX"
 * produce the SAME hash, so an attacker who knows a victim's long
 * password could send any 72-byte prefix of it and authenticate.
 *
 * Reject anything longer than MAX_PASSWORD_LENGTH (64 chars) at
 * every entry point so the input is guaranteed to fit in 72 bytes
 * even with conservative UTF-8. The 64-char ceiling is also the
 * practical upper bound for human-memorable passwords; beyond that
 * we are almost certainly looking at a paste/programmatic input
 * that's better off hashed with argon2/scrypt server-side. */
const MAX_PASSWORD_LENGTH = 64;

/* ──────────────────────────────────────────────
   Helpers
   ────────────────────────────────────────────── */

/* A mobile token has a public, non-secret pair id plus a 256-bit random
 * secret.  The pair id lets refresh/logout revoke the matching short-lived
 * access credential without making access and refresh interchangeable. */
const MOBILE_TOKEN_RE = /^(ma|mr)\.([a-f0-9]{32})\.([a-f0-9]{64})$/;

function mobileTokenParts(token: unknown) {
  if (typeof token !== 'string') return null;
  const match = MOBILE_TOKEN_RE.exec(token);
  return match ? { kind: match[1], pairId: match[2] } : null;
}

export function isMobileAccessToken(token: unknown): token is string {
  return mobileTokenParts(token)?.kind === 'ma';
}

export function isMobileRefreshToken(token: unknown): token is string {
  return mobileTokenParts(token)?.kind === 'mr';
}

export function mobileTokenPairId(token: unknown): string | null {
  return mobileTokenParts(token)?.pairId ?? null;
}

/** Pure token builder kept separate from persistence for contract tests. */
export function buildMobileTokenPair(now = Date.now()): BuiltMobileTokenPair {
  /* Keep this component hex-only because it is also used as a SQL LIKE
   * prefix during rotation/revocation; unlike base64url it has no LIKE
   * wildcard characters. */
  const pairId = crypto.randomBytes(16).toString('hex');
  const accessExpiresAt = new Date(now + MOBILE_ACCESS_TTL_MS);
  const refreshExpiresAtDate = new Date(now + MOBILE_REFRESH_TTL_MS);
  return {
    pairId,
    accessToken: `ma.${pairId}.${generateSessionToken()}`,
    refreshToken: `mr.${pairId}.${generateSessionToken()}`,
    expiresAt: accessExpiresAt.toISOString(),
    refreshExpiresAt: refreshExpiresAtDate.toISOString(),
    accessExpiresAt,
    refreshExpiresAtDate,
  };
}

/**
 * Public user shape returned by /login, /verify, /login-with-code, and
 * /guest. The front-end uses this object as a fallback when /me fails
 * (e.g. cookie race after a fresh login), so it MUST include every
 * field the UI relies on — verifiedAt, plan, preferences, etc. Keeping
 * it in one place ensures the four login-shaped endpoints stay in sync
 * and we never accidentally regress to the "verified status shows No"
 * bug because /me was unreachable.
 */
export function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    tier: user.tier,
    plan: user.plan ?? null,
    isGuest: !!user.isGuest,
    verifiedAt: user.verifiedAt,
    createdAt: user.createdAt,
    customInstructions: user.customInstructions,
    preferences: user.preferences ?? {},
    defaultModel: user.defaultModel,
  };
}

/* ── Credential storage forms (ADR 0029) ──────────────────────────
 *
 * New auth_sessions / verification_tokens / pending_registrations rows
 * store sha256Hex(rawCredential) in the token column. Rows written before
 * the migration still hold the plaintext credential. Every lookup must
 * therefore try BOTH forms; they can never collide in practice because a
 * match requires either the exact legacy secret or its SHA-256 preimage.
 * The `nh.` native-handoff rows are the documented plaintext exception —
 * routes/auth/auth.ts reconstructs the composite token in SQL. */
export function storedTokenCandidates(rawCredential: string): string[] {
  const hashed = sha256Hex(rawCredential);
  return hashed === rawCredential ? [hashed] : [hashed, rawCredential];
}

/** Throttled last_seen_at bump for session-management display. Fire and
 * forget — auth must never fail because a metadata write did. */
export function touchSessionLastSeen(
  tokenCandidates: string[],
  lastSeenAt: Date | null | undefined,
) {
  if (lastSeenAt && Date.now() - lastSeenAt.getTime() < LAST_SEEN_THROTTLE_MS) return;
  const db = getDb();
  void db
    .update(authSessions)
    .set({ lastSeenAt: new Date() })
    .where(inArray(authSessions.token, tokenCandidates))
    .catch(() => {});
}

export type BrowserSessionMeta = {
  userAgent?: string | null;
  ip?: string | null;
};

export type IssuedBrowserSession = {
  /** Raw sid — goes into the sid cookie, never stored. */
  sid: string;
  /** Raw rt.* refresh credential — goes into the socrates_rt cookie. */
  refreshToken: string;
  familyId: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
};

/** Mint a browser login: a 7-day sid access row plus a 90-day absolute
 * refresh row sharing one family_id. The refresh endpoint rotates both
 * credentials inside the family; reuse of a consumed refresh token
 * revokes every row in it. Exported for the one-time mobile WebView
 * hand-off which converts a capability into this same session shape. */
export async function createBrowserSession(
  userId: string,
  meta: BrowserSessionMeta = {},
): Promise<IssuedBrowserSession> {
  const db = getDb();
  // Opportunistic cleanup — drop any expired sessions for this user
  // so the table doesn't grow unbounded.
  await db
    .delete(authSessions)
    .where(and(eq(authSessions.userId, userId), sql`${authSessions.expiresAt} < NOW()`));

  const sid = generateSessionToken();
  const refreshToken = `rt.${generateSessionToken()}`;
  const familyId = crypto.randomUUID();
  const accessExpiresAt = new Date(Date.now() + BROWSER_ACCESS_TTL_MS);
  const refreshExpiresAt = new Date(Date.now() + BROWSER_REFRESH_TTL_MS);
  const now = new Date();
  await db.insert(authSessions).values([
    {
      token: sha256Hex(sid),
      userId,
      kind: 'browser_access',
      familyId,
      userAgent: meta.userAgent ?? null,
      ip: meta.ip ?? null,
      lastSeenAt: now,
      expiresAt: accessExpiresAt,
    },
    {
      token: sha256Hex(refreshToken),
      userId,
      kind: 'browser_refresh',
      familyId,
      expiresAt: refreshExpiresAt,
    },
  ]);
  return { sid, refreshToken, familyId, accessExpiresAt, refreshExpiresAt };
}

/** Rotate a browser refresh credential exactly once.
 *
 * The consume is an atomic UPDATE ... WHERE consumed_at IS NULL keyed on
 * the row id, so two concurrent refreshes cannot both mint successors —
 * the loser gets a plain 401 and the winner's fresh cookies take over
 * (the cookie jar is shared across tabs, so no client retry is needed).
 *
 * Reuse detection: presenting an already-consumed refresh token means the
 * credential leaked — but ONLY when the consumption is older than
 * REUSE_GRACE_MS. Inside the grace window a concurrent loser gets a 401
 * without revoking; outside it the whole family is deleted so thief and
 * victim must both sign in again. */
const REUSE_GRACE_MS = 30 * 1000;

export async function refreshBrowserSession(
  refreshToken: unknown,
  meta: BrowserSessionMeta = {},
): Promise<IssuedBrowserSession> {
  if (typeof refreshToken !== 'string' || !refreshToken.startsWith('rt.')) {
    throw new Unauthorized('Invalid refresh token');
  }
  const db = getDb();
  const candidates = storedTokenCandidates(refreshToken);
  const now = new Date();

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: authSessions.id,
        userId: authSessions.userId,
        familyId: authSessions.familyId,
        expiresAt: authSessions.expiresAt,
        consumedAt: authSessions.consumedAt,
      })
      .from(authSessions)
      .where(
        and(
          inArray(authSessions.token, candidates),
          eq(authSessions.kind, 'browser_refresh'),
        ),
      )
      .limit(1);

    if (!row || !row.familyId) throw new Unauthorized('Invalid refresh token');

    if (row.consumedAt) {
      const replayed = now.getTime() - row.consumedAt.getTime() > REUSE_GRACE_MS;
      if (replayed) {
        await tx
          .delete(authSessions)
          .where(eq(authSessions.familyId, row.familyId));
        invalidateAuthCacheForUser(row.userId);
      }
      throw new Unauthorized('Invalid refresh token');
    }
    if (row.expiresAt.getTime() <= now.getTime()) {
      throw new Unauthorized('Invalid refresh token');
    }

    const [consumed] = await tx
      .update(authSessions)
      .set({ consumedAt: now })
      .where(and(eq(authSessions.id, row.id), isNull(authSessions.consumedAt)))
      .returning({ userId: authSessions.userId, familyId: authSessions.familyId, expiresAt: authSessions.expiresAt });
    if (!consumed || !consumed.familyId) throw new Unauthorized('Invalid refresh token');

    const sid = generateSessionToken();
    const nextRefresh = `rt.${generateSessionToken()}`;
    const accessExpiresAt = new Date(
      Math.min(now.getTime() + BROWSER_ACCESS_TTL_MS, consumed.expiresAt.getTime()),
    );
    await tx
      .delete(authSessions)
      .where(
        and(
          eq(authSessions.familyId, consumed.familyId),
          eq(authSessions.kind, 'browser_access'),
        ),
      );
    await tx.insert(authSessions).values([
      {
        token: sha256Hex(sid),
        userId: consumed.userId,
        kind: 'browser_access',
        familyId: consumed.familyId,
        userAgent: meta.userAgent ?? null,
        ip: meta.ip ?? null,
        lastSeenAt: now,
        expiresAt: accessExpiresAt,
      },
      {
        token: sha256Hex(nextRefresh),
        userId: consumed.userId,
        kind: 'browser_refresh',
        familyId: consumed.familyId,
        expiresAt: consumed.expiresAt,
      },
    ]);
    invalidateAuthCacheForUser(consumed.userId);
    return {
      sid,
      refreshToken: nextRefresh,
      familyId: consumed.familyId,
      accessExpiresAt,
      refreshExpiresAt: consumed.expiresAt,
    };
  });
}

/* ── Session management (ADR 0029 §会话管理) ────────────────────── */

export type BrowserSessionInfo = {
  /** family_id for family sessions; the row id for legacy `browser` rows. */
  id: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  expiresAt: Date;
  userAgent: string | null;
  ip: string | null;
  current: boolean;
};

const BROWSER_SESSION_KINDS = ['browser', 'browser_access', 'browser_refresh'] as const;

/** List the caller's browser sessions, one entry per family (legacy
 * pre-family rows surface individually). Only unexpired rows appear. */
export async function listBrowserSessions(
  userId: string,
  currentCredential?: string | null,
): Promise<BrowserSessionInfo[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: authSessions.id,
      kind: authSessions.kind,
      familyId: authSessions.familyId,
      token: authSessions.token,
      userAgent: authSessions.userAgent,
      ip: authSessions.ip,
      createdAt: authSessions.createdAt,
      lastSeenAt: authSessions.lastSeenAt,
      expiresAt: authSessions.expiresAt,
    })
    .from(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        inArray(authSessions.kind, [...BROWSER_SESSION_KINDS]),
        gte(authSessions.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(authSessions.createdAt));

  const currentToken = currentCredential ? storedTokenCandidates(currentCredential) : null;
  const byFamily = new Map<string, typeof rows>();
  const legacy: typeof rows = [];
  for (const row of rows) {
    if (row.kind === 'browser' || !row.familyId) {
      legacy.push(row);
      continue;
    }
    const list = byFamily.get(row.familyId) ?? [];
    list.push(row);
    byFamily.set(row.familyId, list);
  }

  const isCurrent = (row: (typeof rows)[number]) =>
    !!currentToken && currentToken.includes(row.token);

  const sessions: BrowserSessionInfo[] = [];
  for (const row of legacy) {
    sessions.push({
      id: row.id,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      expiresAt: row.expiresAt,
      userAgent: row.userAgent,
      ip: row.ip,
      current: isCurrent(row),
    });
  }
  for (const [familyId, familyRows] of byFamily) {
    const access = familyRows.find((row) => row.kind === 'browser_access');
    const newest = familyRows.reduce((a, b) =>
      a.createdAt >= b.createdAt ? a : b,
    );
    sessions.push({
      id: familyId,
      createdAt: familyRows.reduce(
        (min, row) => (row.createdAt < min ? row.createdAt : min),
        familyRows[0].createdAt,
      ),
      lastSeenAt: access?.lastSeenAt ?? newest.lastSeenAt,
      expiresAt: familyRows.reduce(
        (max, row) => (row.expiresAt > max ? row.expiresAt : max),
        familyRows[0].expiresAt,
      ),
      userAgent: access?.userAgent ?? newest.userAgent,
      ip: access?.ip ?? newest.ip,
      current: familyRows.some(isCurrent),
    });
  }
  return sessions;
}

/** Resolve the session row behind a presented browser credential — used
 * by logout and session revocation to map a credential onto its family. */
export async function findSessionRowForCredential(rawCredential: string) {
  const db = getDb();
  const [row] = await db
    .select({
      id: authSessions.id,
      kind: authSessions.kind,
      familyId: authSessions.familyId,
      pairId: authSessions.pairId,
      userId: authSessions.userId,
    })
    .from(authSessions)
    .where(inArray(authSessions.token, storedTokenCandidates(rawCredential)))
    .limit(1);
  return row ?? null;
}

/** Delete one session: a whole family when `id` is a family_id, a single
 * legacy row otherwise. Returns true when something was removed. */
export async function revokeBrowserSession(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const db = getDb();
  const familyDelete = await db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        eq(authSessions.familyId, sessionId),
        inArray(authSessions.kind, [...BROWSER_SESSION_KINDS]),
      ),
    )
    .returning({ id: authSessions.id });
  if (familyDelete.length > 0) {
    invalidateAuthCacheForUser(userId);
    return true;
  }
  const rowDelete = await db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        eq(authSessions.id, sessionId),
        eq(authSessions.kind, 'browser'),
      ),
    )
    .returning({ id: authSessions.id });
  if (rowDelete.length > 0) invalidateAuthCacheForUser(userId);
  return rowDelete.length > 0;
}

/** Sign out every browser session except the caller's current one. */
export async function revokeOtherBrowserSessions(
  userId: string,
  currentCredential: string | null | undefined,
): Promise<number> {
  const db = getDb();
  const current = currentCredential
    ? await findSessionRowForCredential(currentCredential)
    : null;
  const keepFamily = current?.familyId ?? null;
  const keepRow = current && !current.familyId ? current.id : null;

  /* Family sessions die as a unit; legacy `browser` rows have no family
   * and are deleted individually, sparing the caller's own row. */
  const familyDelete = await db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        inArray(authSessions.kind, [...BROWSER_SESSION_KINDS]),
        isNotNull(authSessions.familyId),
        ...(keepFamily ? [ne(authSessions.familyId, keepFamily)] : []),
      ),
    )
    .returning({ id: authSessions.id });
  const legacyDelete = await db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        eq(authSessions.kind, 'browser'),
        isNull(authSessions.familyId),
        ...(keepRow ? [ne(authSessions.id, keepRow)] : []),
      ),
    )
    .returning({ id: authSessions.id });
  const deleted = familyDelete.length + legacyDelete.length;
  if (deleted > 0) invalidateAuthCacheForUser(userId);
  return deleted;
}

/** Create a short-lived API credential plus a rotating refresh credential.
 *
 * The existing auth_sessions table is intentionally reused: both values are
 * high-entropy opaque secrets, inherit the existing user cascade/expiry
 * cleanup, and their prefixes make a refresh credential unusable as a bearer
 * credential. Since ADR 0029 both rows store sha256(raw) with the shared
 * pair_id column carrying the rotation/revocation linkage.
 */
export async function createMobileTokenPair(userId: string): Promise<MobileTokenPair> {
  const db = getDb();
  const pair = buildMobileTokenPair();

  await db.transaction(async (tx) => {
    await tx
      .delete(authSessions)
      .where(and(eq(authSessions.userId, userId), sql`${authSessions.expiresAt} < NOW()`));
    await tx.insert(authSessions).values([
      {
        token: sha256Hex(pair.accessToken),
        userId,
        kind: 'mobile_access',
        pairId: pair.pairId,
        expiresAt: pair.accessExpiresAt,
      },
      {
        token: sha256Hex(pair.refreshToken),
        userId,
        kind: 'mobile_refresh',
        pairId: pair.pairId,
        expiresAt: pair.refreshExpiresAtDate,
      },
    ]);
  });

  return {
    accessToken: pair.accessToken,
    refreshToken: pair.refreshToken,
    expiresAt: pair.expiresAt,
    refreshExpiresAt: pair.refreshExpiresAt,
  };
}

/** Delete every mobile row belonging to one pair — access and refresh
 * share pair_id, so rotation and logout never need LIKE on token text. */
async function deleteMobilePairRows(
  tx: Pick<ReturnType<typeof getDb>, 'delete'>,
  pairId: string,
) {
  await tx
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.pairId, pairId),
        inArray(authSessions.kind, ['mobile_access', 'mobile_refresh']),
      ),
    );
}

/** Rotate a refresh credential exactly once.  The consume is a
 * DELETE ... RETURNING on the hashed token, so concurrent refresh
 * requests race and only one can mint a successor pair. */
export async function refreshMobileTokenPair(refreshToken: unknown): Promise<MobileTokenPair> {
  const parsed = mobileTokenParts(refreshToken);
  if (!parsed || parsed.kind !== 'mr' || typeof refreshToken !== 'string') {
    throw new Unauthorized('Invalid refresh token');
  }

  const db = getDb();
  const nextPair = buildMobileTokenPair();
  return db.transaction(async (tx) => {
    const [refresh] = await tx
      .delete(authSessions)
      .where(
        and(
          inArray(authSessions.token, storedTokenCandidates(refreshToken)),
          eq(authSessions.kind, 'mobile_refresh'),
        ),
      )
      .returning({ userId: authSessions.userId, expiresAt: authSessions.expiresAt });

    if (!refresh || refresh.expiresAt < new Date()) {
      throw new Unauthorized('Refresh token expired');
    }

    // Revoke the prior short-lived bearer for this pair as soon as refresh is
    // consumed. pair_id is populated for legacy rows by migration 0051.
    await deleteMobilePairRows(tx, parsed.pairId);
    await tx.insert(authSessions).values([
      {
        token: sha256Hex(nextPair.accessToken),
        userId: refresh.userId,
        kind: 'mobile_access',
        pairId: nextPair.pairId,
        expiresAt: nextPair.accessExpiresAt,
      },
      {
        token: sha256Hex(nextPair.refreshToken),
        userId: refresh.userId,
        kind: 'mobile_refresh',
        pairId: nextPair.pairId,
        expiresAt: nextPair.refreshExpiresAtDate,
      },
    ]);

    /* P1-auth-lookup — the prior ma.* bearer just got revoked by the DELETE
       above. Drop the user's whole cached set; the next request re-resolves
       from the rows that survive this transaction. */
    invalidateAuthCacheForUser(refresh.userId);

    return {
      accessToken: nextPair.accessToken,
      refreshToken: nextPair.refreshToken,
      expiresAt: nextPair.expiresAt,
      refreshExpiresAt: nextPair.refreshExpiresAt,
    };
  });
}

/** Revoke a mobile refresh credential and its paired bearer.  This is
 * idempotent so a client can safely clear local secure storage after a
 * network retry without learning whether a token existed. */
export async function logoutMobile(refreshToken: unknown) {
  const parsed = mobileTokenParts(refreshToken);
  if (!parsed || parsed.kind !== 'mr' || typeof refreshToken !== 'string') return;

  const db = getDb();
  await db.transaction(async (tx) => {
    const [refresh] = await tx
      .delete(authSessions)
      .where(
        and(
          inArray(authSessions.token, storedTokenCandidates(refreshToken)),
          eq(authSessions.kind, 'mobile_refresh'),
        ),
      )
      .returning({ userId: authSessions.userId });
    if (!refresh) return;
    await deleteMobilePairRows(tx, parsed.pairId);
    /* P1-auth-lookup — the ma.* bearer this call just revoked is a live
       credential until this commit; the cache must not outlive it. */
    invalidateAuthCacheForUser(refresh.userId);
  });
}

export type EmbeddedMobileTarget =
  | 'projects'
  | 'scheduled'
  | 'plugins'
  | 'knowledge'
  | 'mistakes'
  | 'skills'
  | 'api-settings'
  | 'profile'
  | 'usage'
  | 'storage'
  | 'display'
  | 'shortcuts'
  | 'library'
  | 'exam';

const EMBEDDED_MOBILE_TARGETS = new Set<EmbeddedMobileTarget>([
  'projects',
  'scheduled',
  'plugins',
  'knowledge',
  'mistakes',
  'skills',
  'api-settings',
  'profile',
  'usage',
  'storage',
  'display',
  'shortcuts',
  'library',
  'exam',
]);
const MOBILE_WEB_SESSION_RE =
  /^mw\.(projects|scheduled|plugins|knowledge|mistakes|skills|api-settings|profile|usage|storage|display|shortcuts|library|exam)\.([a-f0-9]{64})$/;
const MOBILE_OAUTH_EXCHANGE_RE = /^mo\.([a-f0-9]{64})$/;

export function isEmbeddedMobileTarget(value: unknown): value is EmbeddedMobileTarget {
  return typeof value === 'string' && EMBEDDED_MOBILE_TARGETS.has(value as EmbeddedMobileTarget);
}

function mobileWebSessionTarget(token: unknown): EmbeddedMobileTarget | null {
  if (typeof token !== 'string') return null;
  const match = MOBILE_WEB_SESSION_RE.exec(token);
  return match ? (match[1] as EmbeddedMobileTarget) : null;
}

/** Issue a one-time, five-minute web capability.  It is consumed by a
 * same-origin GET that converts it into the normal HttpOnly browser cookie;
 * the mobile bearer token itself is never placed in a WebView URL. */
export async function createMobileWebSession(userId: string, target: unknown) {
  if (!isEmbeddedMobileTarget(target)) throw new BadRequest('Invalid embedded target');
  const token = `mw.${target}.${generateSessionToken()}`;
  const expiresAt = new Date(Date.now() + MOBILE_OAUTH_EXCHANGE_TTL_HOURS * 60 * 60 * 1000);
  const db = getDb();
  await db.insert(authSessions).values({
    token: sha256Hex(token),
    userId,
    kind: 'web_session',
    expiresAt,
  });
  return { token, expiresAt, target };
}

/** Atomically consume a mobile WebView capability. */
export async function consumeMobileWebSession(token: unknown) {
  const target = mobileWebSessionTarget(token);
  if (!target || typeof token !== 'string') throw new Unauthorized('Invalid web session');
  const db = getDb();
  const [row] = await db
    .delete(authSessions)
    .where(
      and(
        inArray(authSessions.token, storedTokenCandidates(token)),
        eq(authSessions.kind, 'web_session'),
      ),
    )
    .returning({ userId: authSessions.userId, expiresAt: authSessions.expiresAt });
  if (!row || row.expiresAt < new Date()) throw new Unauthorized('Web session expired');
  return { userId: row.userId, target };
}

/** OAuth callbacks cannot safely put a long-lived mobile credential in a
 * custom-scheme URL, so they carry this one-time exchange capability instead. */
export async function createMobileOAuthExchangeToken(userId: string) {
  const token = `mo.${generateSessionToken()}`;
  const expiresAt = new Date(Date.now() + MOBILE_OAUTH_EXCHANGE_TTL_HOURS * 60 * 60 * 1000);
  const db = getDb();
  await db.insert(authSessions).values({
    token: sha256Hex(token),
    userId,
    kind: 'oauth_exchange',
    expiresAt,
  });
  return { token, expiresAt };
}

export async function exchangeMobileOAuthToken(token: unknown): Promise<MobileTokenPair> {
  if (typeof token !== 'string' || !MOBILE_OAUTH_EXCHANGE_RE.test(token)) {
    throw new Unauthorized('Invalid OAuth exchange token');
  }
  const db = getDb();
  const [exchange] = await db
    .delete(authSessions)
    .where(
      and(
        inArray(authSessions.token, storedTokenCandidates(token)),
        eq(authSessions.kind, 'oauth_exchange'),
      ),
    )
    .returning({ userId: authSessions.userId, expiresAt: authSessions.expiresAt });
  if (!exchange || exchange.expiresAt < new Date())
    throw new Unauthorized('OAuth exchange token expired');
  return createMobileTokenPair(exchange.userId);
}

async function createVerificationToken(userId: string, kind: string, ttlHours: number) {
  const token = generateShortToken() + generateShortToken(); // 32 hex chars
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  const db = getDb();
  await db.insert(verificationTokens).values({
    token: sha256Hex(token),
    userId,
    kind,
    expiresAt,
  });
  return token;
}

/* ──────────────────────────────────────────────
   Public methods
   ────────────────────────────────────────────── */

/**
 * POST /api/auth/register
 *
 * Instead of creating the user immediately, we store the email + password hash in
 * pending_registrations and send a verification email. The user is only created
 * (and a session established) when they click the verification link.
 */
export async function register(email: string, password: string) {
  if (!email || !password) throw new BadRequest('Email and password are required');

  const normalizedEmail = email.toLowerCase().trim();
  if (!isEmail(normalizedEmail)) {
    throw new BadRequest('Invalid email format');
  }
  if (password.length < MIN_PASSWORD_LENGTH)
    throw new BadRequest('Password must be at least 8 characters');
  if (password.length > MAX_PASSWORD_LENGTH)
    throw new BadRequest('Password is too long (maximum 64 characters)');
  await assertPasswordNotBreached(password);

  const db = getDb();

  // Check for existing user (already verified) — silently no-op to
  // the requester (we still return { ok: true } so an attacker can't
  // enumerate which emails are on file), but DO notify the address
  // owner so they can act if it wasn't them. Same shape from the
  // caller's perspective as a fresh registration.
  const [existing] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (existing) {
    console.log(
      `[auth] register: user already exists for ${sanitizeLogValue(maskEmail(normalizedEmail), 200)} — sending duplicate-registration notice`,
    );
    try {
      await sendDuplicateRegistrationEmail(normalizedEmail);
    } catch (e) {
      console.warn('[auth] duplicate-registration notice failed:', (e as Error).message);
    }
    return { ok: true };
  }

  // Check for existing pending registration — re-send or silently no-op
  const [existingPending] = await db
    .select()
    .from(pendingRegistrations)
    .where(eq(pendingRegistrations.email, normalizedEmail))
    .limit(1);
  if (existingPending) {
    if (existingPending.expiresAt < new Date()) {
      // Expired — clear it so we can re-create below with a fresh token.
      await db.delete(pendingRegistrations).where(eq(pendingRegistrations.id, existingPending.id));
    } else {
      /* The stored token is a SHA-256 digest (ADR 0029) — the raw link
       * secret cannot be reconstructed, so a resend mints a fresh
       * credential and invalidates the previous link. */
      const resendToken = generateShortToken() + generateShortToken();
      await db
        .update(pendingRegistrations)
        .set({
          token: sha256Hex(resendToken),
          expiresAt: new Date(Date.now() + VERIFY_TTL_HOURS * 60 * 60 * 1000),
        })
        .where(eq(pendingRegistrations.id, existingPending.id));
      await sendVerificationEmail(normalizedEmail, resendToken);
      return { ok: true };
    }
  }

  // Hash password and create pending registration. Only the digest is
  // persisted; the raw token exists solely inside the emailed link.
  const passwordHash = await hashPassword(password);
  const verToken = generateShortToken() + generateShortToken(); // 32 hex chars
  const expiresAt = new Date(Date.now() + VERIFY_TTL_HOURS * 60 * 60 * 1000);

  await db.insert(pendingRegistrations).values({
    email: normalizedEmail,
    passwordHash,
    token: sha256Hex(verToken),
    expiresAt,
  });

  await sendVerificationEmail(normalizedEmail, verToken);

  return { ok: true };
}

/**
 * Re-send the verification email for an existing pending registration.
 * Does NOT take a password. Always returns { ok: true } to avoid leaking
 * which emails have a pending registration.
 */
export async function resendVerification(email: string) {
  if (!email) throw new BadRequest('Email is required');

  const normalizedEmail = email.toLowerCase().trim();
  const db = getDb();

  const [pending] = await db
    .select()
    .from(pendingRegistrations)
    .where(eq(pendingRegistrations.email, normalizedEmail))
    .limit(1);

  // Don't reveal registration state. Two distinct no-op paths:
  //   - existing verified user → notify them of the attempt;
  //   - no pending registration → still notify so the user understands
  //     something was sent.
  // We send the duplicate-registration notice on EITHER path so the
  // owner is always told an attempt happened; the only difference is
  // whether a fresh verification link is in flight.
  const [existing] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!pending && !existing) {
    console.log(
      `[auth] resend-verification: no pending or existing user for ${sanitizeLogValue(maskEmail(normalizedEmail), 200)}`,
    );
    return { ok: true };
  }
  if (existing) {
    // Already verified — send the duplicate-registration notice so
    // the address owner is informed.
    console.log(
      `[auth] resend-verification: existing verified user for ${sanitizeLogValue(maskEmail(normalizedEmail), 200)} — sending duplicate-registration notice`,
    );
    try {
      await sendDuplicateRegistrationEmail(normalizedEmail);
    } catch (e) {
      console.warn('[auth] duplicate-registration notice failed:', (e as Error).message);
    }
    return { ok: true };
  }
  if (!pending) {
    // Defensive: shouldn't reach here given the early return above,
    // but keep the guard explicit.
    return { ok: true };
  }

  /* Stored token is a digest — mint a fresh link credential, rotate the
   * row, and email the raw value (same contract as register's resend). */
  const resendToken = generateShortToken() + generateShortToken();
  await db
    .update(pendingRegistrations)
    .set({
      token: sha256Hex(resendToken),
      expiresAt: new Date(Date.now() + VERIFY_TTL_HOURS * 60 * 60 * 1000),
    })
    .where(eq(pendingRegistrations.id, pending.id));
  await sendVerificationEmail(normalizedEmail, resendToken);
  return { ok: true };
}

/**
 * POST /api/auth/login
 */
async function authenticatePassword(email: string, password: string) {
  if (!email || !password) throw new BadRequest('Email and password are required');

  const normalizedEmail = email.toLowerCase().trim();
  const db = getDb();

  // Throws TooManyRequests if this email has hit the failure
  // threshold within the lockout window. Checking BEFORE bcrypt
  // also saves CPU under sustained attack.
  await checkLockout(normalizedEmail);

  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user) {
    // Count the attempt against the email even though no user
    // exists — otherwise an attacker can probe "is X registered?"
    // by measuring when the lockout kicks in.
    await recordFailure(normalizedEmail);
    throw new Unauthorized('Invalid email or password');
  }

  const valid = await comparePassword(password, user.passwordHash);
  if (!valid) {
    await recordFailure(normalizedEmail);
    throw new Unauthorized('Invalid email or password');
  }

  // Reject unverified accounts
  if (!user.verifiedAt) {
    throw new Forbidden('UNVERIFIED', 'Please verify your email before signing in.');
  }

  // Successful login — wipe any prior failure count for this email.
  await recordSuccess(normalizedEmail);
  return user;
}

/** Result of a primary-credential login. When the account has TOTP
 * enabled the caller gets `mfaToken` instead of a session — the session
 * is only minted by /auth/mfa/verify after the second factor passes. */
export type PrimaryLoginResult = {
  user: ReturnType<typeof publicUser>;
  session?: IssuedBrowserSession;
  mfaToken?: string;
};

async function completePrimaryLogin(
  user: User,
  meta: BrowserSessionMeta,
): Promise<PrimaryLoginResult> {
  const { enabled } = await totpStatus(user.id);
  if (enabled) {
    return { user: publicUser(user), mfaToken: issueMfaToken(user.id) };
  }
  const session = await createBrowserSession(user.id, meta);
  return { user: publicUser(user), session };
}

/** Browser-cookie login. Mobile clients use `loginMobile` so they never
 * allocate a session row before receiving their token pair. Returns the
 * issued family so the route can set BOTH the sid and rt cookies. */
export async function login(
  email: string,
  password: string,
  meta: BrowserSessionMeta = {},
): Promise<PrimaryLoginResult> {
  const user = await authenticatePassword(email, password);
  return completePrimaryLogin(user, meta);
}

/** Mobile variant: returns the user plus an optional mfaToken; the
 * route mints the token pair only when no second factor is pending. */
export async function loginMobile(
  email: string,
  password: string,
): Promise<{ user: ReturnType<typeof publicUser>; mfaToken?: string }> {
  const user = await authenticatePassword(email, password);
  const { enabled } = await totpStatus(user.id);
  if (enabled) return { user: publicUser(user), mfaToken: issueMfaToken(user.id) };
  return { user: publicUser(user) };
}

/**
 * GET /api/auth/me
 */
export async function getMe(userId: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new NotFound('User not found');

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    tier: user.tier,
    plan: user.plan,
    isGuest: !!user.isGuest,
    verifiedAt: user.verifiedAt,
    createdAt: user.createdAt,
    customInstructions: user.customInstructions,
    preferences: user.preferences ?? {},
    defaultModel: user.defaultModel,
  };
}

/**
 * POST /api/auth/logout
 *
 * Revokes the caller's whole session family (or the single legacy row for
 * pre-family credentials) so the refresh token dies with the access sid.
 */
export async function logout(sid: string | null | undefined) {
  if (!sid) return;
  const db = getDb();
  const row = await findSessionRowForCredential(sid);
  if (row?.familyId) {
    await db
      .delete(authSessions)
      .where(eq(authSessions.familyId, row.familyId));
  } else {
    await db
      .delete(authSessions)
      .where(inArray(authSessions.token, storedTokenCandidates(sid)));
  }
  /* P1-auth-lookup — this is the revocation the user is waiting on: without
     the drop, the very next request with the same cookie would be served from
     cache and appear to have succeeded. */
  invalidateAuthCache(sid);
}

/**
 * GET /api/auth/verify
 *
 * Move the user from pending_registrations into the users table and create a
 * session so they are recognised as logged in.
 */
async function verifyPendingEmail(token: string) {
  if (!token) throw new BadRequest('Verification token is required');
  const db = getDb();

  const [pending] = await db
    .select()
    .from(pendingRegistrations)
    .where(
      and(
        inArray(pendingRegistrations.token, storedTokenCandidates(token)),
        gte(pendingRegistrations.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!pending) throw new BadRequest('Invalid or expired verification token');

  // Defensive: check the user wasn't somehow already created
  const [existing] = await db.select().from(users).where(eq(users.email, pending.email)).limit(1);
  if (existing) {
    await db.delete(pendingRegistrations).where(eq(pendingRegistrations.id, pending.id));
    throw new Conflict('An account with this email already exists');
  }

  // Create the user from the pending registration
  const [user] = await db
    .insert(users)
    .values({
      email: pending.email,
      passwordHash: pending.passwordHash,
      verifiedAt: new Date(),
    })
    .returning();

  // Clean up the pending registration
  await db.delete(pendingRegistrations).where(eq(pendingRegistrations.id, pending.id));

  return user;
}

export async function verifyEmail(token: string, meta: BrowserSessionMeta = {}) {
  const user = await verifyPendingEmail(token);
  const session = await createBrowserSession(user.id, meta);
  return { user: publicUser(user), session };
}

export async function verifyEmailMobile(token: string) {
  const user = await verifyPendingEmail(token);
  return { user: publicUser(user) };
}

/**
 * POST /api/auth/send-code — send an eight-character login code
 */
export async function sendCode(email: string) {
  if (!email) throw new BadRequest('Email is required');

  const normalizedEmail = email.toLowerCase().trim();
  const db = getDb();

  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user) {
    // Don't reveal whether the user exists; still "send" the code
    console.log(
      `[auth] send-code: no user for ${sanitizeLogValue(maskEmail(normalizedEmail), 200)}`,
    );
    return;
  }

  const code = generateLoginCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);

  /* ADR 0029 hygiene: only ONE live login code per user — issuing a new
   * code retires every previous one so an older email cannot outlive a
   * fresher request. The stored token is namespaced by user id because
   * verification_tokens.token is a global PRIMARY KEY and an 8-char code
   * has a small enough space that two users could collide on the digest;
   * `${userId}:${code}` keeps the PK unique per account while remaining
   * unrecoverable without the code itself. */
  await db
    .delete(verificationTokens)
    .where(
      and(
        eq(verificationTokens.userId, user.id),
        eq(verificationTokens.kind, 'login_code'),
      ),
    );
  await db.insert(verificationTokens).values({
    token: sha256Hex(`${user.id}:${code}`),
    userId: user.id,
    kind: 'login_code',
    expiresAt,
  });

  await sendLoginCode(normalizedEmail, code);
}

/* loginAsGuest was REMOVED in the security hardening pass.
   Reason: the function was dead code — it was exported but no
   router ever mounted a `/api/auth/guest` route, and the front-end
   never called it. The "Guest mode" checkbox at sign-in is purely
   a localStorage flag set after a real authenticated login; it
   does not create an anonymous guest account.

   If a future feature genuinely needs anonymous guest sessions,
   the correct path is:
     1. Add `router.post('/guest', authLimiter, audit('login:guest'),
        async (req, res) => loginAsGuest())` to routes/auth/auth.ts.
     2. Add a CAPTCHA or IP-based captcha so the endpoint cannot be
        abused to mass-create disposable accounts (DB bloat, cost
        abuse via the built-in LLM provider).
     3. Schedule a periodic GC job that hard-deletes guest accounts
        older than 7 days so the users table does not grow unbounded.

   Until then, prefer keeping every chat caller behind a full
   authenticated account. */

/**
 * POST /api/auth/login-with-code
 */
async function consumeLoginCode(email: string, code: string) {
  if (!email || !code) throw new BadRequest('Email and code are required');

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedCode = code.trim().toUpperCase();
  if (!/^[A-HJ-KM-NP-Z2-9]{8}$/.test(normalizedCode)) {
    throw new Unauthorized('Invalid or expired code');
  }
  const db = getDb();

  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user) throw new Unauthorized('Invalid or expired code');

  /* Candidates cover: namespaced digest (current), bare digest and raw
   * code (rows written before ADR 0029 inside their 10-minute window). */
  const codeCandidates = [
    sha256Hex(`${user.id}:${normalizedCode}`),
    sha256Hex(normalizedCode),
    normalizedCode,
  ];
  const [vt] = await db
    .select()
    .from(verificationTokens)
    .where(
      and(
        inArray(verificationTokens.token, codeCandidates),
        eq(verificationTokens.kind, 'login_code'),
        eq(verificationTokens.userId, user.id),
        gte(verificationTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!vt) throw new Unauthorized('Invalid or expired code');

  // Consume the code
  await db
    .delete(verificationTokens)
    .where(inArray(verificationTokens.token, codeCandidates));

  return user;
}

export async function loginWithCode(
  email: string,
  code: string,
  meta: BrowserSessionMeta = {},
): Promise<PrimaryLoginResult> {
  const user = await consumeLoginCode(email, code);
  return completePrimaryLogin(user, meta);
}

export async function loginWithCodeMobile(
  email: string,
  code: string,
): Promise<{ user: ReturnType<typeof publicUser>; mfaToken?: string }> {
  const user = await consumeLoginCode(email, code);
  const { enabled } = await totpStatus(user.id);
  if (enabled) return { user: publicUser(user), mfaToken: issueMfaToken(user.id) };
  return { user: publicUser(user) };
}

/**
 * POST /api/auth/forgot-password
 */
export async function forgotPassword(email: string) {
  if (!email) throw new BadRequest('Email is required');

  const normalizedEmail = email.toLowerCase().trim();
  const db = getDb();

  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user) {
    // Don't reveal whether the user exists
    console.log(
      `[auth] forgot-password: no user for ${sanitizeLogValue(maskEmail(normalizedEmail), 200)}`,
    );
    return;
  }

  const token = await createVerificationToken(user.id, 'password_reset', RESET_TTL_HOURS);
  await sendPasswordResetEmail(normalizedEmail, token);
}

/**
 * GET /api/auth/reset-info — return email for a reset token
 */
export async function getResetInfo(token: string) {
  if (!token) throw new BadRequest('Reset token is required');
  const db = getDb();

  const [vt] = await db
    .select()
    .from(verificationTokens)
    .where(
      and(
        inArray(verificationTokens.token, storedTokenCandidates(token)),
        eq(verificationTokens.kind, 'password_reset'),
        gte(verificationTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!vt) throw new BadRequest('Invalid or expired reset token');

  const [user] = await db.select().from(users).where(eq(users.id, vt.userId)).limit(1);
  if (!user) throw new NotFound('User not found');

  return { email: user.email };
}

/**
 * POST /api/auth/reset-password
 *
 * SECURITY: invalidating all sessions on reset is intentional. The
 * forgot-password flow is the recovery path for a user who *thinks*
 * their account may be compromised — leaving the attacker's session
 * alive would defeat the purpose of the reset. We can't identify
 * "the attacker's session" so we nuke them all; the resetting user
 * will need to sign in again, which is the expected UX.
 */
export async function resetPassword(token: string, newPassword: string) {
  if (!token || !newPassword) throw new BadRequest('Token and new password are required');
  if (newPassword.length < MIN_PASSWORD_LENGTH)
    throw new BadRequest('Password must be at least 8 characters');
  if (newPassword.length > MAX_PASSWORD_LENGTH)
    throw new BadRequest('Password is too long (maximum 64 characters)');
  await assertPasswordNotBreached(newPassword);

  const db = getDb();

  const [vt] = await db
    .select()
    .from(verificationTokens)
    .where(
      and(
        inArray(verificationTokens.token, storedTokenCandidates(token)),
        eq(verificationTokens.kind, 'password_reset'),
        gte(verificationTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!vt) throw new BadRequest('Invalid or expired reset token');

  const passwordHash = await hashPassword(newPassword);
  /* M2 audit fix. Three writes must be
   * all-or-nothing: changing the password, consuming the reset token,
   * and invalidating every session. A partial failure would leave an
   * inconsistent state — e.g. "new password set, but the token is
   * still valid and could be replayed" or "new password set, but
   * the attacker's session is still alive". Wrap in a transaction
   * so any error rolls back the whole reset. */
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, hasPassword: true })
      .where(eq(users.id, vt.userId));
    await tx
      .delete(verificationTokens)
      .where(inArray(verificationTokens.token, storedTokenCandidates(token)));
    // Invalidate every session for this user. The user will need to
    // sign back in (the standard "you've been signed out for security"
    // flow) but no attacker who may have had a session can continue.
    await tx.delete(authSessions).where(eq(authSessions.userId, vt.userId));
    /* P1-auth-lookup — security-critical: a password reset is exactly the
       moment a cached resolution would be dangerous. */
    invalidateAuthCacheForUser(vt.userId);
  });
}

/**
 * POST /api/auth/password — change password while authenticated.
 * Requires oldPassword for verification, then sets newPassword.
 *
 * SECURITY: invalidate every OTHER session (keep the one currently
 * changing the password). A compromised device or stolen cookie
 * therefore can't outlive a legitimate password change.
 */
export async function changePassword(
  userId: string,
  oldPassword: string,
  newPassword: string,
  currentSid?: string | null,
) {
  if (!oldPassword || !newPassword)
    throw new BadRequest('Current password and new password are required');
  if (newPassword.length < MIN_PASSWORD_LENGTH)
    throw new BadRequest('Password must be at least 8 characters');
  if (newPassword.length > MAX_PASSWORD_LENGTH)
    throw new BadRequest('Password is too long (maximum 64 characters)');
  await assertPasswordNotBreached(newPassword);

  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new NotFound('User not found');

  const valid = await comparePassword(oldPassword, user.passwordHash);
  if (!valid) throw new Unauthorized('Current password is incorrect');

  const passwordHash = await hashPassword(newPassword);
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
  /* Drop every session for this user except the credential making the
   * change — resolved through its stored form so hashed rows match.
   * A browser family keeps BOTH its access and refresh rows; a mobile
   * access token keeps its whole ma./mr. pair (preserving only the
   * access half would leave the client signed in until the first
   * refresh and then abruptly fail). */
  const currentRow = currentSid ? await findSessionRowForCredential(currentSid) : null;
  /* Each keep condition must be NULL-safe: `family_id = $1` evaluates to
   * NULL (not false) on rows without a family, which would make
   * `NOT (...)` NULL as well and silently spare every other session.
   * The isNotNull guards turn those comparisons into proper FALSE. */
  const keepConds = [];
  if (currentRow?.familyId) {
    keepConds.push(
      and(isNotNull(authSessions.familyId), eq(authSessions.familyId, currentRow.familyId)),
    );
  }
  if (currentRow?.pairId) {
    keepConds.push(
      and(
        isNotNull(authSessions.pairId),
        eq(authSessions.pairId, currentRow.pairId),
        inArray(authSessions.kind, ['mobile_access', 'mobile_refresh']),
      ),
    );
  }
  if (currentRow && !currentRow.familyId && !currentRow.pairId) {
    keepConds.push(eq(authSessions.id, currentRow.id));
  }
  const keep = keepConds.length ? or(...keepConds) : undefined;
  await db.delete(authSessions).where(
    and(eq(authSessions.userId, userId), keep ? not(keep) : undefined),
  );
  /* P1-auth-lookup — SECURITY: this is the "invalidate every OTHER session"
     path, so a stolen cookie must not keep working out of the cache. The
     calling session is re-resolved on its next request (one join), which is
     the price of not leaving a revoked device authenticated. */
  invalidateAuthCacheForUser(userId);
}

/**
 * DELETE /api/auth/account
 *
 * Cascade contract: most user-scoped rows are tied to users.id via
 * `onDelete: 'cascade'` (sessions, messages, api_keys, projects,
 * mistakes, audit_events, ...), so the final `DELETE FROM users`
 * propagates automatically. Two manual sweeps are still required:
 *
 * 1. `login_failures` is keyed by email, NOT by userId — DB cascade
 *    cannot reach it. Without the explicit delete, the row stays
 *    forever and (worse) immediately re-locks any future account
 *    that re-registers the same email.
 *
 * 2. Uploaded files have a `storage_path` on disk. The DB row is
 *    removed by cascade, but the bytes on disk would orphan. We
 *    unlink each file under the configured UPLOAD_DIR and ignore
 *    ENOENT (already gone / never written). Anything outside the
 *    upload root is refused so a poisoned storagePath can't trick
 *    us into unlinking an arbitrary file.
 */
export async function deleteAccount(userId: string, email?: string | null) {
  const db = getDb();
  const uploadRoot = path.resolve(process.env.UPLOAD_DIR || '/tmp/socrates-uploads');

  // 1. Best-effort physical file cleanup. Run BEFORE the cascade
  //    delete so we can still read the storage paths.
  try {
    const rows = await db
      .select({ storagePath: files.storagePath })
      .from(files)
      .where(eq(files.userId, userId));
    for (const r of rows) {
      if (!r.storagePath) continue;
      const resolved = path.resolve(r.storagePath);
      // Reject anything that escapes the upload root — defence in
      // depth against a poisoned DB column.
      if (!resolved.startsWith(uploadRoot + path.sep) && resolved !== uploadRoot) continue;
      try {
        await fs.unlink(resolved);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
          console.warn('[auth] delete-account: unlink failed for', resolved, (e as Error).message);
      }
    }
  } catch (e) {
    // Non-fatal — the row-level cascade still cleans the DB even if
    // the file unlink pass errors out. Worst case: orphaned bytes
    // get reaped by cleanupDb later.
    console.warn('[auth] delete-account: file sweep failed:', (e as Error).message);
  }

  // 2. Cascade. sessions, messages, projects, api_keys, ... all go
  //    away automatically via `onDelete: 'cascade'`.
  await db.delete(users).where(eq(users.id, userId));

  /* P1-auth-lookup — the cascade took the auth_sessions rows with it, so the
     cache has to go too or a deleted account keeps authenticating for the
     TTL. */
  invalidateAuthCacheForUser(userId);

  // 3. login_failures is keyed by email, not userId — and not in the
  //    cascade tree. Look up by the email the route handed us.
  if (email) {
    try {
      await db.delete(loginFailures).where(eq(loginFailures.email, email.toLowerCase()));
    } catch (e) {
      /* empty-catch: intentional — an orphaned lockout row is bounded harm; login already succeeded */
    }
  }
}

/* ──────────────────────────────────────────────
   Identifier-first login discovery (ADR 0029)
   ────────────────────────────────────────────── */

export type LoginMethods = {
  /** False → the client should offer registration, not sign-in. */
  exists: boolean;
  methods: {
    password: boolean;
    /** Email code works for every verified account. */
    emailCode: boolean;
    passkey: boolean;
    /** Linked OAuth providers, e.g. ['github', 'google']. */
    providers: string[];
    /** TOTP MFA enrolled — the client renders the second step after
     * the primary credential succeeds. */
    totp: boolean;
  };
};

const NO_METHODS: LoginMethods['methods'] = {
  password: false,
  emailCode: false,
  passkey: false,
  providers: [],
  totp: false,
};

export async function getLoginMethods(email: unknown): Promise<LoginMethods> {
  if (typeof email !== 'string' || !isEmail(email.toLowerCase().trim())) {
    throw new BadRequest('Valid email is required');
  }
  const normalized = email.toLowerCase().trim();
  const db = getDb();
  const [user] = await db
    .select({ id: users.id, verifiedAt: users.verifiedAt, hasPassword: users.hasPassword })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);
  if (!user) return { exists: false, methods: { ...NO_METHODS } };

  const [identities, passkey, totp] = await Promise.all([
    db
      .select({ provider: userIdentities.provider })
      .from(userIdentities)
      .where(eq(userIdentities.userId, user.id)),
    db
      .select({ id: webauthnCredentials.id })
      .from(webauthnCredentials)
      .where(eq(webauthnCredentials.userId, user.id))
      .limit(1),
    db
      .select({ userId: userTotp.userId })
      .from(userTotp)
      .where(eq(userTotp.userId, user.id))
      .limit(1),
  ]);

  return {
    exists: true,
    methods: {
      password: user.hasPassword,
      /* Unverified accounts cannot use any method — surface that by
       * reporting only what a verified login could actually use. */
      emailCode: !!user.verifiedAt,
      passkey: passkey.length > 0,
      providers: [...new Set(identities.map((row) => row.provider))],
      totp: totp.length > 0,
    },
  };
}
