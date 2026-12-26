/**
 * ChatGPT-protocol token minting for the compat layer.
 *
 * The rebuilt ChatGPT Android client validates token *shape*, not issuer:
 * signatures are never verified against a real OpenAI key (the client only
 * parses claims). These JWTs are therefore self-signed with a deterministic
 * digest stand-in — sufficient for the protocol contract, useless anywhere
 * else. See docs/BACKEND_ALIGNMENT.md in the reconstruction repo.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const COMPAT_CLIENT_ID = 'app_xwBKzt04752TTSfXnki17hmB';
export const COMPAT_SCOPES =
  'email model.read model.request offline_access openid organization.read organization.write profile';
export const COMPAT_USER_ID = 'user-socratesShim';
export const COMPAT_ACCOUNT_ID = '414b6dad-5dfa-44d5-99cd-747a4b30bd47';

export function b64url(data: Buffer | string): string {
  return Buffer.from(data).toString('base64url');
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** Unsigned-shape JWT: header/payload are real, signature is a deterministic digest. */
export function mintJwt(claims: Record<string, unknown>, kid = 'compat-key-1'): string {
  const header = { alg: 'RS256', kid, typ: 'JWT' };
  const sig = b64url(
    Buffer.concat([
      createHash('sha256').update(JSON.stringify(claims)).digest(),
      createHash('sha256').update(JSON.stringify(claims)).digest(),
    ]),
  );
  return `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}.${sig}`;
}

export function jwkThumbprint(jwk: Record<string, string>): string {
  const canon: Record<string, string> = {};
  for (const k of ['crv', 'kty', 'x', 'y']) {
    if (jwk[k]) canon[k] = jwk[k];
  }
  const ordered = Object.keys(canon)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${JSON.stringify(canon[k])}`)
    .join(',');
  return createHash('sha256').update(`{${ordered}}`).digest('base64url');
}

/** Extract the JWK thumbprint from a DPoP header JWT, if present. */
export function dpopJkt(dpopHeader: string | undefined): string {
  if (!dpopHeader) return '';
  try {
    const head = dpopHeader.split('.')[0];
    const parsed = JSON.parse(Buffer.from(head, 'base64url').toString());
    if (parsed?.jwk) return jwkThumbprint(parsed.jwk);
  } catch {
    /* empty-catch: intentional — Use the same fallback for an unreadable header as for an absent one. */
  }
  return '';
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function uuidHex(): string {
  return randomUUID().replace(/-/g, '');
}

export interface CompatIdentity {
  userId: string;
  email: string;
  name: string;
}

export function makeAccessToken(
  identity: CompatIdentity,
  sessionId: string,
  jkt: string,
): string {
  const t = nowSeconds();
  return mintJwt({
    'https://api.openai.com/auth': {
      user_id: identity.userId,
      poid: 'org-socrates',
      groups: [],
      chatgpt_data_residency: 'no_constraint',
      chatgpt_compute_residency: 'no_constraint',
      amr: ['pop'],
    },
    auth_provider: 'device_key',
    pwd_auth_time: t * 100,
    session_id: sessionId,
    cnf: { jkt: jkt || b64url(createHash('sha256').update('compat-dpop').digest()).slice(0, 43) },
    scp: COMPAT_SCOPES.split(' '),
    sub: `socrates|${identity.userId}`,
    aud: ['https://api.openai.com/v1'],
    client_id: COMPAT_CLIENT_ID,
    iss: 'https://auth.openai.com',
    iat: t,
    nbf: t,
    exp: t + 864000,
    jti: uuidHex(),
  });
}

export function makeIdToken(
  identity: CompatIdentity,
  sessionId: string,
  nonce: string,
): string {
  const t = nowSeconds();
  return mintJwt({
    'https://api.openai.com/auth': {
      user_id: identity.userId,
      groups: [],
      organizations: [
        { id: 'org-socrates', title: 'Personal', role: 'owner', is_default: true },
      ],
    },
    name: identity.name,
    email: identity.email,
    sub: `socrates|${identity.userId}`,
    auth_provider: 'device_key',
    nonce: nonce || uuidHex(),
    sid: sessionId,
    auth_time: t,
    rat: t,
    at_hash: b64url(createHash('sha256').update('at').digest()).slice(0, 22),
    amr: ['pop'],
    aud: COMPAT_CLIENT_ID,
    azp: COMPAT_CLIENT_ID,
    iss: 'https://auth.openai.com',
    iat: t,
    nbf: t,
    exp: t + 864000,
  });
}

/**
 * The wizard token_response payload. Both snake_case and camelCase keys are
 * emitted: the client's kotlinx deserializer uses camelCase field names with
 * a snake_case naming strategy, and the activation chain reads both shapes
 * depending on the code path (empirically required — see BACKEND_ALIGNMENT).
 */
export function tokenResponsePayload(
  identity: CompatIdentity,
  sessionId: string,
  nonce: string,
  jkt: string,
): Record<string, unknown> {
  const accessToken = makeAccessToken(identity, sessionId, jkt);
  const idToken = makeIdToken(identity, sessionId, nonce);
  const t = nowSeconds();
  const refresh = `rt.1.${uuidHex()}${uuidHex()}`;
  const shaped: Record<string, unknown> = {
    access_token: accessToken,
    accessToken,
    token_type: 'DPoP',
    tokenType: 'DPoP',
    expires_in: 864000,
    expiresIn: 864000,
    scope: COMPAT_SCOPES,
    id_token: idToken,
    idToken,
    earliest_refresh_at: t + 777600,
    earliestRefreshAt: t + 777600,
    refresh_token: refresh,
    refreshToken: refresh,
  };
  return {
    type: 'token_response',
    backstack_behavior: 'default',
    payload: { token_response: shaped },
  };
}
