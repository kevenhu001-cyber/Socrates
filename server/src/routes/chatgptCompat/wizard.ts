/**
 * ChatGPT first-party auth wizard emulation.
 *
 * Faithful port of the Python shim's wizard state machine: the client walks
 * login_or_signup_start → email_otp_verification → token_response, and each
 * step is a POST /api/first_party_authorize/next carrying the originating
 * page type plus its form data. Tokens are minted synthetically (see
 * tokens.ts); the OTP value is not verified in this preview-grade compat
 * layer — identity binds to whatever email the user enters.
 */
import type { Request, Response } from 'express';
import { bindScAlias, ensureCompatUser, userIdForScCookie } from './persistence.js';
import {
  COMPAT_CLIENT_ID,
  COMPAT_SCOPES,
  COMPAT_USER_ID,
  b64url,
  dpopJkt,
  jwkThumbprint,
  nowSeconds,
  randomToken,
  tokenResponsePayload,
  uuidHex,
  mintJwt,
  type CompatIdentity,
} from './tokens.js';

interface WizardSession {
  id: string;
  deviceId: string;
  nonce: string;
  state: string;
  email?: string;
  deviceJkt?: string;
}

const sessions = new Map<string, WizardSession>();

let lastSid = '';
let lastNonce = '';
let lastJkt = '';

export function currentSessionId(): string {
  return lastSid || `authsess_${uuidHex().slice(0, 20)}`;
}

function authSessionCookie(sess: WizardSession, userId?: string): string {
  const claims = mintJwt({
    session_id: sess.id,
    auth_session_logging_id: uuidHex(),
    source_surface_stable_id: sess.deviceId,
    ui_locales: 'en-US',
    openai_client_id: COMPAT_CLIENT_ID,
    app_name_enum: 'chat',
    ...(userId ? { compat_uid: userId } : {}),
    auth_session_affinity: b64url(JSON.stringify({ rc: 1 })),
  });
  return `auth-session-minimized=${claims}; Path=/; Max-Age=2700; SameSite=Lax; Secure; HttpOnly`;
}

export function scCookie(userId?: string): string {
  const value = userId ? `compat-${userId}` : `compat-${uuidHex()}`;
  return `oai-sc=${value}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
}

function tokenCookies(sess: WizardSession, userId?: string): string[] {
  return [
    authSessionCookie(sess, userId),
    scCookie(userId),
    `oai-did=${sess.deviceId}; Max-Age=31536000; Path=/; SameSite=Lax`,
    `oaicom-stable-id=${uuidHex()}; Max-Age=31536000; Path=/; Secure; SameSite=Lax`,
  ];
}

function setCookies(res: Response, cookies: string[]): void {
  for (const c of cookies) res.append('Set-Cookie', c);
}

function sessionIdFrom(req: Request): string {
  const cookie = req.headers.cookie ?? '';
  for (const part of cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('auth-session-minimized=')) {
      const tok = trimmed.slice('auth-session-minimized='.length);
      try {
        const payload = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString());
        return payload.session_id ?? 'unknown';
      } catch {
        return 'unknown';
      }
    }
  }
  return 'unknown';
}

function identityFor(email: string): CompatIdentity {
  return {
    userId: COMPAT_USER_ID,
    email,
    name: email.split('@')[0]?.replace(/^./, (c) => c.toUpperCase()) || 'Socrates',
  };
}

/** Public origin the client should talk back to — derived from the inbound
   request so dev (10.0.2.2:8443) and production (app.topodrive.top) both work. */
function hostFor(req: Request): string {
  return process.env.CHATGPT_COMPAT_PUBLIC_HOST || req.headers.host || '10.0.2.2:8443';
}

export function handleAuthorize(req: Request, res: Response): void {
  const sess: WizardSession = {
    id: `authsess_${uuidHex().slice(0, 20)}`,
    deviceId: (req.headers['oai-device-id'] as string) || 'dev',
    nonce: (req.query.nonce as string) || '',
    state: (req.query.state as string) || '',
  };
  sessions.set(sess.id, sess);
  lastSid = sess.id;
  setCookies(res, [
    authSessionCookie(sess),
    `oai-did=${sess.deviceId}; Path=/; Max-Age=31536000; SameSite=Lax`,
  ]);
  res.json({
    continue_url: `https://${hostFor(req)}/log-in-or-create-account`,
    method: 'GET',
    page: { type: 'login_or_signup_start', backstack_behavior: 'default' },
    'oai-client-auth-session': {
      session_id: sess.id,
      country_code_hint: 'US',
      promo: '',
      signup_source: '',
      auth_session_logging_id: uuidHex(),
      requested_oauth_scopes: COMPAT_SCOPES.split(' '),
      openai_client_id: COMPAT_CLIENT_ID,
      app_name_enum: 'chat',
      destination_app_name: 'ChatGPT Android App',
    },
    data: {},
  });
}

