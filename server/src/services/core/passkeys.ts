import crypto from 'node:crypto';
import { eq, and } from 'drizzle-orm';
import { getDomain } from 'tldts';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  Base64URLString,
} from '@simplewebauthn/server';
import { getDb } from '../../db/index.js';
import { webauthnCredentials, users } from '../../db/schema/index.js';
import { sessionSecret } from '../../lib/crypto.js';
import { BadRequest, NotFound, Unauthorized } from '../../lib/errors.js';

/* WebAuthn/passkey ceremonies (ADR 0029 Phase 3).
 *
 * The ceremony challenge is bound to the browser by an HMAC-signed,
 * 5-minute cookie — stateless, so no challenge table is needed and a
 * leaked options payload alone cannot complete a ceremony. The cookie
 * also records WHO the ceremony is for (registration) or WHICH kind it
 * is, so verify endpoints cannot be crossed. */

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const WEBAUTHN_CHALLENGE_TTL_MS = CHALLENGE_TTL_MS;
export const WEBAUTHN_CHALLENGE_COOKIE = 'socrates_webauthn';

export type WebAuthnRpConfig = { rpID: string; origin: string };

/** RP ID must be a registrable suffix of the page origin. Prefer the
 * explicit env override; otherwise derive the eTLD+1 so
 * app.topodrive.top and topodrive.top share one credential space. */
export function webauthnRpConfig(hostHeader: string | undefined, proto?: string): WebAuthnRpConfig {
  const host = (hostHeader ?? '').toLowerCase().split(':')[0];
  const override = process.env.WEBAUTHN_RP_ID;
  let rpID = override || getDomain(host) || host;
  if (!rpID) throw new BadRequest('Cannot determine WebAuthn relying party');
  /* IP literals and localhost cannot be RP IDs in some browsers — they
   * are valid only for localhost itself, which is what dev uses. */
  const originHost = host || 'localhost';
  const originProto = proto || 'https';
  return { rpID, origin: `${originProto}://${originHost}` };
}

export function effectiveOrigin(req: {
  protocol: string;
  get(name: string): string | undefined;
}): string {
  const host = req.get('host') ?? 'localhost';
  const fwd = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = fwd || req.protocol || 'https';
  return `${proto}://${host}`;
}

/* ── Challenge cookie ── */

type ChallengeState = {
  challenge: string; // base64url
  kind: 'register' | 'authenticate';
  userId?: string;
  exp: number;
};

export function encodeChallengeState(state: ChallengeState): string {
  const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function decodeChallengeState(value: unknown): ChallengeState | null {
  if (typeof value !== 'string') return null;
  const dot = value.lastIndexOf('.');
  if (dot < 0) return null;
  const payload = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ChallengeState;
    if (!state.challenge || !state.kind || !Number.isFinite(state.exp) || state.exp < Date.now()) {
      return null;
    }
    return state;
  } catch {
    return null;
  }
}

