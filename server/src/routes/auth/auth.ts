import { Router } from 'express';
import type { Request, Response, CookieOptions } from 'express';
import { randomBytes, createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { eq, and, gt, inArray, sql } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { authSessions, users, userIdentities } from '../../db/schema/index.js';
import { buildMobileTokenPair } from '../../services/core/auth.js';
import { setCsrfToken, setCsrfCookie, clearCsrfCookie } from '../../middleware/csrf.js';
import { requireAuth, requireMobileBearer, requestCredential } from '../../middleware/auth.js';
import { authLimiter, codeLoginLimiter, mobileEmailLimiter, mobileIpLimiter, resetLimiter } from '../../middleware/rateLimit.js';
import * as authService from '../../services/core/auth.js';
import { audit } from '../../middleware/audit.js';
import { requireTurnstile } from '../../middleware/turnstile.js';
import { turnstileEnabled } from '../../services/core/turnstile.js';
import * as mfaService from '../../services/core/mfa.js';
import {
  shouldUseSharedDomain,
  SHARED_COOKIE_DOMAIN,
  sessionCookieName,
  refreshCookieName,
  csrfCookieName,
  isCloudRuntime,
} from '../../lib/cookieEnv.js';
import { hashPassword, sessionSecret, sha256Hex } from '../../lib/crypto.js';

/* HMAC key for signing OAuth state parameters — derived from
   SESSION_SECRET so it stays consistent across restarts without
   introducing a separate env var. */
function signOAuthState(payload: unknown) {
  const nonce = randomBytes(16).toString('hex');
  const full = {
    ...(typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>)
      : {}),
    nonce,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = createHmac('sha256', sessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}
type OAuthState = { returnTo?: string; nonce?: string; mobileRedirectUri?: string; clientNonce?: string };
function verifyOAuthState(state: unknown): OAuthState | null {
  if (typeof state !== 'string') return null;
  const dot = state.lastIndexOf('.');
  if (dot < 0) return null;
  const encoded = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expected = createHmac('sha256', sessionSecret()).update(encoded).digest('base64url');
  // Constant-time comparison to prevent timing attacks
  if (sig.length !== expected.length) return null;
  const valid = timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!valid) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const router = Router();

/**
 * Returns cookie options for session cookies.
 *
 * We set `domain: '.topodrive.top'` in production so the cookie is shared
 * across *.topodrive.top subdomains — the SPA (app.topodrive.top) and the
 * marketing site (topodrive.top) both need to read the session for pages
 * like /account and /profile.
 *
 * SameSite stays at `lax` (not `strict`) because OAuth callbacks arrive as
 * cross-site top-level navigations (github.com → app.topodrive.top/.../callback)
 * and would not carry the session cookie under `strict`. Combined with the
 * cookie's HttpOnly flag and the CSRF double-submit middleware, `lax` is
 * the strongest setting that still allows the OAuth flow to function.
 *
 * The potential conflict with a host-only cookie is handled by always
 * calling `clearSidCookie(res)` BEFORE setting a new one, which deletes
 * BOTH the host-only and domain variants. This ensures there is never
 * more than one `sid` cookie in the browser at any time.
 */
function getSessionCookieOptions(req: Request, maxAgeMs?: number): CookieOptions {
  const isProd = shouldUseSharedDomain(req);
  const base: CookieOptions = {
    httpOnly: true,
    secure: isProd || isCloudRuntime(),
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs ?? 7 * 24 * 60 * 60 * 1000,
  };
  if (isProd) {
    return { ...base, domain: SHARED_COOKIE_DOMAIN };
  }
  return base;
}

/** The rt cookie mirrors the sid cookie's domain/path rules but lives
 *  90 days — its absolute lifetime is enforced server-side by the
 *  family row's expires_at, the cookie maxAge is only a client hint. */
function getRefreshCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  return getSessionCookieOptions(req, maxAgeMs);
}

/** Set the sid + rt cookie pair for a freshly issued browser session.
 *  Exported for the MFA/passkey completion routes in security.ts. */
export function setSessionCookies(
  req: Request,
  res: Response,
  session: authService.IssuedBrowserSession,
) {
  clearSessionCookies(res, req);
  res.cookie(sessionCookieName(), session.sid, getSessionCookieOptions(req));
  res.cookie(
    refreshCookieName(),
    session.refreshToken,
    getRefreshCookieOptions(req, 90 * 24 * 60 * 60 * 1000),
  );
}

/**
 * Clear ALL variants of the session cookies (host-only and domain) so
 * there's never a duplicate-cookie conflict. Browser cookie-parser uses
 * the first value when multiple cookies with the same name exist.
 */
function clearSessionCookies(res: Response, req: Request) {
  clearSidCookie(res, req);
  res.clearCookie(refreshCookieName(), { path: '/', secure: isCloudRuntime() });
  if (shouldUseSharedDomain(req)) {
    res.clearCookie(refreshCookieName(), {
      path: '/',
      domain: SHARED_COOKIE_DOMAIN,
    });
  }
}

/**
 * Clear ALL variants of the `sid` cookie (host-only and domain) so there's
 * never a duplicate-cookie conflict. Browser cookie-parser uses the first
 * value when multiple cookies with the same name exist.
 */
function clearSidCookie(res: Response, req: Request) {
  res.clearCookie(sessionCookieName(), { path: '/', secure: isCloudRuntime() });
  // Clear the domain variant from previous code versions that used
  // `domain: '.topodrive.top'` — it may still persist in user browsers.
  if (shouldUseSharedDomain(req)) {
    res.clearCookie(sessionCookieName(), { path: '/', domain: SHARED_COOKIE_DOMAIN });
  }
}

/** Request metadata persisted on session rows for the management UI.
 *  Exported for the MFA/passkey completion routes in security.ts. */
export function sessionMeta(req: Request): authService.BrowserSessionMeta {
  return { userAgent: req.get('user-agent') ?? null, ip: req.ip ?? null };
}

/** Complete a consumed native WebView hand-off without ever retaining the
 * capability in a response body, cache, or referrer. Kept separate from the
 * database read so this security-sensitive response contract is testable. */
export function redirectMobileWebSession(
  req: Request,
  res: Response,
  session: authService.IssuedBrowserSession,
  target: authService.EmbeddedMobileTarget,
) {
  setSessionCookies(req, res, session);
  setCsrfCookie(res, req);
  const destination = new URL('/', `${req.protocol}://${req.get('host')}`);
  destination.searchParams.set('mobile_target', target);
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');
  return res.redirect(302, destination.pathname + destination.search);
}

router.get('/csrf-token', setCsrfToken);
const HANDOFF_ORIGIN = 'https://app.topodrive.top';
const HANDOFF_TTL_MS = 5 * 60 * 1000;
function noHandoffCache(res: Response) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
  });
}
function validHex64(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}
function exactOrigin(req: Request) {
  return (
    req.get('origin') === `${req.protocol}://${req.get('host')}` &&
    req.get('origin') === HANDOFF_ORIGIN
  );
}
function strictBrowserCsrf(req: Request) {
  const header = req.get('x-csrf-token');
  const cookie = req.cookies?.[csrfCookieName()];
  if (typeof header !== 'string' || typeof cookie !== 'string' || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(cookie);
  return a.length === b.length && timingSafeEqual(a, b);
}
router.post('/mobile/browser/authorize', authLimiter, async (req, res, next) => {
  noHandoffCache(res);
  try {
    const sid = req.cookies?.[sessionCookieName()];
    if (
      !exactOrigin(req) ||
      !strictBrowserCsrf(req) ||
      typeof sid !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sid) ||
      req.headers.authorization !== undefined
    )
      return res.status(403).json({ error: 'handoff_unavailable' });
    const { state, codeChallenge } = req.body ?? {};
    if (
      !validHex64(state) ||
      typeof codeChallenge !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)
    )
      return res.status(400).json({ error: 'handoff_unavailable' });
    const db = getDb();
    const [session] = await db
      .select({ userId: authSessions.userId })
      .from(authSessions)
      .where(
        and(
          inArray(authSessions.token, authService.storedTokenCandidates(sid)),
          inArray(authSessions.kind, ['browser', 'browser_access']),
          gt(authSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!session) return res.status(401).json({ error: 'handoff_unavailable' });
    const code = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);
    const hash = createHash('sha256').update(code).digest('hex');
    /* nh.* stays plaintext by design (see schema comment): the exchange
     * reconstructs 'nh.' || challenge || '.' || sha256(code) in SQL to
     * consume it atomically, and the 5-minute single-use value is not
     * worth a composite-column lookup. */
    await db.insert(authSessions).values({
      token: `nh.${codeChallenge}.${hash}`,
      userId: session.userId,
      kind: 'handoff',
      expiresAt,
    });
    const url = `${HANDOFF_ORIGIN}/auth/android/callback#code=${code}&state=${state}`;
    return res.json({ url, expiresAt: expiresAt.toISOString() });
  } catch (err) {
    next(err);
  }
});
router.post('/mobile/browser/exchange', authLimiter, async (req, res, next) => {
  noHandoffCache(res);
  try {
    const { code, codeVerifier } = req.body ?? {};
    const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
    if (
      typeof code !== 'string' ||
      !/^[a-f0-9]{64}$/.test(code) ||
      typeof codeVerifier !== 'string' ||
      !verifierPattern.test(codeVerifier)
    )
      return res.status(400).json({ error: 'invalid_handoff' });
    const challenge = Buffer.from(
      createHash('sha256').update(codeVerifier, 'ascii').digest('base64url'),
    );
    const expectedChallenge = challenge.toString('ascii');
    const digest = createHash('sha256').update(code).digest('hex');
    const db = getDb();
    const [consumed] = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(authSessions)
        .where(
          and(
            eq(authSessions.token, sql`'nh.' || ${expectedChallenge} || '.' || ${digest}`),
            gt(authSessions.expiresAt, new Date()),
          ),
        )
        .returning({ userId: authSessions.userId });
      if (!rows.length) return [];
      const pair = buildMobileTokenPair();
      await tx.insert(authSessions).values([
        {
          token: sha256Hex(pair.accessToken),
          userId: rows[0].userId,
          kind: 'mobile_access',
          pairId: pair.pairId,
          expiresAt: pair.accessExpiresAt,
        },
        {
          token: sha256Hex(pair.refreshToken),
          userId: rows[0].userId,
          kind: 'mobile_refresh',
          pairId: pair.pairId,
          expiresAt: pair.refreshExpiresAtDate,
        },
      ]);
      return [{ userId: rows[0].userId, pair }];
    });
    if (!consumed) return res.status(400).json({ error: 'invalid_handoff' });
    return res.json({
      accessToken: consumed.pair.accessToken,
      refreshToken: consumed.pair.refreshToken,
      expiresAt: consumed.pair.expiresAt,
      refreshExpiresAt: consumed.pair.refreshExpiresAt,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, requireTurnstile, audit('register'), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const result = await authService.register(email, password);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/* ─── Resend verification email (no password required) ─── */
router.post('/resend-verification', authLimiter, async (req, res, next) => {
  try {
    const { email } = req.body;
    const result = await authService.resendVerification(email);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/* ─── Login ─── */
router.post('/login',
  authLimiter,
  requireTurnstile,
  audit('login', (req) => ({ email: req.body?.email })),
  async (req, res, next) => {
    try {
      const { email, password } = req.body;
      const result = await authService.login(email, password, sessionMeta(req));
      if (result.mfaToken) {
        return res.json({ user: result.user, mfaRequired: true, mfaToken: result.mfaToken });
      }
      setSessionCookies(req, res, result.session!);
      // Seed the CSRF cookie so the first state-changing request after login
      // doesn't fail with "CSRF token required".
      setCsrfCookie(res, req);
      return res.json({ user: result.user });
    } catch (err) {
      next(err);
    }
  },
);

/* ─── Mobile bearer-token contract ─────────────────────────────
 *
 * React Native cannot rely on browser cookie persistence, so it receives a
 * short-lived bearer credential plus a rotating opaque refresh credential.
 * These routes intentionally sit beside the cookie flow rather than changing
 * it: browser clients retain their CSRF-protected sid session unchanged.
 */
router.post(
  '/mobile/login',
  authLimiter,
  audit('login:mobile', (req) => ({ email: req.body?.email })),
  async (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      const result = await authService.loginMobile(email, password);
      if (result.mfaToken) {
        return res.json({
          user: result.user,
          mfaRequired: true,
          mfaToken: result.mfaToken,
        });
      }
      const tokens = await authService.createMobileTokenPair(result.user.id);
      return res.json({ user: result.user, ...tokens });
    } catch (err) {
      next(err);
    }
  },
);

/* Exported only for the no-DB route-shape contract test.  Keeping the list
 * close to route registration makes accidental mobile API removal visible in
 * CI before a device discovers it as a 404. */
export const MOBILE_AUTH_ROUTE_PATHS = [
  '/mobile/login',
  '/mobile/send-code',
  '/mobile/register',
  '/mobile/refresh',
  '/mobile/login-with-code',
  '/mobile/verify',
  '/mobile/logout',
  '/mobile/mfa/verify',
  '/mobile/web-session',
  '/mobile/web-session/consume',
  '/mobile/oauth/exchange',
  '/mobile/browser/authorize',
  '/mobile/browser/exchange',
] as const;

/* Native email-code issue + registration. These sit beside the Turnstile-
 * gated browser endpoints: a native client cannot render the challenge, so
 * the abuse budget is enforced with layered per-email/per-IP rate limits
 * instead (see rateLimit.ts). The underlying services never reveal whether
 * an address is registered, so the response shape is constant. */
router.post('/mobile/send-code', mobileEmailLimiter, mobileIpLimiter, async (req, res, next) => {
  try {
    await authService.sendCode(req.body?.email);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/register', mobileEmailLimiter, mobileIpLimiter, audit('register'), async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};
    const result = await authService.register(email, password);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/refresh', authLimiter, async (req, res, next) => {
  try {
    const tokens = await authService.refreshMobileTokenPair(req.body?.refreshToken);
    return res.json(tokens);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/mobile/login-with-code',
  codeLoginLimiter,
  audit('login:mobile-code', (req) => ({ email: req.body?.email })),
  async (req, res, next) => {
    try {
      const { email, code } = req.body || {};
      const result = await authService.loginWithCodeMobile(email, code);
      if (result.mfaToken) {
        return res.json({
          user: result.user,
          mfaRequired: true,
          mfaToken: result.mfaToken,
        });
      }
      const tokens = await authService.createMobileTokenPair(result.user.id);
      return res.json({ user: result.user, ...tokens });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/mobile/verify', authLimiter, async (req, res, next) => {
  try {
    const result = await authService.verifyEmailMobile(req.query.token as string);
    const tokens = await authService.createMobileTokenPair(result.user.id);
    return res.json({ user: result.user, ...tokens });
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/logout', authLimiter, async (req, res, next) => {
  try {
    await authService.logoutMobile(req.body?.refreshToken);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/web-session', requireMobileBearer, async (req, res, next) => {
  try {
    const webSession = await authService.createMobileWebSession(req.userId!, req.body?.target);
    const origin = `${req.protocol}://${req.get('host')}`;
    const url = new URL('/api/auth/mobile/web-session/consume', origin);
    url.searchParams.set('token', webSession.token);
    return res.json({ url: url.toString(), expiresAt: webSession.expiresAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

/* This is the only endpoint that puts a one-time capability in a URL. It
 * consumes it atomically, sets the normal HttpOnly sid cookie, and redirects
 * to a strictly allow-listed SPA target. The long-lived mobile bearer token
 * never enters a WebView URL or browser history. */
router.get('/mobile/web-session/consume', async (req, res, next) => {
  try {
    const { userId, target } = await authService.consumeMobileWebSession(req.query.token);
    const session = await authService.createBrowserSession(userId, sessionMeta(req));
    return redirectMobileWebSession(req, res, session, target);
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/mfa/verify', authLimiter, async (req, res, next) => {
  try {
    const { mfaToken, code } = req.body ?? {};
    const userId = mfaService.verifyMfaToken(mfaToken);
    if (!userId) return res.status(401).json({ error: 'Invalid or expired MFA token' });
    const second = await mfaService.authenticateSecondFactor(userId, code);
    if (!second.ok) return res.status(401).json({ error: 'Invalid authentication code' });
    const [userRow] = await getDb().select().from(users).where(eq(users.id, userId)).limit(1);
    if (!userRow) return res.status(401).json({ error: 'Invalid or expired MFA token' });
    const tokens = await authService.createMobileTokenPair(userId);
    return res.json({ user: authService.publicUser(userRow), ...tokens });
  } catch (err) {
    next(err);
  }
});

router.post('/mobile/oauth/exchange', authLimiter, async (req, res, next) => {
  try {
    const tokens = await authService.exchangeMobileOAuthToken(req.body?.exchangeToken);
    return res.json(tokens);
  } catch (err) {
    next(err);
  }
});

/* ─── Me (authenticated) ─── */
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await authService.getMe(req.userId!);
    /* Hosting platforms derive these headers from the visitor IP. Keep the
       field ephemeral (not persisted on the account) and validate it as an
       IANA zone before the client uses it for time-aware greetings. */
    const rawTimeZone = [
      req.get('x-vercel-ip-timezone'),
      req.get('cloudfront-viewer-time-zone'),
      req.get('cf-timezone'),
      req.get('x-geo-timezone'),
    ].find(Boolean);
    let timeZone: string | null = null;
    if (rawTimeZone) {
      try {
        const candidate = decodeURIComponent(rawTimeZone).trim();
        new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format();
        timeZone = candidate;
      } catch {
        /* empty-catch: intentional — malformed or unsupported zone; the browser fallback wins */
      }
    }
    return res.json({ user: { ...user, timeZone } });
  } catch (err) {
    next(err);
  }
});

/* ─── Logout ─── */
router.post('/logout', audit('logout'), async (req, res, next) => {
  try {
    const sid = req.cookies?.[sessionCookieName()];
    await authService.logout(sid);
    // Clear ALL cookie variants so there's no stale state in the browser
    clearSessionCookies(res, req);
    clearCsrfCookie(res, req);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Verify email ─── */
router.get('/verify', async (req, res, next) => {
  try {
    const { token } = req.query;
    const result = await authService.verifyEmail(token as string, sessionMeta(req));
    setSessionCookies(req, res, result.session);
    setCsrfCookie(res, req);
    /* The session object carries raw credentials — it must never reach
     * the response body; the cookies are the only delivery channel. */
    return res.json({ user: result.user });
  } catch (err) {
    next(err);
  }
});

/* ─── Send login code ─── */
router.post('/send-code', authLimiter, requireTurnstile, async (req, res, next) => {
  try {
    const { email } = req.body;
    await authService.sendCode(email);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Login with code ─── */
router.post('/login-with-code', codeLoginLimiter, requireTurnstile, async (req, res, next) => {
  try {
    const { email, code } = req.body;
    const result = await authService.loginWithCode(email, code, sessionMeta(req));
    if (result.mfaToken) {
      return res.json({ user: result.user, mfaRequired: true, mfaToken: result.mfaToken });
    }
    setSessionCookies(req, res, result.session!);
    setCsrfCookie(res, req);
    return res.json({ user: result.user });
  } catch (err) {
    next(err);
  }
});

/* ─── Forgot password ─── */
router.post('/forgot-password', authLimiter, requireTurnstile, async (req, res, next) => {
  try {
    const { email } = req.body;
    await authService.forgotPassword(email);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Reset info ─── */
router.get('/reset-info', async (req, res, next) => {
  try {
    const { token } = req.query;
    const info = await authService.getResetInfo(token as string);
    return res.json(info);
  } catch (err) {
    next(err);
  }
});

/* ─── Reset password ─── */
router.post('/reset-password', resetLimiter, async (req, res, next) => {
  try {
    const { token, password } = req.body;
    await authService.resetPassword(token, password);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Change password (authenticated) ─── */
router.post('/password', requireAuth, authLimiter, async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body;
    /* Keep the currently authenticated credential alive, whether it is the
     * browser sid or the mobile ma.* bearer.  For mobile, the auth service
     * recognizes the pair id and preserves its matching refresh token too;
     * otherwise a successful password change would immediately invalidate
     * the app that initiated it. */
    const currentCredential = requestCredential(req)?.token;
    await authService.changePassword(req.userId!, oldPassword, newPassword, currentCredential);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Delete account ─── */
router.delete('/account', requireAuth, authLimiter, async (req, res, next) => {
  try {
    await authService.deleteAccount(req.userId!, req.user?.email);
    clearSessionCookies(res, req);
    clearCsrfCookie(res, req);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Browser session refresh (ADR 0029) ───
 * The SPA calls this when an API request 401s on an expired sid. The rt
 * cookie is the only credential accepted; the endpoint rotates BOTH
 * credentials atomically and reuse of a spent rt revokes the family. */
router.post('/refresh', authLimiter, async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[refreshCookieName()];
    const session = await authService.refreshBrowserSession(refreshToken, sessionMeta(req));
    setSessionCookies(req, res, session);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ─── Session management ─── */
router.get('/sessions', requireAuth, async (req, res, next) => {
  try {
    const credential = requestCredential(req)?.token ?? null;
    const sessions = await authService.listBrowserSessions(req.userId!, credential);
    return res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

router.delete('/sessions/:id', requireAuth, authLimiter, async (req, res, next) => {
  try {
    const ok = await authService.revokeBrowserSession(req.userId!, String(req.params.id));
    if (!ok) return res.status(404).json({ error: 'Session not found' });
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* Sign out every OTHER browser session; the caller's own family survives. */
router.delete('/sessions', requireAuth, authLimiter, async (req, res, next) => {
  try {
    const credential = requestCredential(req)?.token ?? null;
    const revoked = await authService.revokeOtherBrowserSessions(req.userId!, credential);
    return res.json({ ok: true, revoked });
  } catch (err) {
    next(err);
  }
});

/* ─── Turnstile public config ───
 * The sitekey is public by design (it ships in page HTML anyway); the
 * secret never leaves the server. Clients fetch this once and render
 * the widget only when enabled — self-hosted deployments without
 * TURNSTILE_SECRET_KEY get {enabled:false} and skip the widget. */
router.get('/turnstile-config', (_req, res) => {
  const siteKey = process.env.TURNSTILE_SITE_KEY;
  return res.json({
    enabled: turnstileEnabled() && typeof siteKey === 'string' && siteKey.length > 0,
    siteKey: turnstileEnabled() && siteKey ? siteKey : null,
  });
});

/* ─── OAuth provider availability ───
 * Lets the client hide sign-in buttons for providers this deployment
 * did not configure, instead of bouncing the user through a failed
 * OAuth round-trip. */
router.get('/providers', (_req, res) => {
  return res.json({
    github: !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CALLBACK_URL),
    google: !!(process.env.GOOGLE_CLIENT_ID && googleCallbackUrl()),
  });
});

/* ─── Identifier-first login discovery (ADR 0029) ───
 * The client submits an email and gets back which sign-in methods the
 * account supports, so the UI can render password / passkey / OAuth
 * choices instead of guessing. Existence itself is intentionally
 * revealed (Slack/Notion do the same); rate limiting bounds probing. */
router.post('/methods', authLimiter, async (req, res, next) => {
  try {
    const methods = await authService.getLoginMethods(req.body?.email);
    return res.json(methods);
  } catch (err) {
    next(err);
  }
});

/* ─── OAuth GitHub start ─── */
/* M5 audit fix. The previous
 * safeReturnTo accepted any same-origin path. That still allows
 * a crafted OAuth flow to bounce the user into sensitive internal
 * routes (e.g. `/api/account/export`, `/oauth/github/start` again,
 * `/api/auth/logout` as a forced logout, etc). Restrict the
 * redirect target to a small allow-list of SPA-facing prefixes
 * the front-end actually uses. Anything else falls back to '/'. */
const RETURN_TO_ALLOWLIST = [
  '/',
  '/app',
  '/chat',
  '/projects',
  '/shares',
  '/settings',
  '/exam',
  '/tutor',
  '/account',
];
function safeReturnTo(input: unknown) {
  if (typeof input !== 'string') return '/';
  if (input.length > 512) return '/';
  // Reject protocol-relative / backslash / absolute / non-path.
  if (!input.startsWith('/')) return '/';
  if (input.startsWith('//') || input.startsWith('/\\')) return '/';
  // Reject any path that contains a backslash anywhere (some
  // browsers interpret `\` as `/` in URL parsing, so this is a
  // common bypass for naive `startsWith('/')` checks).
  if (input.includes('\\')) return '/';
  // Reject control characters and CR/LF (header injection guard).
  if (/[\x00-\x1f]/.test(input)) return '/';
  // Strip trailing slash and `?...` fragment for prefix matching,
  // but keep the original for redirect.
  const [pathOnly] = input.split('?');
  const [pathNoHash] = pathOnly.split('#');
  const norm =
    pathNoHash.length > 1 && pathNoHash.endsWith('/') ? pathNoHash.slice(0, -1) : pathNoHash;
  // Allow exact match for '/' (home) and prefix match for the rest.
  for (const allowed of RETURN_TO_ALLOWLIST) {
    if (norm === allowed) return input;
    if (allowed !== '/' && norm.startsWith(allowed + '/')) return input;
  }
  return '/';
}

/* The native client registers one custom scheme.  Keep the callback target
 * exact rather than accepting arbitrary schemes/hosts supplied in the OAuth
 * start request. */
const MOBILE_OAUTH_REDIRECT_URI = 'socrates://auth/callback';
function safeMobileRedirectUri(input: unknown): string | null {
  return input === MOBILE_OAUTH_REDIRECT_URI ? MOBILE_OAUTH_REDIRECT_URI : null;
}

/* Client-generated attempt nonce: hex, bounded length. Garbage input is
 * simply not bound rather than failing the whole sign-in for old clients. */
function safeClientNonce(input: unknown): string | null {
  return typeof input === 'string' && /^[a-f0-9]{32,64}$/.test(input) ? input : null;
}

function oauthErrorRedirect(mobileRedirectUri: string | null, reason: string, clientNonce?: string | null) {
  if (!mobileRedirectUri) return '/?oauth_error=' + encodeURIComponent(reason);
  const destination = new URL(mobileRedirectUri);
  destination.searchParams.set('error', reason);
  /* Bind error returns to the same attempt as success returns — the native
   * client rejects callbacks without the echoed nonce, so omitting it here
   * would strand the sign-in sheet in its busy state. */
  if (clientNonce) destination.searchParams.set('nonce', clientNonce);
  return destination.toString();
}

/* ─── Provider identity linking (ADR 0029) ───
 * Resolution order: provider uid → account email → create. The provider
 * uid is authoritative once linked; the email match is only the
 * first-link bootstrap for accounts created before identities existed.
 * An unverified provider email may never create or link — that would let
 * anyone register a victim's address at a lax provider and take over. */
type OAuthIdentity = {
  provider: 'github' | 'google';
  providerUid: string;
  email: string;
  displayName?: string | null;
  emailVerified: boolean;
};

async function resolveOAuthUser(identity: OAuthIdentity) {
  const db = getDb();

  const [linked] = await db
    .select({ user: users, identity: userIdentities })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(
      and(
        eq(userIdentities.provider, identity.provider),
        eq(userIdentities.providerUid, identity.providerUid),
      ),
    )
    .limit(1);
  if (linked) {
    void db
      .update(userIdentities)
      .set({ lastUsedAt: new Date(), email: identity.email })
      .where(eq(userIdentities.id, linked.identity.id))
      .catch(() => {});
    return { user: linked.user, created: false };
  }

  if (!identity.emailVerified) {
    throw new OAuthFlowError('unverified_provider_email');
  }

  const [byEmail] = await db
    .select()
    .from(users)
    .where(eq(users.email, identity.email))
    .limit(1);
  if (byEmail) {
    /* First-link bootstrap: attach this provider uid to the existing
     * account. onConflictDoNothing keeps a concurrent first-login from
     * 500ing; the next request resolves through the identity row. */
    await db
      .insert(userIdentities)
      .values({
        userId: byEmail.id,
        provider: identity.provider,
        providerUid: identity.providerUid,
        email: identity.email,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing();
    return { user: byEmail, created: false };
  }

  const randomPassHash = await hashPassword(randomBytes(32).toString('hex'));
  const [user] = await db
    .insert(users)
    .values({
      email: identity.email,
      passwordHash: randomPassHash,
      hasPassword: false,
      displayName: identity.displayName ?? null,
      verifiedAt: new Date(),
    })
    .returning();
  await db.insert(userIdentities).values({
    userId: user.id,
    provider: identity.provider,
    providerUid: identity.providerUid,
    email: identity.email,
    verifiedAt: new Date(),
  });
  return { user, created: true };
}

class OAuthFlowError extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

/** Shared tail for every provider callback: resolve the account, then
 * either hand the native client a one-time exchange token or mint the
 * browser session family and redirect. */
async function completeOAuthLogin(
  req: Request,
  res: Response,
  identity: OAuthIdentity,
  opts: { mobileRedirectUri: string | null; returnTo: string; clientNonce?: string | null },
) {
  const { user } = await resolveOAuthUser(identity);

  if (opts.mobileRedirectUri) {
    const exchange = await authService.createMobileOAuthExchangeToken(user.id);
    const destination = new URL(opts.mobileRedirectUri);
    destination.searchParams.set('exchangeToken', exchange.token);
    /* Echo the client-generated nonce so the native client can bind this
     * callback to the exact attempt it started — without it any external
     * caller could hand the app an attacker-controlled exchange token. */
    if (opts.clientNonce) destination.searchParams.set('nonce', opts.clientNonce);
    return res.redirect(destination.toString());
  }

  const session = await authService.createBrowserSession(user.id, sessionMeta(req));
  setSessionCookies(req, res, session);
  setCsrfCookie(res, req);
  return res.redirect(opts.returnTo);
}

router.get('/oauth/github/start', (_req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return res.redirect('/?oauth_error=' + encodeURIComponent('github_not_configured'));
  }
  const cbUrl = process.env.GITHUB_CALLBACK_URL || '';
  const returnTo = safeReturnTo(_req.query.return_to);
  const state = signOAuthState({ returnTo });
  const url = `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(cbUrl)}&state=${state}&scope=user:email`;
  return res.redirect(url);
});

/* Native OAuth returns only a short-lived, one-time exchange capability to
 * the app scheme.  Unlike the browser flow it never creates a sid cookie in
 * the external browser, and the request's redirect_uri is exact-matched. */
router.get('/oauth/github/mobile/start', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const redirectUri = safeMobileRedirectUri(req.query.redirect_uri);
  if (!clientId || !redirectUri) {
    return res
      .status(400)
      .json({ code: 'BAD_REQUEST', message: 'GitHub mobile OAuth is not configured' });
  }
  const cbUrl = process.env.GITHUB_CALLBACK_URL || '';
  const state = signOAuthState({ mobileRedirectUri: redirectUri, clientNonce: safeClientNonce(req.query.nonce) });
  const url = `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(cbUrl)}&state=${state}&scope=user:email`;
  return res.redirect(url);
});

/* ─── OAuth GitHub callback ───
 * GitHub redirects the browser here after the user authorises the app.
 * We exchange the `code` for an access token, fetch the user's primary
 * email, find-or-create the matching user, and sign them in.
 */
router.get('/oauth/github/callback', async (req, res, next) => {
  const { code, state, error } = req.query;
  let returnTo = '/';
  let mobileRedirectUri: string | null = null;
  let clientNonce: string | null = null;
  if (state) {
    const parsed = verifyOAuthState(state);
    if (parsed && parsed.returnTo) returnTo = safeReturnTo(parsed.returnTo);
    if (parsed) mobileRedirectUri = safeMobileRedirectUri(parsed.mobileRedirectUri);
    if (parsed) clientNonce = safeClientNonce(parsed.clientNonce);
  }

  if (error) return res.redirect(oauthErrorRedirect(mobileRedirectUri, String(error), clientNonce));
  if (!code) {
    if (mobileRedirectUri)
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'missing_code', clientNonce));
    return res.status(400).json({ code: 'BAD_REQUEST', message: 'Missing code' });
  }

  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    if (mobileRedirectUri)
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'not_configured', clientNonce));
    return res
      .status(501)
      .json({ code: 'NOT_CONFIGURED', message: 'GitHub OAuth is not configured' });
  }

  try {
    // 1) Exchange code for access_token
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code: String(code),
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'no_access_token', clientNonce));
    }

    // 2) Fetch the user's profile
    const userRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'Socrates/1.0' },
    });
    const ghUser = (await userRes.json()) as {
      id?: number;
      email?: string | null;
      name?: string | null;
      login?: string | null;
    };
    if (typeof ghUser.id !== 'number') {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'no_profile', clientNonce));
    }
    let email = ghUser.email;
    if (!email) {
      // 3) Fall back to the primary verified email
      const emailsRes = await fetch('https://api.github.com/user/emails', {
        headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'Socrates/1.0' },
      });
      const emails = await emailsRes.json();
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) : null;
      email = primary?.email;
    }
    if (!email) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'no_email', clientNonce));
    }
    const normalizedEmail = email.toLowerCase().trim();
    /* GitHub only surfaces verified addresses on this endpoint family —
     * the /user fallback already prefers the verified primary. */
    return await completeOAuthLogin(
      req,
      res,
      {
        provider: 'github',
        providerUid: String(ghUser.id),
        email: normalizedEmail,
        displayName: ghUser.name || ghUser.login || null,
        emailVerified: true,
      },
      { mobileRedirectUri, returnTo, clientNonce },
    );
  } catch (err) {
    if (err instanceof OAuthFlowError) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, err.reason, clientNonce));
    }
    console.error('[auth] OAuth callback failed:', err);
    return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'callback_failed', clientNonce));
  }
});

/* ─── OAuth Google ───
 * Same contract as GitHub: state-signed start, exact-match mobile
 * redirect, one-time exchange capability for the native client. The
 * provider uid is the OIDC `sub` claim — stable across email changes. */
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const GOOGLE_SCOPES = 'openid email profile';

function googleCallbackUrl() {
  return process.env.GOOGLE_CALLBACK_URL || '';
}

function googleAuthorizeUrl(state: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleCallbackUrl(),
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    state,
    access_type: 'online',
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

router.get('/oauth/google/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !googleCallbackUrl()) {
    return res.redirect('/?oauth_error=' + encodeURIComponent('google_not_configured'));
  }
  const returnTo = safeReturnTo(req.query.return_to);
  const state = signOAuthState({ returnTo });
  return res.redirect(googleAuthorizeUrl(state));
});

router.get('/oauth/google/mobile/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = safeMobileRedirectUri(req.query.redirect_uri);
  if (!clientId || !googleCallbackUrl() || !redirectUri) {
    return res
      .status(400)
      .json({ code: 'BAD_REQUEST', message: 'Google mobile OAuth is not configured' });
  }
  const state = signOAuthState({ mobileRedirectUri: redirectUri, clientNonce: safeClientNonce(req.query.nonce) });
  return res.redirect(googleAuthorizeUrl(state));
});

router.get('/oauth/google/callback', async (req, res, next) => {
  const { code, state, error } = req.query;
  let returnTo = '/';
  let mobileRedirectUri: string | null = null;
  let clientNonce: string | null = null;
  if (state) {
    const parsed = verifyOAuthState(state);
    if (parsed && parsed.returnTo) returnTo = safeReturnTo(parsed.returnTo);
    if (parsed) mobileRedirectUri = safeMobileRedirectUri(parsed.mobileRedirectUri);
    if (parsed) clientNonce = safeClientNonce(parsed.clientNonce);
  }

  if (error) return res.redirect(oauthErrorRedirect(mobileRedirectUri, String(error), clientNonce));
  if (!code) {
    if (mobileRedirectUri)
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'missing_code', clientNonce));
    return res.status(400).json({ code: 'BAD_REQUEST', message: 'Missing code' });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    if (mobileRedirectUri)
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'not_configured', clientNonce));
    return res
      .status(501)
      .json({ code: 'NOT_CONFIGURED', message: 'Google OAuth is not configured' });
  }

  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: String(code),
        redirect_uri: googleCallbackUrl(),
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'no_access_token', clientNonce));
    }

    const infoRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const info = (await infoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!info.sub || !info.email) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'no_email', clientNonce));
    }

    return await completeOAuthLogin(
      req,
      res,
      {
        provider: 'google',
        providerUid: info.sub,
        email: info.email.toLowerCase().trim(),
        displayName: info.name ?? null,
        emailVerified: info.email_verified === true,
      },
      { mobileRedirectUri, returnTo, clientNonce },
    );
  } catch (err) {
    if (err instanceof OAuthFlowError) {
      return res.redirect(oauthErrorRedirect(mobileRedirectUri, err.reason, clientNonce));
    }
    console.error('[auth] Google OAuth callback failed:', err);
    return res.redirect(oauthErrorRedirect(mobileRedirectUri, 'callback_failed', clientNonce));
  }
});

export default router;
