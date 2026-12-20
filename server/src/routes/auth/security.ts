import { Router } from 'express';
import type { Request, Response, CookieOptions } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import { setCsrfCookie } from '../../middleware/csrf.js';
import { NotFound } from '../../lib/errors.js';
import * as mfaService from '../../services/core/mfa.js';
import * as passkeyService from '../../services/core/passkeys.js';
import * as authService from '../../services/core/auth.js';
import { getDb } from '../../db/index.js';
import { users } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';
import { sessionMeta, setSessionCookies } from './auth.js';
import {
  shouldUseSharedDomain,
  SHARED_COOKIE_DOMAIN,
  isCloudRuntime,
} from '../../lib/cookieEnv.js';

/* Account-security surface (ADR 0029 Phase 3): passkey/WebAuthn
 * ceremonies and TOTP MFA management, plus the MFA completion endpoint
 * that turns an `mfa.*` pending token into a real session.
 *
 * Mounted alongside authRouter at /api/auth — every route here lives
 * under the same cookie/CSRF envelope as the rest of the auth API. */

const router = Router();

/* The WebAuthn ceremony challenge rides in a signed httpOnly cookie so
 * options→verify is stateless and cannot be replayed cross-session. */
function challengeCookieOptions(req: Request): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  const useSharedDomain = shouldUseSharedDomain(req);
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd || isCloudRuntime(),
    path: '/',
    ...(useSharedDomain ? { domain: SHARED_COOKIE_DOMAIN } : {}),
  };
}

function setChallengeCookie(req: Request, res: Response, state: Parameters<typeof passkeyService.encodeChallengeState>[0]) {
  res.cookie(passkeyService.WEBAUTHN_CHALLENGE_COOKIE, passkeyService.encodeChallengeState(state), challengeCookieOptions(req));
}

function readChallengeCookie(req: Request) {
  return passkeyService.decodeChallengeState(req.cookies?.[passkeyService.WEBAUTHN_CHALLENGE_COOKIE]);
}

function clearChallengeCookie(req: Request, res: Response) {
  res.clearCookie(passkeyService.WEBAUTHN_CHALLENGE_COOKIE, challengeCookieOptions(req));
}

/* ── MFA completion: pending-token → session ── */

router.post('/mfa/verify', authLimiter, async (req, res, next) => {
  try {
    const { mfaToken, code } = req.body ?? {};
    const userId = mfaService.verifyMfaToken(mfaToken);
    if (!userId) return res.status(401).json({ error: 'Invalid or expired MFA token' });
    const second = await mfaService.authenticateSecondFactor(userId, code);
    if (!second.ok) return res.status(401).json({ error: 'Invalid authentication code' });
    const session = await authService.createBrowserSession(userId, sessionMeta(req));
    setSessionCookies(req, res, session);
    setCsrfCookie(res, req);
    const [user] = await getDb().select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new NotFound('User not found');
    return res.json({ user: authService.publicUser(user) });
  } catch (err) {
    next(err);
  }
});

/* ── TOTP management (authenticated) ── */

router.get('/mfa/status', requireAuth, async (req, res, next) => {
  try {
    return res.json(await mfaService.totpStatus(req.user!.id));
  } catch (err) {
    next(err);
  }
});

router.post('/mfa/totp/enroll', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const result = await mfaService.beginTotpEnrollment(req.user!.id);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/mfa/totp/confirm', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const { code } = req.body ?? {};
    const result = await mfaService.confirmTotpEnrollment(req.user!.id, code);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.delete('/mfa/totp', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const { code } = req.body ?? {};
    const result = await mfaService.disableTotp(req.user!.id, code);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/* ── Passkey registration (authenticated) ── */

router.post('/passkey/register/options', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const rp = passkeyService.webauthnRpConfig(req.get('host'), req.protocol);
    const challenge = passkeyService.newChallenge();
    const options = await passkeyService.passkeyRegistrationOptions(
      { id: user.id, email: user.email, displayName: user.displayName },
      rp,
      challenge,
    );
    setChallengeCookie(req, res, {
      challenge,
      kind: 'register',
      userId: user.id,
      exp: Date.now() + passkeyService.WEBAUTHN_CHALLENGE_TTL_MS,
    });
    return res.json({ options, rpID: rp.rpID });
  } catch (err) {
    next(err);
  }
});

router.post('/passkey/register/verify', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const state = readChallengeCookie(req);
    if (!state) {
      return res.status(400).json({ error: 'Passkey challenge expired — restart registration' });
    }
    const { response, deviceName } = req.body ?? {};
    const rp = passkeyService.webauthnRpConfig(req.get('host'), req.protocol);
    const result = await passkeyService.passkeyRegistrationVerify(
      req.user!.id,
      response,
      state,
      rp,
      typeof deviceName === 'string' ? deviceName : undefined,
    );
    clearChallengeCookie(req, res);
    return res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

/* ── Passkey login (unauthenticated) ── */

router.post('/passkey/login/options', authLimiter, async (req, res, next) => {
  try {
    const { email } = req.body ?? {};
    const rp = passkeyService.webauthnRpConfig(req.get('host'), req.protocol);
    const challenge = passkeyService.newChallenge();
    const options = await passkeyService.passkeyAuthenticationOptions(
      rp,
      challenge,
      typeof email === 'string' ? email : undefined,
    );
    setChallengeCookie(req, res, {
      challenge,
      kind: 'authenticate',
      exp: Date.now() + passkeyService.WEBAUTHN_CHALLENGE_TTL_MS,
    });
    return res.json({ options, rpID: rp.rpID });
  } catch (err) {
    next(err);
  }
});

router.post('/passkey/login/verify', authLimiter, async (req, res, next) => {
  try {
    const state = readChallengeCookie(req);
    if (!state) {
      return res.status(400).json({ error: 'Passkey challenge expired — restart sign-in' });
    }
    const { response } = req.body ?? {};
    const rp = passkeyService.webauthnRpConfig(req.get('host'), req.protocol);
    const { userId } = await passkeyService.passkeyAuthenticationVerify(response, state, rp);

    /* Passkey assertion with userVerification satisfies phishing-
     * resistant MFA on its own — no TOTP challenge on top. */
    const session = await authService.createBrowserSession(userId, sessionMeta(req));
    setSessionCookies(req, res, session);
    setCsrfCookie(res, req);
    const [user] = await getDb().select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new NotFound('User not found');
    clearChallengeCookie(req, res);
    return res.json({ user: authService.publicUser(user) });
  } catch (err) {
    next(err);
  }
});

/* ── Passkey management (authenticated) ── */

router.get('/passkeys', requireAuth, async (req, res, next) => {
  try {
    return res.json({ passkeys: await passkeyService.listPasskeys(req.user!.id) });
  } catch (err) {
    next(err);
  }
});

router.delete('/passkeys/:id', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const result = await passkeyService.revokePasskey(req.user!.id, String(req.params.id));
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
