/**
 * prepareChatRequest — the single place that turns an HTTP chat body into
 * provider-ready messages.
 *
 * It validates the wire shape, then overlaps provider lookup, RAG, memory,
 * prompt hydration, and learning-mode assembly before applying them in the
 * documented order.
 */
import { z } from 'zod';
import type { Request } from 'express';
import type { PdfPageTurnSource } from '@socrates/contracts';
import { ApiError } from '../../../lib/errors.js';
import { getActiveApiKey, getSelectedApiKey } from '../../../services/core/apiKey.js';
import { validateThinkingMode } from '../../../services/core/llmProtocol.js';
import { DEFAULT_MAX_TOKENS } from '../../../services/core/llm/types.js';
import {
  checkBeagleMonthlyLimit,
  estimateContextMessageTokens,
} from '../../../services/core/usageTracker.js';
import { resolveContextBudget } from '../../../lib/modelCapabilities.js';
import { isMultimodalProvider } from '../../../lib/multimodal.js';
import { getBeagleSystemPrompt, getTeacherModePrompt } from '../../../lib/prompts.js';
import {
  appendFinalOutputConstraints,
  injectUserContext,
  insertProviderIdentity,
} from '../../../lib/chatPolicy.js';
import { splitPromptContext } from '../../../lib/chatPromptContext.js';
import { resolveSessionPromptOrAssemble } from '../../../services/core/sessionPromptSnapshot.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';
import { composeChatTurnPrompt, resolveAssistantInstructions } from './prompts.js';
import {
  renderInlineUiExamplesBlock,
  retrieveInlineUiExamples,
} from '../../../services/intelligentUiInlineExamples.js';
import { resolvePromptReasoningEffort } from './autoEffort.js';
import {
  buildLearningModeTurn,
  buildReplyLanguageTurn,
  estimateToolSchemaTokens,
  resolveLearnerMistakesContext,
  resolveRedoMistakeContext,
  resolveTutorKnowledgeMapContext,
  resolveMemoryContext,
  resolveRagContext,
} from './context.js';
import { addAttachedText, resolveAttachedText } from './attachments.js';
import { addNativeImages } from './nativeImages.js';
import { enforceServerSystemBoundary } from './clientSystem.js';
import {
  ChatPayloadSchema,
  containsImageUrlParts,
  sanitizeExtraBody,
  transformMessagesForModel,
  type ChatPayload,
} from './wire.js';
import type { Provider } from './types.js';


/** Text of the current user message for example retrieval: the last user
 * message in the composed conversation, content flattened to plain text. */
function lastUserText(conversation: readonly ProviderMessage[]): string {
  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    const message = conversation[index];
    if (message?.role !== 'user') continue;
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) {
      return message.content
        .map((part) =>
          part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
            ? ((part as { text?: string }).text as string)
            : '',
        )
        .join('\n');
    }
    return '';
  }
  return '';
}