export async function handleAuthorizeNext(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as {
    origin_page_type?: string;
    data?: Record<string, unknown>;
  };
  const page = body.origin_page_type ?? '';
  const data = body.data ?? {};
  const sid = sessionIdFrom(req);
  const sess: WizardSession = sessions.get(sid) ?? {
    id: sid,
    deviceId: (req.headers['oai-device-id'] as string) || 'dev',
    nonce: '',
    state: '',
  };
  sessions.set(sid, sess);
  console.log(
    `[chatgpt-compat] authorize_next page=${page} sid=${sid} data=${JSON.stringify(data).slice(0, 200)}`,
  );

  if (page === 'login_or_signup_start' || page === 'login_start') {
    let raw = (data.email ?? data.username ?? data.login ?? '') as unknown;
    if (raw && typeof raw === 'object') {
      const rec = raw as Record<string, unknown>;
      raw = rec.email ?? rec.value ?? rec.text ?? '';
    }
    const email = String(raw).trim();
    if (!email.includes('@')) {
      res.json({
        type: 'login_start',
        backstack_behavior: 'default',
        data: { error: 'Enter a valid email.' },
      });
      return;
    }
    const allow = (process.env.CHATGPT_COMPAT_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (allow.length > 0 && !allow.includes(email.toLowerCase())) {
      res.json({
        type: 'login_start',
        backstack_behavior: 'default',
        data: { error: 'This deployment is restricted to invited accounts.' },
      });
      return;
    }
    sess.email = email;
    res.json({
      type: 'email_otp_verification',
      backstack_behavior: 'default',
      data: { masked_email: email },
    });
    return;
  }

  if (page === 'lookup_key_authentication') {
    const pk = (data.public_key ?? {}) as Record<string, string>;
    if (pk.x) {
      sess.deviceJkt = jwkThumbprint(pk);
    }
    res.json({ type: 'login_or_signup_start', backstack_behavior: 'default', data: {} });
    return;
  }

  if (
    page === 'email_otp_verification' ||
    page === 'about_you' ||
    page === 'contact_verification' ||
    page === 'login_password'
  ) {
    lastSid = sess.id;
    lastNonce = sess.nonce;
    lastJkt = dpopJkt(req.headers.dpop as string) || sess.deviceJkt || '';
    const email = sess.email || 'dev@socrates.local';
    const compatUser = await ensureCompatUser(email);
    const identity = compatUser
      ? { userId: compatUser.id, email: compatUser.email, name: compatUser.displayName }
      : identityFor(email);
    const scMatch = /(?:^|;\s*)oai-sc=compat-([^;\s]+)/.exec((req.headers.cookie ?? '') as string);
    if (scMatch) bindScAlias(scMatch[1], identity.userId);
    const payload = tokenResponsePayload(identity, sess.id, lastNonce, lastJkt);
    setCookies(res, tokenCookies(sess, identity.userId));
    res.json(payload);
    return;
  }

  res.json({ type: 'end', backstack_behavior: 'default' });
}

export function handlePhoneCodes(_req: Request, res: Response): void {
  res.json({
    country_code_hint: 'US',
    country_codes: [
      { dial_code: '+86', iso_code: 'CN' },
      { dial_code: '+1', iso_code: 'US' },
    ],
  });
}

export function handlePrepare(_req: Request, res: Response): void {
  const t = nowSeconds();
  const token = mintJwt(
    {
      conduit_uuid: uuidHex(),
      conduit_location: hostFor(req),
      cluster: 'socrates-compat',
      iat: t,
      exp: t + 60,
      turn_topic_id: null,
    },
    'conduit-compat',
  );
  res.json({ status: 'ok', conduit_token: token });
}

/**
 * Resolve the right oai-sc for a request: upgrade aliased cookies to the
 * user-bound value, mint only when absent, and never rotate a live cookie.
 */
export function scCookieFor(req: Request): string | null {
  const m = /(?:^|;\s*)oai-sc=compat-([^;\s]+)/.exec((req.headers.cookie ?? '') as string);
  const boundUser = m ? userIdForScCookie(m[1]) : null;
  if (boundUser) return scCookie(boundUser);
  return m ? null : scCookie();
}

export function handleSentinel(req: Request, res: Response): void {
  const token = randomToken(96) + randomToken(600);
  const sc = scCookieFor(req);
  if (sc) res.set('Set-Cookie', sc);
  res.json({ token, expire_after: 540, expire_at: nowSeconds() + 540 });
}
