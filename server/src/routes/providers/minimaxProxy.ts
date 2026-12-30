import { Router } from 'express';
import { getActiveApiKey } from '../../services/core/apiKey.js';
import { streamChatCompletion } from '../../services/core/llm/stream.js';
import { callChatCompletion } from '../../services/core/llm/complete.js';
import {
  checkBeagleMonthlyLimit,
  estimateContextMessageTokens,
  estimateMessageTokens,
  estimateTokens,
  recordUsage,
  resolveUsage,
} from '../../services/core/usageTracker.js';
import { requireAuth } from '../../middleware/auth.js';
import { chatLimiter } from '../../middleware/rateLimit.js';
import { sanitizeExtraBody } from '../../lib/sanitize.js';
import { openSseStream } from '../../lib/sse.js';
import { getBeagleSystemPrompt, getTeacherModePrompt } from '../../lib/prompts.js';
import { inferAutoReasoningEffort, resolvePromptReasoningEffort } from '../chat/prepare/autoEffort.js';
import { composeChatTurnPrompt, resolveAssistantInstructions } from '../chat/prepare/prompts.js';
import { resolveMemoryContext } from '../chat/prepare/context.js';
import { enforceServerSystemBoundary } from '../chat/prepare/clientSystem.js';
import { transformMessagesForModel } from '../chat/prepare/wire.js';
import {
  appendFinalOutputConstraints,
  injectUserContext,
  insertProviderIdentity,
} from '../../lib/chatPolicy.js';
import { isUuid } from '../../lib/validate.js';
import { BadRequest } from '../../lib/errors.js';
import { resolveSessionPromptOrAssemble } from '../../services/core/sessionPromptSnapshot.js';
import { splitPromptContext } from '../../lib/chatPromptContext.js';
import { resolveContextBudget } from '../../lib/modelCapabilities.js';
import { compressSessionMessages } from '../../services/embeddings/sessionCompressor.js';
import { DEFAULT_MAX_TOKENS } from '../../services/core/llm/types.js';
import type { ProviderMessage } from '../../lib/providerMessageSchema.js';
import { buildSseErrorFrame } from '../../lib/sseErrorFrame.js';

const router = Router();

/**
 * Proxy for the built-in Beagle (MiniMax) provider.
 *
 * The SPA calls /api/minimax/v1/chat/completions directly instead of
 * going through /api/chat (which is reserved for user-configured providers).
 * This route reads the built-in provider key from the database so the
 * raw BEAGLE_SYSTEM_KEY never touches the browser.
 *
 * Supports both streaming (?stream=true in body → SSE) and
 * non-streaming (regular JSON) modes — same contract as the MiniMax API.
 *
 * SECURITY: previously this endpoint had no auth and no rate limit,
 * so any anonymous caller could drain the server's MiniMax budget.
 * We now require an authenticated session and apply the standard
 * chatLimiter (60/hr/user). The built-in provider cost is paid by
 * the operator, so anonymous access is abuse.
 */
