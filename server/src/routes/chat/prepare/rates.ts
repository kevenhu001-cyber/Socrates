/**
 * Per-tier token quota checks and the chat rate-limit dispatcher.
 */
import { pickChatLimiterFor } from '../../../middleware/rateLimit.js';
import type { NextFunction, Request, Response } from 'express';

/* use a request-time middleware that picks the right
   limiter based on req.body.mode. Tutor → tutorChatLimiter (separate
   bucket, higher cap). Anything else → chatLimiter. Static middleware
   arrays can't branch, so we wrap the pick in a thin dispatcher. */
export function chatRateLimitDispatch(req: Request, res: Response, next: NextFunction) {
  return pickChatLimiterFor(req)(req, res, next);
}
