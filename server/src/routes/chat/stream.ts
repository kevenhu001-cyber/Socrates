/**
 * POST /api/chat/stream — SSE streaming chat endpoint (route shell).
 *
 * M2 of the LobeHub-alignment plan moved the handler body into the
 * pipeline under `routes/chat/pipeline/`:
 *
 *   pipeline/runChatStreamPipeline.ts — SSE lifecycle + tool-calling
 *     loop + finalisation (the orchestration stage list is documented
 *     there).
 *   pipeline/toolContext.ts           — turn policy + registry.
 *   pipeline/toolRunner.ts            — one executor per callable tool.
 *   pipeline/toolResultMessage.ts     — model-facing result content.
 *   pipeline/sseEmitter.ts            — SSE frame writing.
 *
 * This file keeps only the route concerns that Express owns: middleware
 * gating, session-ownership binding, and request preparation.
 */

import { requireAuth } from '../../middleware/auth.js';
import { resourceScope } from '../../middleware/scopes.js';
import { parseChatSessionId, requireOwnedSession } from '../../lib/sessionOwnership.js';
import { isUuid } from '../../lib/validate.js';
import { BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import { getDb } from '../../db/index.js';
import { chatTurns } from '../../db/schema/index.js';
import { and, eq } from 'drizzle-orm';
import { chatRateLimitDispatch } from './prepare/rates.js';
import { endSseWithError, writeSsePrime } from './prepare/sse.js';
import { prepareChatRequest } from './prepare/request.js';
import { ChatPayloadSchema } from './prepare/wire.js';
import { runChatStreamPipeline } from './pipeline/runChatStreamPipeline.js';
import { createStreamToolContext } from './pipeline/toolContext.js';
import { createChatTurn, withChatTurnExecution } from '../../services/core/chatTurns.js';
import { writeSseEvent } from '../../lib/sse.js';
import { resolveErrorLocale } from '../../lib/errorMessages.js';
import { createChatTiming, type ChatTiming } from '../../lib/chatTiming.js';

import type { Request, Router } from 'express';

/* A Begin flow normally awaits POST /api/sessions, but a save triggered by
 * another tab or a mobile reconnect can still race the first stream request.
 * Give that committed row a short window to become visible, while preserving
 * the session ID as an authority-bearing binding. Falling back to an
 * unbound/project workspace here would violate per-session isolation. */
async function requireOwnedSessionAfterSave(sessionId: string, userId: string) {
  const attempts = 8;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await requireOwnedSession(getDb(), sessionId, userId);
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' ? (err as { status?: unknown }).status : undefined;
      if (status !== 404 || attempt === attempts - 1) throw err;
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(250, 40 * (attempt + 1))));
    }
  }
  throw new Error('Session ownership check did not complete');
}

/**
 * Register POST /stream on the supplied router.
 *
 * @param {import('express').Router} router
 */
