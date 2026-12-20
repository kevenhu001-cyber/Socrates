import type { NextFunction, Request, Response } from 'express';
import { turnstileEnabled, verifyTurnstileToken } from '../services/core/turnstile.js';

/** Turnstile gate for abuse-prone unauthenticated endpoints (ADR 0029).
 *  No-op unless TURNSTILE_SECRET_KEY is configured, so self-hosted and
 *  dev deployments are unaffected. */
export function requireTurnstile(req: Request, _res: Response, next: NextFunction) {
  if (!turnstileEnabled()) return next();
  verifyTurnstileToken(req.body?.turnstileToken, req.ip)
    .then(() => next())
    .catch(next);
}
