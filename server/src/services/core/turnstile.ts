import { BadRequest } from '../../lib/errors.js';

/* Cloudflare Turnstile bot check (ADR 0029).
 *
 * The widget is rendered by the client and produces a single-use token
 * posted alongside the request. Verification is a server-to-server call
 * to siteverify — the token is NEVER trusted client-side. When
 * TURNSTILE_SECRET_KEY is unset the check is a no-op so self-hosted and
 * dev deployments keep working without an account; production sets the
 * key and every covered endpoint enforces it.
 *
 * Failure policy: a missing/invalid token is a hard 400 (bots do not
 * retry politely), while a siteverify outage fails OPEN with a warning —
 * Turnstile is defense-in-depth on top of rate limits and lockouts, not
 * the only gate, so an unreachable verifier must not take login down. */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5_000;

export function turnstileEnabled(): boolean {
  return !!process.env.TURNSTILE_SECRET_KEY;
}

/* Kept for the middleware wrapper and tests; routes must go through
 * middleware/turnstile.ts so services stay HTTP-free. */

export async function verifyTurnstileToken(
  token: unknown,
  remoteIp: string | undefined,
): Promise<void> {
  if (!turnstileEnabled()) return;
  if (typeof token !== 'string' || !token) {
    throw new BadRequest('Bot verification required');
  }
  const secret = process.env.TURNSTILE_SECRET_KEY!;
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        response: token,
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (data.success === true) return;
    console.warn('[turnstile] verification failed:', data['error-codes']?.join(',') ?? 'unknown');
    throw new BadRequest('Bot verification failed');
  } catch (err) {
    if (err instanceof BadRequest) throw err;
    /* siteverify unreachable/timeout — fail open, the request still has
     * rate limiting, CSRF and credential checks behind it. */
    console.warn('[turnstile] siteverify error, failing open:', (err as Error).message);
  }
}
