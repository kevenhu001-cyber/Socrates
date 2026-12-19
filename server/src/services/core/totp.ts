import crypto from 'node:crypto';

/* RFC 6238 TOTP — SHA-1, 6 digits, 30-second step, ±1 step tolerance.
 * Implemented directly on node:crypto: the algorithm is ~40 lines and a
 * dedicated dependency would be the largest supply-chain surface in the
 * auth path for the smallest possible gain. */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const byte of buf) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(acc << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let acc = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const value = BASE32_ALPHABET.indexOf(ch);
    if (value < 0) throw new Error('Invalid base32 character');
    acc = (acc << 5) | value;
    bits += 5;
    if (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(secret: Buffer, counter: bigint): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(counter);
  const hmac = crypto.createHmac('sha1', secret).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

export function currentStep(timeMs = Date.now()): bigint {
  return BigInt(Math.floor(timeMs / 1000 / STEP_SECONDS));
}

export function totpCode(secretBase32: string, timeMs = Date.now()): string {
  return hotp(base32Decode(secretBase32), currentStep(timeMs));
}

/** otpauth:// URI for authenticator-app enrollment. */
export function otpauthUrl(secretBase32: string, accountName: string): string {
  const label = encodeURIComponent(`Socrates:${accountName}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: 'Socrates',
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export type TotpVerifyResult = { ok: true; step: bigint } | { ok: false };

/** Verify a 6-digit code against the secret, accepting the previous,
 * current and next step (clock drift). `lastUsedStep` blocks replay of
 * an already-accepted code. */
export function verifyTotpCode(
  secretBase32: string,
  code: unknown,
  lastUsedStep: number | null,
  timeMs = Date.now(),
): TotpVerifyResult {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return { ok: false };
  const secret = base32Decode(secretBase32);
  const step = currentStep(timeMs);
  for (const delta of [0n, -1n, 1n]) {
    const candidate = step + delta;
    if (lastUsedStep !== null && candidate <= BigInt(lastUsedStep)) continue;
    const expected = hotp(secret, candidate);
    /* Constant-time-ish compare: both sides are fixed-width digits. */
    let diff = 0;
    for (let i = 0; i < DIGITS; i++) diff |= expected.charCodeAt(i) ^ code.charCodeAt(i);
    if (diff === 0) return { ok: true, step: candidate };
  }
  return { ok: false };
}

/** One-time recovery codes: `xxxx-xxxx` groups from 20 random bytes →
 * 10 codes. Only SHA-256 hashes are ever persisted. */
export function generateRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const raw = crypto.randomBytes(5).toString('hex'); // 10 hex chars
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plain.push(code);
    hashes.push(crypto.createHash('sha256').update(code.toUpperCase()).digest('hex'));
  }
  return { plain, hashes };
}

export function hashRecoveryCode(code: string): string {
  return crypto
    .createHash('sha256')
    .update(code.trim().toUpperCase())
    .digest('hex');
}
