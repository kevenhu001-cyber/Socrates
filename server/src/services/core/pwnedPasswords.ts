import crypto from 'node:crypto';
import { BadRequest } from '../../lib/errors.js';

/* HaveIBeenPwned k-anonymity password check (ADR 0029).
 *
 * Only the first 5 hex chars of the SHA-1 digest leave the server; the
 * range response lists every known suffix for that prefix, so the full
 * hash is never transmitted and the password itself is never sent.
 * Matching is exact-suffix against the locally computed digest.
 *
 * Policy: a confirmed breach REJECTS the password (commercial norm —
 * users pick breached passwords constantly). An unreachable API fails
 * OPEN: this is a hygiene check, not an availability dependency, and a
 * PwnedPasswords outage must not block registration. */

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MS = 4_000;

export async function assertPasswordNotBreached(password: string): Promise<void> {
  const sha1 = crypto.createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetch(`${RANGE_URL}${prefix}`, {
      headers: { 'User-Agent': 'socrates-auth/1.0', 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[hibp] range lookup HTTP ${res.status} — allowing password`);
      return;
    }
    const body = await res.text();
    for (const line of body.split('\n')) {
      const [candidate, count] = line.trim().split(':');
      if (candidate === suffix && count && Number(count) > 0) {
        throw new BadRequest(
          'This password appears in known data breaches — please choose a different one',
        );
      }
    }
  } catch (err) {
    if (err instanceof BadRequest) throw err;
    console.warn('[hibp] range lookup failed, allowing password:', (err as Error).message);
  }
}
