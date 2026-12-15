export const ANDROID_HANDOFF_ORIGIN = 'https://app.topodrive.top';
export const ANDROID_CALLBACK_PATH = '/auth/android/callback';
export const ANDROID_NATIVE_TTL_MS = 10 * 60 * 1000;
export const ANDROID_SERVER_CODE_TTL_MS = 5 * 60 * 1000;

const HEX = /^[a-f0-9]{64}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const CREATED_AT = /^\d{10,16}$/;

export interface NativeLoginRequest {
  state: string;
  codeChallenge: string;
  createdAt: number;
}

export function parseNativeLoginRequest(parameters: URLSearchParams): NativeLoginRequest | null {
  if (
    parameters.getAll('native_login').length !== 1 ||
    parameters.get('native_login') !== '1' ||
    parameters.getAll('state').length !== 1 ||
    parameters.getAll('code_challenge').length !== 1 ||
    parameters.getAll('created_at').length !== 1
  )
    return null;
  const state = parameters.get('state') ?? '';
  const codeChallenge = parameters.get('code_challenge') ?? '';
  const rawCreatedAt = parameters.get('created_at') ?? '';
  const createdAt = Number(rawCreatedAt);
  if (
    !HEX.test(state) ||
    !CHALLENGE.test(codeChallenge) ||
    !CREATED_AT.test(rawCreatedAt) ||
    !Number.isFinite(createdAt)
  ) {
    return null;
  }
  return { state, codeChallenge, createdAt };
}

export function nativeLoginRequestExpired(request: NativeLoginRequest, now = Date.now()): boolean {
  return request.createdAt > now || now - request.createdAt >= ANDROID_NATIVE_TTL_MS;
}

export function validAndroidHandoff(value: unknown, expectedState: string): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    const fragment = new URLSearchParams(url.hash.slice(1));
    if (
      url.origin !== ANDROID_HANDOFF_ORIGIN ||
      url.pathname !== ANDROID_CALLBACK_PATH ||
      url.search ||
      url.username ||
      url.password ||
      fragment.size !== 2 ||
      fragment.getAll('code').length !== 1 ||
      fragment.getAll('state').length !== 1 ||
      fragment.get('state') !== expectedState ||
      !HEX.test(fragment.get('code') ?? '')
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function validServerHandoffExpiry(value: unknown, now = Date.now()): boolean {
  const expiresAt = typeof value === 'string' ? Date.parse(value) : NaN;
  return (
    Number.isFinite(expiresAt) &&
    expiresAt > now &&
    expiresAt <= now + ANDROID_SERVER_CODE_TTL_MS + 10_000
  );
}
