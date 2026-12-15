import { describe, expect, it } from 'vitest';
import {
  ANDROID_NATIVE_TTL_MS,
  nativeLoginRequestExpired,
  parseNativeLoginRequest,
  validAndroidHandoff,
  validServerHandoffExpiry,
} from './nativeHandoff';

const state = 'a'.repeat(64);
const challenge = 'b'.repeat(43);
const code = 'c'.repeat(64);
const createdAt = 1_800_000_000_000;
const startQuery = `native_login=1&state=${state}&code_challenge=${challenge}&created_at=${createdAt}`;
const callback = `https://app.topodrive.top/auth/android/callback#code=${code}&state=${state}`;

describe('parseNativeLoginRequest', () => {
  it('accepts one well-formed Android browser request', () => {
    expect(parseNativeLoginRequest(new URLSearchParams(startQuery))).toEqual({
      state,
      codeChallenge: challenge,
      createdAt,
    });
  });

  it('rejects malformed or duplicated handoff parameters', () => {
    const cases = [
      '',
      'native_login=0',
      startQuery.replace(state, 'bad'),
      startQuery.replace(challenge, 'bad'),
      startQuery.replace(String(createdAt), 'bad'),
      `${startQuery}&state=${state}`,
      `${startQuery}&native_login=1`,
      `${startQuery}&created_at=${createdAt}`,
    ];
    for (const query of cases) {
      expect(parseNativeLoginRequest(new URLSearchParams(query)), query).toBeNull();
    }
  });
});

describe('nativeLoginRequestExpired', () => {
  it('rejects future and expired requests only', () => {
    const request = { state, codeChallenge: challenge, createdAt };
    expect(nativeLoginRequestExpired(request, createdAt)).toBe(false);
    expect(nativeLoginRequestExpired(request, createdAt + ANDROID_NATIVE_TTL_MS - 1)).toBe(false);
    expect(nativeLoginRequestExpired(request, createdAt + ANDROID_NATIVE_TTL_MS)).toBe(true);
    expect(nativeLoginRequestExpired(request, createdAt - 1)).toBe(true);
  });
});

describe('validAndroidHandoff', () => {
  it('accepts only the exact fixed callback with matching single-use fields', () => {
    expect(validAndroidHandoff(callback, state)).toBe(callback);
    const cases = [
      callback.replace('https://app.topodrive.top', 'https://evil.test'),
      callback.replace('/auth/android/callback', '/elsewhere'),
      callback.replace('#', '?x=1#'),
      `${callback}&extra=1`,
      `${callback}&state=${state}`,
      callback.replace(code, 'bad'),
      callback.replace('https://', 'socrates://'),
      callback.replace('https://app.topodrive.top', 'https://user@app.topodrive.top'),
    ];
    for (const value of cases) {
      expect(validAndroidHandoff(value, state), value).toBeNull();
    }
    expect(validAndroidHandoff(callback, 'd'.repeat(64))).toBeNull();
  });
});

describe('validServerHandoffExpiry', () => {
  it('requires a fresh expiry within the server code TTL plus clock slack', () => {
    const now = Date.now();
    expect(validServerHandoffExpiry(new Date(now + 60_000).toISOString(), now)).toBe(true);
    expect(validServerHandoffExpiry(new Date(now - 1).toISOString(), now)).toBe(false);
    expect(
      validServerHandoffExpiry(new Date(now + 5 * 60 * 1000 + 11_000).toISOString(), now),
    ).toBe(false);
    expect(validServerHandoffExpiry('invalid', now)).toBe(false);
    expect(validServerHandoffExpiry(undefined, now)).toBe(false);
  });
});