export async function prepareChatRequest(
  req: Request,
  options: {
    /** The SSE handler validates this body before committing response headers. */
    validatedPayload?: ChatPayload;
    signal?: AbortSignal;
    /** Resolved tool context for this turn, used to budget the tool schemas. */
    /* True only on the streaming route: the one path whose responses can
       render inline surfaces, so the only one worth few-shot examples. */
    inlineUiExamples?: boolean;
    toolCtxPromise?: Promise<{
      toolDefs?: Array<{ function?: { name?: string; parameters?: unknown } }>;
      initialToolDefs?: Array<{ function?: { name?: string; parameters?: unknown } }>;
    }> | null;
  } = {},
): Promise<{
  ok: true;
  payload: {
    messages: ProviderMessage[];
    pdfSources?: PdfPageTurnSource[];
    provider: Provider;
    safeExtraBody: Record<string, unknown> | undefined;
    mode: 'tutor' | 'chat';
    temperature: number;
    maxTokens: number | undefined;
    reasoning_effort?: 'none' | 'low' | 'medium' | 'high';
    responseSpeed: 'standard' | 'fast';
  };
}> {
  let parsed: ChatPayload;
  try {
    parsed = options.validatedPayload ?? ChatPayloadSchema.parse(req.body);
  } catch (err) {
    throw new ApiError(400, 'INVALID_REQUEST', (err as Error).message);
  }
  const {
    messages,
    temperature = 0.3,
    max_tokens,
    mode = 'chat',
    reasoning_effort,
    response_speed,
    extra_body,
  } = parsed;

  /* Provider lookup, per-turn recall and prompt hydration overlap. Prompt
     initialization is lazy; current memory, mode and assistant state are resolved
     independently and only change the outbound prefix when their content changes. Windowing only touches conversation
     messages and preserves the canonical persisted system prefix. */
  const projectId = typeof parsed.projectId === 'string' ? parsed.projectId : undefined;
  const querySessionId = req.query.sessionId;
  const sessionId = typeof querySessionId === 'string' ? querySessionId : parsed.sessionId;
  if (
    (querySessionId !== undefined && typeof querySessionId !== 'string') ||
    (sessionId !== undefined && !z.string().uuid().safeParse(sessionId).success) ||
    (parsed.sessionId && sessionId !== parsed.sessionId)
  ) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Invalid or conflicting sessionId');
  }
  const context = splitPromptContext(messages, mode);
  /* Auto resolves to one stable, moderate level instead of falling through to
     whatever the provider happens to default to (often high/max) or letting
     keyword heuristics flip it per turn. Explicit picker choices always win. */
  const effectiveEffort = reasoning_effort ?? 'medium';
  const providerPromise = parsed.providerId
    ? getSelectedApiKey(req.userId, parsed.providerId)
    : getActiveApiKey(req.userId);
  const attachmentPromise =
    parsed.ephemeral === true
      ? null
      : resolveAttachedText(messages, req.userId ?? undefined, options.signal);
  const ragPromise = resolveRagContext(
    messages,
    parsed.ragSessionId,
    req.userId ?? undefined,
    options.signal,
  );
  const learningPromise =
    mode === 'tutor' && parsed.learningMode
      ? buildLearningModeTurn(parsed.learningMode, parsed.learningFocus)
      : Promise.resolve(null);
  // Freeze only the base profile and context; refresh mutable instructions and
  // memories on the outbound request, never by rewriting the snapshot.
  const memoryPromise =
    parsed.ephemeral === true
      ? Promise.resolve(null)
      : resolveMemoryContext(req.userId ?? undefined, projectId, undefined, context.conversation);
  const tutorMapPromise =
    mode === 'tutor' && parsed.ephemeral !== true
      ? resolveTutorKnowledgeMapContext(sessionId, req.userId ?? undefined)
      : Promise.resolve(null);
  const redoMistakePromise =
    mode === 'tutor' && parsed.ephemeral !== true
      ? resolveRedoMistakeContext(sessionId, req.userId ?? undefined, parsed.redoMistakeId)
      : Promise.resolve(null);
  const learnerMistakesPromise =
    mode === 'tutor' && parsed.ephemeral !== true
      ? resolveLearnerMistakesContext(req.userId ?? undefined)
      : Promise.resolve(null);
  const teacherPromise = mode === 'tutor' ? getTeacherModePrompt() : Promise.resolve(null);
  const assistantPromise = resolveAssistantInstructions(
    parsed.assistantId,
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
  const [
    provider,
    storedPrompt,
    ragBlock,
    attachedText,
    learningTurn,
    memoryBlock,
    tutorMap,
    learnerMistakesBlock,
    redoMistakeBlock,
    teacherPrompt,
    assistantPrompt,
  ] = await Promise.all([
    providerPromise,
    promptPromise,
    ragPromise,
    attachmentPromise,
    learningPromise.catch(() => null),
    memoryPromise,
    tutorMapPromise,
    learnerMistakesPromise,
    redoMistakePromise,
    teacherPromise,
    assistantPromise,
  ]);
  const safeExtraBody = sanitizeExtraBody(extra_body);

  if (!provider) {
    if (parsed.providerId)
      throw new ApiError(
        400,
        'NO_PROVIDER',
        'The selected model is no longer available. Select a configured model.',
        undefined,
        false,
      );
    throw new ApiError(503, 'NO_PROVIDER', 'No active LLM provider configured');
  }
  if (!provider.keyPlaintext) {
    console.error(
      '[chat] Provider key decryption failed for provider:',
      provider.id,
      provider.label,
    );
    throw new ApiError(
      503,
      'KEY_DECRYPT_FAILED',
      'API key decryption failed. Please re-enter your API key in Settings.',
      undefined,
      false,
    );
  }

  validateThinkingMode(provider.model, effectiveEffort, safeExtraBody);

  /* The prompt rule is the one effort lever every thinking model shares.
     Wire effort is dropped for any model whose capability is not
     'supported' — MiniMax-M3 ignores the field entirely — so gating the
     instruction on wire support made Low/Medium/High decorative exactly
     where no wire knob exists. Adaptive thinkers modulate how long they
     deliberate from instructions, which makes the prompt rule real control
     rather than a false promise. The fast posture is the default rather
     than a pick: an undeclared turn answers promptly unless Auto detects a
     genuinely complex question. Models that never think need no rule, and
     Instant needs none either —
     the wire already silences deliberation where the model allows it. */
  const promptEffort = resolvePromptReasoningEffort(provider.model, effectiveEffort);
  /* Retrieval-based few-shot compensation (ADR 0031 phase 4). Channel
     choices, both load-bearing:
     - serverTurn (not recall): recall content is wrapped in untrusted
       client_context_data and the server policy tells the model to ignore
       instructions there, but these examples are server-static content —
       only the selection varies with the user text, never the bytes.
     - endpoint gate: the caller opts in. The streaming route is the only
       path that can render inline surfaces; the synchronous route serves
       auxiliary generation (title refinement, studio writing) where the
       tokens would be pure quota cost. Incognito chat streams too, so it
       keeps its examples.
     Retrieval is self-gating: no keyword match, no block, zero tokens. */
  const inlineExamplesBlock =
    process.env.INTELLIGENT_UI_INLINE === '0' || options.inlineUiExamples !== true
      ? null
      : renderInlineUiExamplesBlock(
          retrieveInlineUiExamples(lastUserText(context.conversation)),
        );
  const { systemPrompt, conversation } = composeChatTurnPrompt(storedPrompt, context, {
    reasoningEffort: promptEffort,
    teacherPrompt,
    assistantPrompt,
    recall: [
      ragBlock?.prompt,
      memoryBlock?.prompt,
      tutorMap,
      learnerMistakesBlock,
      redoMistakeBlock,
    ],
    clientTimeZone: parsed.clientTimeZone,
    learningTurn:
      [learningTurn, inlineExamplesBlock, buildReplyLanguageTurn(parsed.replyLanguage)]
        .filter(Boolean)
        .join('\n\n') || null,
  });
  let outboundPrompt = systemPrompt;
  if (provider.isBuiltIn) {
    const [limitErr, identity] = await Promise.all([
      checkBeagleMonthlyLimit(req.userId, req.user?.tier),
      getBeagleSystemPrompt(),
    ]);
    if (limitErr) throw new ApiError(429, 'MONTHLY_LIMIT', limitErr.message, undefined, false);
    outboundPrompt = insertProviderIdentity(systemPrompt, identity);
  }

  const systemMessage: ProviderMessage = { role: 'system', content: outboundPrompt };
  let finalMessages = [systemMessage, ...conversation];
  const pdfSources: PdfPageTurnSource[] = [];

  // Windowing can replace old conversation with a rolling summary, never
  // regenerate or compress away the frozen system prefix. Include its real
  // size rather than later client-supplied system messages that we ignore.
  try {
    /* the conversation budget follows the
       window of the model that will actually serve this turn. It used to be
       one global constant (100 000 tokens) for every model, which is wrong
       in both directions: a 1M-token model was compressed far too early (and
       paid for a summary it did not need), while a model with a smaller
       window was allowed past the point where the provider rejects the
       request with a context-length 400 — a failure the compatibility chain
       treats as terminal. */
    const toolSchemaTokens = options.toolCtxPromise
      ? await options.toolCtxPromise
          .then((ctx) => estimateToolSchemaTokens(ctx?.initialToolDefs ?? ctx?.toolDefs))
          .catch(() => 0)
      : 0;
    const budget = resolveContextBudget(provider.model, {
      overrideTokens: Number(process.env.CHAT_CONTEXT_MAX_TOKENS),
      reserveTokens: max_tokens ?? DEFAULT_MAX_TOKENS,
      toolSchemaTokens,
    });
    if (budget.fixedOverflow || (toolSchemaTokens > 0 && budget.budget <= 1)) {
      /* The tool schemas plus the reply reserve cannot fit the declared
       * input window (or the unknown-model fallback floor). Compression
       * cannot fix this; surface it so the operator can add the model to
       * the registry, lower the tool surface, or set
       * CHAT_CONTEXT_MAX_TOKENS. */
      console.warn(
        '[chat/prepare] fixed prompt and tool schemas exceed the model input window',
        JSON.stringify({
          model: provider.model,
          contextWindow: budget.contextWindow,
          budget: budget.budget,
          source: budget.source,
          toolSchemaTokens,
          reserveTokens: max_tokens ?? DEFAULT_MAX_TOKENS,
        }),
      );
    }
    const softRaw = Number(process.env.CHAT_CONTEXT_SOFT_TOKENS ?? '24000');
    const soft = Number.isFinite(softRaw) && softRaw > 0 ? Math.floor(softRaw) : budget.budget;
    const trigger = Math.min(budget.budget, soft);
    if (estimateContextMessageTokens(finalMessages) > trigger) {
      const { compressSessionMessages } =
        await import('../../../services/embeddings/sessionCompressor.js');
      const rawKeep = Number(process.env.CHAT_CONTEXT_KEEP_TURNS);
      const compressed = await compressSessionMessages(conversation, {
        ...(req.userId && sessionId ? { cacheScope: `${req.userId}:${sessionId}` } : {}),
        triggerTokens: Math.max(1, trigger - estimateContextMessageTokens([systemMessage])),
        batchTurns: 4,
        ...(Number.isFinite(rawKeep) && rawKeep > 0 ? { keepTurns: Math.floor(rawKeep) } : {}),
      });
      if (compressed.didCompress && compressed.messages.length) {
        // The persistence compressor emits summary.rawText; adapt it to the
        // provider wire format and keep it untrusted, not a new system rule.
        const wireMessages = compressed.messages.map((m) => ({
          ...m,
          content: m.content ?? m.rawText ?? '',
        })) as ProviderMessage[];
        finalMessages = [systemMessage, ...splitPromptContext(wireMessages, mode).conversation];
        console.info(
          '[chat] context window compression',
          JSON.stringify({
            droppedTurns: compressed.droppedTurns,
            summarizer: compressed.summarizer,
            budget: trigger,
            budgetSource: budget.source,
            contextWindow: budget.contextWindow ?? null,
          }),
        );
      }
    }
    // Preserve the existing history window. An excerpt must not trigger
    // another summarizer request or displace an earlier conversation turn.
    if (attachedText?.sources.length) {
      finalMessages = addAttachedText(
        finalMessages,
        attachedText,
        trigger - estimateContextMessageTokens(finalMessages),
        options.validatedPayload && parsed.pdfPageCitations && req.userId
          ? { owner: req.userId, sources: pdfSources } : undefined,
      );
    }
  } catch (err) {
    pdfSources.length = 0;
    console.warn('[chat] context window compression skipped:', (err as Error).message);
  }

  /* A vision-capable model reads attached images itself. The client only
     sends a fileId pointer, so inline the owned upload as an image part
     here. Text-only providers keep the pointer/read_attachment path. */
  finalMessages = await addNativeImages(finalMessages, provider, req.userId ?? undefined);

  /* frontend upload validation is the fast path,
     but the server must close the trust gap for stale clients, direct API
     callers, and a model switch while an image is being prepared. Reject
     before token estimation or an upstream request so the response is an
     explicit capability error instead of a silent text-only degradation. */
  if (containsImageUrlParts(finalMessages) && !isMultimodalProvider(provider)) {
    throw new ApiError(
      400,
      'MODEL_NOT_MULTIMODAL',
      'The selected model is not marked as multimodal and cannot process image attachments. Enable Multimodal for this model or select a vision-capable model.',
      undefined,
      false,
    );
  }

  /* Preserve the legacy transform for callers that reach this point with
     non-image content. Image-bearing requests have already been rejected
     above, so they can no longer be silently downgraded to text-only. */
  finalMessages = transformMessagesForModel(finalMessages, provider);

  return {
    ok: true,
    payload: {
      messages: finalMessages,
      ...(pdfSources.length ? { pdfSources } : {}),
      provider,
      safeExtraBody,
      mode,
      temperature,
      maxTokens: max_tokens,
      reasoning_effort: effectiveEffort,
      responseSpeed: response_speed,
    },
  };
}
