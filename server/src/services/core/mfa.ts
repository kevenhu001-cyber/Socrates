import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { userTotp, users } from '../../db/schema/index.js';
import { encrypt, decrypt, encryptionKey, sessionSecret } from '../../lib/crypto.js';
import { BadRequest, Unauthorized, NotFound } from '../../lib/errors.js';
import {
  generateTotpSecret,
  otpauthUrl,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} from './totp.js';

/* TOTP MFA lifecycle + the short-lived "second factor pending" token
 * (ADR 0029 Phase 3). The mfa token is an HMAC-signed assertion that the
 * primary credential already passed — it carries ONLY userId + expiry,
 * never session material, and lives 5 minutes. */

const MFA_TOKEN_TTL_MS = 5 * 60 * 1000;

function signMfaToken(userId: string, expiresAt: number): string {
  const payload = `${userId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `mfa.${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function issueMfaToken(userId: string): string {
  return signMfaToken(userId, Date.now() + MFA_TOKEN_TTL_MS);
}

export function verifyMfaToken(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'mfa') return null;
  let payload: string;
  try {
    payload = Buffer.from(parts[1], 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expected = crypto
    .createHmac('sha256', sessionSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [userId, expRaw] = payload.split('.');
  const exp = Number(expRaw);
  if (!userId || !Number.isFinite(exp) || exp < Date.now()) return null;
  return userId;
}

async function getTotpRow(userId: string) {
  const db = getDb();
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId)).limit(1);
  return row ?? null;
}

export async function totpStatus(userId: string): Promise<{ enabled: boolean }> {
  const row = await getTotpRow(userId);
  return { enabled: !!row?.enabledAt };
}

/** Start (or restart) enrollment: stores a fresh encrypted secret with
 * enabledAt NULL until the user proves they can generate codes. */
export async function beginTotpEnrollment(userId: string) {
  const db = getDb();
  const existing = await getTotpRow(userId);
  if (existing?.enabledAt) {
    throw new BadRequest('TOTP is already enabled — disable it before re-enrolling');
  }
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new NotFound('User not found');

  const secret = generateTotpSecret();
  const secretCiphertext = encrypt(secret, encryptionKey());
  if (existing) {
    await db
      .update(userTotp)
      .set({ secretCiphertext, enabledAt: null, lastUsedStep: null, recoveryCodeHashes: [] })
      .where(eq(userTotp.userId, userId));
  } else {
    await db.insert(userTotp).values({
      userId,
      secretCiphertext,
      enabledAt: null,
      lastUsedStep: null,
      recoveryCodeHashes: [],
    });
  }
  return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
}

function decryptSecret(row: { secretCiphertext: string }): string {
  return decrypt(row.secretCiphertext, encryptionKey());
}

/** Confirm enrollment with a live code; returns the one-time recovery
 * codes (plaintext shown exactly once, only hashes persist). */
export async function confirmTotpEnrollment(userId: string, code: unknown) {
  const row = await getTotpRow(userId);
  if (!row) throw new BadRequest('No pending TOTP enrollment');
  const secret = decryptSecret(row);
  const result = verifyTotpCode(secret, code, null);
  if (!result.ok) throw new Unauthorized('Invalid authentication code');
  const { plain, hashes } = generateRecoveryCodes();
  await getDb()
    .update(userTotp)
    .set({ enabledAt: new Date(), lastUsedStep: Number(result.step), recoveryCodeHashes: hashes })
    .where(eq(userTotp.userId, userId));
  return { recoveryCodes: plain };
}

/** Disable TOTP — requires a currently valid code or recovery code so a
 * stolen session alone cannot strip the second factor. */
export async function disableTotp(userId: string, code: unknown) {
  const row = await getTotpRow(userId);
  if (!row?.enabledAt) throw new BadRequest('TOTP is not enabled');
  const auth = await authenticateSecondFactor(userId, code);
  if (!auth.ok) throw new Unauthorized('Invalid authentication code');
  await getDb().delete(userTotp).where(eq(userTotp.userId, userId));
  return { ok: true };
}

/** Verify a TOTP or recovery code for an ENABLED factor. Updates
 * lastUsedStep / consumes the recovery code atomically enough for our
 * purposes (single-row update). */
export async function authenticateSecondFactor(
  userId: string,
  code: unknown,
): Promise<{ ok: boolean }> {
  const row = await getTotpRow(userId);
  if (!row?.enabledAt) return { ok: false };
  const db = getDb();
  const secret = decryptSecret(row);

  const totp = verifyTotpCode(secret, code, row.lastUsedStep);
  if (totp.ok) {
    await db
      .update(userTotp)
      .set({ lastUsedStep: Number(totp.step) })
      .where(eq(userTotp.userId, userId));
    return { ok: true };
  }

  /* Recovery-code path: presented value is not a live TOTP — try it as
   * a one-time recovery code. */
  if (typeof code === 'string') {
    const hash = hashRecoveryCode(code);
    const remaining = (row.recoveryCodeHashes ?? []).filter((h) => h !== hash);
    if (remaining.length !== (row.recoveryCodeHashes ?? []).length) {
      await db
        .update(userTotp)
        .set({ recoveryCodeHashes: remaining })
        .where(eq(userTotp.userId, userId));
      return { ok: true };
    }
  }
  return { ok: false };
}