router.post('/v1/chat/completions', requireAuth, chatLimiter, async (req, res, next) => {
  try {
    const provider = await getActiveApiKey(null); // null userId → built-in
    if (!provider?.keyPlaintext) {
      return res.status(503).json({
        code: 'NO_BUILT_IN_PROVIDER',
        message: 'Built-in LLM provider is not configured on this server',
      });
    }

    /* Same provider, same policy: /api/chat refuses built-in turns once the
       per-tier monthly quota is spent, and this proxy draws from the same
       operator-funded budget. The check used to be missing here, which let
       an authenticated caller keep burning built-in tokens through this
       endpoint after the main route had already cut them off. */
    const limitError = await checkBeagleMonthlyLimit(req.userId ?? null, req.user?.tier);
    if (limitError) {
      return res.status(429).json({ code: 'MONTHLY_LIMIT', message: limitError.message });
    }

    /* `model` is intentionally not read — see  below. */
    const {
      messages: rawMessages,
      temperature,
      max_tokens,
      stream,
      reasoning_effort,
      response_speed,
      extra_body,
      assistantId,
      sessionId: bodySessionId,
    } = req.body;
    const sessionId = req.query.sessionId ?? bodySessionId;
    if (
      (assistantId && !isUuid(assistantId)) ||
      (sessionId !== undefined && !isUuid(sessionId)) ||
      (bodySessionId !== undefined && bodySessionId !== sessionId)
    )
      throw new BadRequest('Invalid or conflicting assistant/session id');
    const responseSpeed = response_speed === 'fast' ? 'fast' : 'standard';

    // Legacy built-in/synchronous callers share the SAME session snapshot as
    // /chat and /chat/stream. Switching transport must not replace the prefix.
    const mode = req.body.mode === 'tutor' ? 'tutor' : 'chat';
    const context = splitPromptContext(Array.isArray(rawMessages) ? rawMessages : [], mode);
    const explicitEffort =
      reasoning_effort === 'none' || reasoning_effort === 'low' ||
      reasoning_effort === 'medium' || reasoning_effort === 'high'
        ? reasoning_effort : undefined;
    const effectiveEffort =
      explicitEffort ?? inferAutoReasoningEffort({ messages: context.conversation, mode });

    /* the built-in provider identity
     * (prompts/beagle.md) must NOT be frozen into the shared session
     * snapshot. This session may later be served by the user's own BYOK
     * provider, and a snapshot carrying "You are Beagle" would then be sent
     * to their own upstream on every subsequent turn. The snapshot keeps only
     * provider-independent session state; the identity is appended per
     * request, after the snapshot has been resolved. */
    const memoryPromise = resolveMemoryContext(
      req.userId ?? undefined,
      isUuid(req.body.projectId) ? req.body.projectId : undefined,
      undefined,
      context.conversation,
    );
    const teacherPromise = mode === 'tutor' ? getTeacherModePrompt() : Promise.resolve(null);
    const assistantPromise = resolveAssistantInstructions(
      assistantId,
      sessionId,
      req.userId ?? undefined,
    );
    const promptPromise = resolveSessionPromptOrAssemble(
      req.userId ?? undefined,
      sessionId,
      async () => {
        let initialized = enforceServerSystemBoundary(context.initialization);
        initialized = injectUserContext(initialized, req.user, { sessionSnapshot: !!sessionId });
        initialized = appendFinalOutputConstraints(initialized);
        return initialized[0].content as string;
      },
    );
    const [storedPrompt, memoryBlock, teacherPrompt, assistantPrompt, identity] = await Promise.all(
      [promptPromise, memoryPromise, teacherPromise, assistantPromise, getBeagleSystemPrompt()],
    );
    const prompt = composeChatTurnPrompt(storedPrompt, context, {
      reasoningEffort: resolvePromptReasoningEffort(provider.model, effectiveEffort),
      teacherPrompt,
      assistantPrompt,
      recall: [memoryBlock?.prompt],
      clientTimeZone: req.body?.clientTimeZone,
    });
    const systemPrompt = insertProviderIdentity(prompt.systemPrompt, identity);
    let conversation = prompt.conversation;
    const budget = resolveContextBudget(provider.model, {
      overrideTokens: Number(process.env.CHAT_CONTEXT_MAX_TOKENS),
      reserveTokens: typeof max_tokens === 'number' ? max_tokens : DEFAULT_MAX_TOKENS,
    });
    const softRaw = Number(process.env.CHAT_CONTEXT_SOFT_TOKENS ?? '24000');
    const trigger = Math.min(
      budget.budget,
      Number.isFinite(softRaw) && softRaw > 0 ? Math.floor(softRaw) : budget.budget,
    );
    if (
      estimateContextMessageTokens([{ role: 'system', content: systemPrompt }, ...conversation]) >
      trigger
    ) {
      try {
        const compressed = await compressSessionMessages(conversation, {
          ...(req.userId && sessionId ? { cacheScope: req.userId + ':' + sessionId } : {}),
          triggerTokens: Math.max(
            1,
            trigger - estimateContextMessageTokens([{ role: 'system', content: systemPrompt }]),
          ),
          batchTurns: 4,
        });
        if (compressed.didCompress) {
          const wire = compressed.messages.map((m) => ({
            ...m,
            content: m.content ?? m.rawText ?? '',
          })) as ProviderMessage[];
          conversation = splitPromptContext(wire, mode).conversation;
        }
      } catch (error) {
        console.warn('[minimax] history compression skipped:', (error as Error).message);
      }
    }
    let messages = transformMessagesForModel(
      [{ role: 'system', content: systemPrompt }, ...conversation],
      provider,
    );
    /* the upstream model name is operator-configured
     * and must never be settable from the client. Even though the SPA
     * currently doesn't know the real model (we strip it from
     * /api/config), a determined user could still smuggle a guess
     * into req.body.model and the previous `model || provider.model`
     * pattern would forward it to the upstream. Pin to provider.model. */
    const upstreamModel = provider.model;
    /* H5 audit fix. Sanitise extra_body against
     * the same whitelist chat.js uses, so a forged payload can't smuggle
     * `tools`, `api_key`, etc to the built-in upstream. */
    const safeExtraBody = sanitizeExtraBody(extra_body);
    /* OpenAI-compatible endpoints also accept ?stream=true as a
       query parameter. Honour it so the built-in proxy matches
       the spec — this matters for any client that toggles streaming
       via the URL rather than the body. */
    const wantStream = stream === true || req.query.stream === 'true' || req.query.stream === '1';

    if (wantStream) {
      /* Streaming: SSE response. One opener owns the headers, the 32 KB
         prime that overflows EdgeOne's ~8 KB first-chunk buffer and Safari's
         ~1 KB fetch buffer, the active-connection counter and the keepalive. */
      openSseStream(res, { app: req.app });

      const abortController = new AbortController();
      req.on('close', () => abortController.abort());

      /* Token accounting for the built-in MiniMax provider. */
      const promptTokens = estimateMessageTokens(messages);
      let completionTokens = 0;
      let fullText = '';

      await streamChatCompletion(
        {
          apiBase: provider.url,
          apiKey: provider.keyPlaintext,
          model: upstreamModel,
          userId: req.userId,
          cacheSessionId: sessionId,
          /* the operator's statement for
           * the built-in endpoint wins over the registry's host guess. */
          instantEncoding: provider.instantEncoding ?? null,
          messages: messages,
          /* undefined → llm.js default (32 K) so a long streamed
             answer isn't silently truncated by a small per-model cap. */
          maxTokens: max_tokens,
          temperature: temperature ?? 0.7,
          signal: abortController.signal,
          /* forward reasoning flags so the upstream
             emits reasoning_content chunks. */
          reasoning_effort: effectiveEffort,
          response_speed: responseSpeed,
          extra_body: safeExtraBody,
          onPreferenceFallback: (detail) => {
            try {
              res.write(`event: preference_fallback\ndata: ${JSON.stringify(detail)}\n\n`);
            } catch {
              /* empty-catch: intentional — client disconnected while writing the preference-fallback event */
            }
          },
        },
        // onChunk
        (chunk) => {
          fullText += chunk;
          completionTokens = estimateTokens(fullText);
          try {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
            try {
              (res as { flush?: () => void }).flush?.();
            } catch {
              /* empty-catch: intentional — res.flush is absent on some compression stacks */
            }
          } catch {
            /* empty-catch: intentional — client disconnected during a content chunk */
          }
        },
        // onDone
        ({ usage }) => {
          try {
            res.write('data: [DONE]\n\n');
            res.end();
          } catch {
            /* empty-catch: intentional — client disconnected before the terminal frame */
          }
          if (req.userId) {
            /* Built-in MiniMax provider: prefer its reported usage, fall
               back to the chars/4 estimate when the frame is absent. */
            const settled = resolveUsage(usage, { promptTokens, completionTokens });
            recordUsage({
              userId: req.userId,
              model: upstreamModel,
              sessionId: typeof req.query.sessionId === 'string' ? req.query.sessionId : null,
              promptTokens: settled.promptTokens,
              completionTokens: settled.completionTokens,
              source: 'chat',
              usageSource: settled.usageSource,
            });
          }
        },
        // onError
        (err) => {
          console.error('[minimax] stream error:', err.message);
          // Never forward a raw upstream provider body: the message may embed
          // the provider's response text. The shared frame keeps status/code
          // and states whether a replay could help.
          try {
            res.write(`data: ${JSON.stringify(buildSseErrorFrame(err))}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          } catch {
            /* empty-catch: intentional — client disconnected while the error frame was written */
          }
          if (req.userId && (fullText.length > 0 || (promptTokens && promptTokens > 0))) {
            const settled = resolveUsage(null, {
              promptTokens,
              completionTokens: estimateTokens(fullText),
            });
            recordUsage({
              userId: req.userId,
              model: upstreamModel,
              sessionId: typeof req.query.sessionId === 'string' ? req.query.sessionId : null,
              promptTokens: settled.promptTokens,
              completionTokens: settled.completionTokens,
              source: 'chat',
              usageSource: settled.usageSource,
            });
          }
        },
        // forward reasoning_content deltas to the
        // client so it can render the thinking pill.
        (reasoning) => {
          try {
            res.write(
              `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: reasoning } }] })}\n\n`,
            );
            try {
              (res as { flush?: () => void }).flush?.();
            } catch {
              /* empty-catch: intentional — res.flush is absent on some compression stacks */
            }
          } catch {
            /* empty-catch: intentional — client disconnected during a reasoning delta */
          }
        },
      );
    } else {
      // ── Non-streaming: JSON response ──
      /* same as /api/chat: the non-streaming proxy
       * waits for the upstream model however long it thinks, so it opts
       * out of the global request deadline (see timeoutMiddleware). */
      res.locals.timeoutMs = 0;
      const result = await callChatCompletion({
        apiBase: provider.url,
        apiKey: provider.keyPlaintext,
        model: upstreamModel,
        userId: req.userId,
        cacheSessionId: sessionId,
        messages: messages,
        /* undefined → llm.js default (32 K) so a long response isn't
           silently truncated by a small per-model cap. */
        maxTokens: max_tokens,
        temperature: temperature ?? 0.3,
        /* forward reasoning flags. */
        reasoning_effort: effectiveEffort,
        response_speed: responseSpeed,
        extra_body: safeExtraBody,
      });

      res.json({
        /* preserve reasoning_content on the
           response so the client can persist it for the next turn. */
        choices: [
          {
            message: {
              role: 'assistant',
              content: result.content,
              ...(result.reasoning_content ? { reasoning_content: result.reasoning_content } : {}),
            },
          },
        ],
        meta: result.meta,
      });
    }
  } catch (err) {
    next(err);
  }
});

export default router;