export function registerStreamRoute(router: Router) {
  /* the streaming route previously had no auth
   * middleware, leaving `req.userId` undefined when an unauthenticated
   * caller (or a mis-wired client) hit /stream. The downstream
   * code_interpreter tool then tried to insert into the
   * `executions` table with userId=null, which fails the
   * `user_id NOT NULL REFERENCES users(id)` constraint and surfaces
   * to the user as a confusing "Failed query: insert into executions…"
   * with no actionable error. Mount `requireAuth` here for parity
   * with the sync POST / route in chat.js — both endpoints spend
   * the user's LLM quota and write per-user rows, so both must be
   * gated identically. */
  router.post(
    '/stream',
    (_req, res, next) => {
      res.locals.chatTiming = createChatTiming();
      next();
    },
    requireAuth,
    resourceScope('chat'),
    chatRateLimitDispatch,
    async (req, res, next) => {
      const timing = res.locals.chatTiming as ChatTiming;
      timing.mark('authenticated');
      try {
        const sessionIdFromQuery = parseChatSessionId(req.query.sessionId ?? req.body?.sessionId);
        const projectIdFromBody =
          typeof req.body?.projectId === 'string' ? req.body.projectId : null;

        // Invalid bodies get a JSON 400 before the SSE status line is committed.
        const validated = ChatPayloadSchema.safeParse(req.body);
        if (!validated.success) {
          res.status(400).json({ code: 'INVALID_REQUEST', message: validated.error.message });
          return;
        }
        const payload = validated.data;
        const ephemeral = payload.ephemeral === true;
        if (
          ephemeral &&
          (sessionIdFromQuery ||
            projectIdFromBody ||
            payload.ragSessionId ||
            req.query.turnId ||
            req.body?.turnId ||
            req.body?.clientTurn)
        ) {
          throw new BadRequest(
            'Ephemeral chat cannot use a persisted session, project or turn binding',
          );
        }

        /* write SSE status + headers + 32 KB
         prime NOW, before the session-ownership DB round-trip and
         before the provider/RAG/memory prelude start. The browser
         sees a 200 the instant the request lands, and EdgeOne's
         first-chunk buffer is already overflowed so a fast LLM
         answer still streams progressively instead of arriving in
         one shot at the end. If anything below throws after this
         point, endSseWithError writes a single `event: error`
         frame so the client gets a structured failure rather than a
         half-open connection. */
        const ssePrimed = writeSsePrime(res);

        /* Connector snapshots and the deferred-tool registry do not depend on
           session ownership. Start them before that DB/turn-binding prelude so
           their reads overlap it instead of adding another serial wait before
           preparation. */
        const toolCtxPromise = createStreamToolContext(
          req as typeof req & { userId?: string },
          payload.mode,
          payload.reasoning_effort,
        );
        toolCtxPromise.catch(() => {});

        const ownershipPromise: Promise<unknown> = sessionIdFromQuery
          ? requireOwnedSessionAfterSave(sessionIdFromQuery, req.userId!)
          : Promise.resolve(null);
        const turnPromise = ephemeral
          ? Promise.resolve(null)
          : resolveTurnBinding(req, sessionIdFromQuery, ownershipPromise);
        const [, turnId] = await Promise.all([ownershipPromise, turnPromise]);
        timing.mark('bound');

        const runPipeline = async (executionSignal?: AbortSignal) => {
          const prep = await prepareChatRequest(req, {
            validatedPayload: payload,
            signal: executionSignal,
            toolCtxPromise,
            inlineUiExamples: true,
          });
          timing.mark('prepared');
          if (executionSignal?.aborted)
            throw new Error('Turn execution interrupted during preparation');
          await runChatStreamPipeline({
            req: req as typeof req & { userId?: string },
            res,
            prep,
            sessionIdFromQuery,
            projectIdFromBody,
            turnId,
            toolCtxPromise,
            ssePrimed,
            executionSignal,
            executionClaimed: turnId != null,
            timing,
          });
        };

        if (!turnId) {
          await runPipeline();
        } else {
          // Claim before preparation: RAG/provider prelude can itself call an
          // upstream model. Losing retries must not perform that work either.
          try {
            await withChatTurnExecution(req.userId!, turnId, async (executionSignal) => {
              timing.mark('claimed');
              await runPipeline(executionSignal);
            });
          } catch (err) {
            // A retry that only supplied clientTurn.id still needs the durable
            // server ID to reconnect after losing its execution claim.
            if (err instanceof Conflict) writeSseEvent(res, 'turn_bound', { turnId });
            throw err;
          }
        }
      } catch (err) {
        if (res.headersSent) endSseWithError(res, err, resolveErrorLocale(req.headers));
        else next(err);
      }
    },
  );
}

/* M1 async — optional detached-turn binding. Two shapes:
 *   turnId        — the client already created the turn (POST /api/chat-turns).
 *                   It must belong to the caller.
 *   clientTurnId  — create-or-get the turn here instead, which
 *                   saves the client a full round-trip before the stream can
 *                   start. Idempotent on (user, clientTurnId), exactly like the
 *                   standalone endpoint, so a retried request re-binds the same
 *                   turn rather than opening a second one.
 * A turn is only created after the session-ownership gate passed. */
async function resolveTurnBinding(
  req: Request,
  sessionId: string | null,
  ownership: Promise<unknown>,
): Promise<string> {
  const rawTurnId = req.query.turnId ?? req.body?.turnId;
  if (typeof rawTurnId === 'string' && rawTurnId) {
    if (!isUuid(rawTurnId)) throw new NotFound('Chat turn not found');
    const [owned] = await getDb()
      .select({ id: chatTurns.id, sessionId: chatTurns.sessionId })
      .from(chatTurns)
      .where(and(eq(chatTurns.id, rawTurnId), eq(chatTurns.userId, req.userId!)))
      .limit(1);
    if (owned?.sessionId !== sessionId) throw new NotFound('Chat turn not found for this session');
    return owned.id;
  }
  const clientTurn = req.body?.clientTurn;
  const providedTurnId =
    clientTurn && typeof clientTurn.id === 'string' ? clientTurn.id.trim() : '';
  const effectiveTurnId =
    providedTurnId && providedTurnId.length <= 200
      ? providedTurnId
      : `srv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await ownership;
  const created = await createChatTurn({
    userId: req.userId!,
    clientTurnId: effectiveTurnId,
    sessionId,
    model: null,
    inputSnapshot: clientTurn?.input ?? null,
  });
  return created.turn.id;
}