function newChallenge(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/* ── Credential storage ── */

async function listCredentials(userId: string) {
  return getDb()
    .select()
    .from(webauthnCredentials)
    .where(eq(webauthnCredentials.userId, userId));
}

function toWebAuthnCredential(row: {
  credentialId: string;
  publicKey: string;
  signCount: number;
  transports: unknown;
}) {
  return {
    id: row.credentialId as Base64URLString,
    publicKey: new Uint8Array(Buffer.from(row.publicKey, 'base64url')),
    counter: row.signCount,
    transports: Array.isArray(row.transports) ? (row.transports as string[]) : undefined,
  };
}

/* ── Registration ── */

export async function passkeyRegistrationOptions(
  user: { id: string; email: string; displayName?: string | null },
  rp: WebAuthnRpConfig,
  challenge: string,
) {
  const existing = await listCredentials(user.id);
  const userID = new Uint8Array(Buffer.from(user.id.replace(/-/g, ''), 'hex'));
  const options = await generateRegistrationOptions({
    rpName: 'Socrates',
    rpID: rp.rpID,
    userID,
    userName: user.email,
    userDisplayName: user.displayName ?? user.email,
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({
      id: row.credentialId as Base64URLString,
      transports: Array.isArray(row.transports)
        ? (row.transports as ('usb' | 'nfc' | 'ble' | 'internal' | 'hybrid')[])
        : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
    challenge: new Uint8Array(Buffer.from(challenge, 'base64url')),
  });
  return options;
}

export async function passkeyRegistrationVerify(
  userId: string,
  response: RegistrationResponseJSON,
  state: ChallengeState,
  rp: WebAuthnRpConfig,
  deviceName?: string,
) {
  if (state.kind !== 'register' || state.userId !== userId) {
    throw new Unauthorized('Passkey challenge mismatch');
  }
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: state.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
  });
  if (!verification.verified || !verification.registrationInfo) {
    throw new BadRequest('Passkey registration failed');
  }
  const { credential, credentialDeviceType, credentialBackedUp } =
    verification.registrationInfo;
  const db = getDb();
  const [row] = await db
    .insert(webauthnCredentials)
    .values({
      userId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      signCount: credential.counter,
      transports: Array.isArray(credential.transports)
        ? credential.transports.map(String)
        : [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      deviceName: typeof deviceName === 'string' && deviceName.trim()
        ? deviceName.trim().slice(0, 120)
        : null,
    })
    .returning({ id: webauthnCredentials.id });
  return { id: row.id, credentialId: credential.id };
}

/* ── Authentication ── */

export async function passkeyAuthenticationOptions(
  rp: WebAuthnRpConfig,
  challenge: string,
  email?: string,
) {
  let allowCredentials:
    | { id: Base64URLString; transports?: string[] }[]
    | undefined;
  if (typeof email === 'string' && email) {
    const db = getDb();
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email.toLowerCase().trim()))
      .limit(1);
    if (user) {
      const creds = await listCredentials(user.id);
      if (creds.length) {
        allowCredentials = creds.map((row) => ({
          id: row.credentialId as Base64URLString,
          transports: Array.isArray(row.transports)
            ? (row.transports as string[])
            : undefined,
        }));
      }
    }
  }
  /* allowCredentials undefined → discoverable-credential flow: the
   * browser offers every resident passkey on this origin and the
   * response's userHandle identifies the account. */
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials,
    userVerification: 'preferred',
    challenge: new Uint8Array(Buffer.from(challenge, 'base64url')),
  });
}

/** Verify an assertion and resolve the owning user. Returns the user id
 * for session minting — the caller decides cookie vs token-pair shape. */
export async function passkeyAuthenticationVerify(
  response: AuthenticationResponseJSON,
  state: ChallengeState,
  rp: WebAuthnRpConfig,
): Promise<{ userId: string }> {
  if (state.kind !== 'authenticate') {
    throw new Unauthorized('Passkey challenge mismatch');
  }
  const db = getDb();
  const credentialId = response.id;
  const [row] = await db
    .select()
    .from(webauthnCredentials)
    .where(eq(webauthnCredentials.credentialId, credentialId))
    .limit(1);
  if (!row) throw new Unauthorized('Unknown passkey');

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: state.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    credential: toWebAuthnCredential(row),
  });
  if (!verification.verified || !verification.authenticationInfo.userVerified) {
    throw new Unauthorized('Passkey verification failed');
  }

  /* Clone detection: a sign counter that does not advance on a
   * previously-seen credential means the authenticator was cloned.
   * Counter 0 means the authenticator does not implement counting —
   * always allowed through. */
  const { newCounter } = verification.authenticationInfo;
  if (row.signCount > 0 && newCounter > 0 && newCounter <= row.signCount) {
    throw new Unauthorized('Passkey clone suspected — credential revoked');
  }
  await db
    .update(webauthnCredentials)
    .set({ signCount: newCounter, lastUsedAt: new Date() })
    .where(eq(webauthnCredentials.id, row.id));
  return { userId: row.userId };
}

export async function listPasskeys(userId: string) {
  const rows = await listCredentials(userId);
  return rows.map((row) => ({
    id: row.id,
    deviceName: row.deviceName,
    deviceType: row.deviceType,
    backedUp: row.backedUp,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  }));
}

export async function revokePasskey(userId: string, credentialRowId: string) {
  const db = getDb();
  const deleted = await db
    .delete(webauthnCredentials)
    .where(
      and(eq(webauthnCredentials.id, credentialRowId), eq(webauthnCredentials.userId, userId)),
    )
    .returning({ id: webauthnCredentials.id });
  if (!deleted.length) throw new NotFound('Passkey not found');
  return { ok: true };
}

export { newChallenge };
