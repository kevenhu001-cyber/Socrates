/**
 * Finalise one chat turn: abort paths, usage, turn status, assistant message
 * persistence and streaming_text cleanup.
 */
import { rebaseTurnRuntimeText } from '@socrates/core/turnRuntimeText';
import { settleTurnRuntime } from '@socrates/core/turnRuntime';
import type { TurnRuntime } from '@socrates/contracts';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../../../db/index.js';
import { messages, sessions } from '../../../db/schema/index.js';
import { setChatTurnStatus } from '../../../services/core/chatTurns.js';
import { estimateTokens, recordUsage, resolveUsage } from '../../../services/core/usageTracker.js';
import { sanitizePlainText, sanitizeStoredHtml } from '../../../lib/sanitize.js';
import { indexMessageChunks } from '../../../services/embeddings/chunkIndex.js';
import { ApiError } from '../../../lib/errors.js';
import { containsUniqueEvidence, sealKnowledgeEvidence } from '../../../lib/knowledgeEvidence.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import { watchdogError, watchdogExpiryFromReason } from '../../../lib/turnWatchdog.js';
import {
  completedActivitySummary,
  generateReasoningSummary,
} from '../../../services/turnSummary.js';
import { getReasoningSummaryPrompt } from '../../../lib/prompts.js';
import { callChatCompletion } from '../../../services/core/llm/complete.js';
import type { SseEmitter } from './sseEmitter.js';
import type { ChatStreamPipelineContext } from './types.js';
import { hasVisibleAnswer, type ExecutedToolCall } from './turnState.js';

interface FinalizeTurnEvents {
  done(status: 'stopped' | 'failed' | 'done', elapsedMs: number): void;
}

interface FinalizeTurnActivity {
  done(elapsedMs: number): void;
  publicSummary?(text: string): void;
}

export interface FinalizeTurnInput {
  req: ChatStreamPipelineContext['req'];
  emitter: SseEmitter;
  turnEvents: FinalizeTurnEvents;
  activity: FinalizeTurnActivity;
  abortController: AbortController;
  turnId: string | null;
  sessionIdFromQuery: string | null;
  provider: ChatStreamPipelineContext['prep']['payload']['provider'];
  userPrompt: string;
  fullText: string;
  fullReasoning: string;
  turnRuntime: TurnRuntime | null | undefined;
  /* Activities emitted during finalize land on the reducer-owned runtime —
     this accessor returns the latest object so persistence does not lose
     them. */
  currentTurnRuntime?: () => TurnRuntime | null | undefined;
  executedToolCalls: ExecutedToolCall[];
  promptTokens: number;
  completionTokens: number;
  sawProviderUsage: boolean;
  accumulatedProviderUsage: () => { prompt_tokens: number; completion_tokens: number } | null;
  clearTurnTimer: () => void;
  checkpointTurn: () => void;
  onStreamCompleted: () => void;
  activityStartedAt: number;
}

interface PersistTurnMessageInput {
  req: FinalizeTurnInput['req'];
  sessionId: string;
  turnId: string | null;
  provider: FinalizeTurnInput['provider'];
  fullText: string;
  fullReasoning: string;
  turnRuntime: TurnRuntime | null | undefined;
  executedToolCalls: ExecutedToolCall[];
  summary: string | null;
  completed?: boolean;
}

/**
 * One write path for the assistant message, shared by the completed, the
 * stopped and the failed turn. A stopped or failed turn has usually already
 * streamed text the user read: dropping it here is what made a reload lose an
 * answer the screen had shown (only chat_turns kept it).
 */
async function persistTurnMessage(args: PersistTurnMessageInput): Promise<void> {
  const { req, sessionId, turnId, provider, fullText, fullReasoning } = args;
  const db = getDb();
  const assistantClientId =
    typeof req.body?.clientTurn?.assistantClientId === 'string' &&
    req.body.clientTurn.assistantClientId
      ? req.body.clientTurn.assistantClientId
      : turnId
        ? `ast-${turnId}`
        : `ast-${Date.now()}`;
  const safeContent = sanitizeStoredHtml(fullText);
  const safeRaw = sanitizePlainText(fullText);
  const storedTurnRuntime = rebaseTurnRuntimeText(args.turnRuntime, fullText, safeRaw);
  const storedToolCalls =
    safeRaw === fullText
      ? args.executedToolCalls
      : args.executedToolCalls.map((call) =>
          call.textOffset == null
            ? call
            : { ...call, textOffset: sanitizePlainText(fullText.slice(0, call.textOffset)).length },
        );

  const [inserted] = await db
    .insert(messages)
    .values({
      sessionId,
      role: 'assistant',
      content: safeContent,
      html: safeContent,
      rawText: safeRaw,
      reasoningContent: fullReasoning || null,
      /* Persisted so a session reload keeps the retrospective instead of
         recomputing a first-sentence slice. Null for a failed turn. */
      summary: args.summary,
      toolCalls: storedToolCalls,
      turnRuntime: storedTurnRuntime,
      model: provider.model,
      clientId: assistantClientId,
      type: 'assistant',
    })
    .onConflictDoUpdate({
      target: [messages.sessionId, messages.clientId],
      set: {
        content: safeContent,
        html: safeContent,
        rawText: safeRaw,
        reasoningContent: fullReasoning || null,
        summary: args.summary,
        toolCalls: storedToolCalls,
        turnRuntime: storedTurnRuntime,
        model: provider.model,
      },
    })
    .returning({ id: messages.id });

  if (args.completed && inserted?.id && safeRaw && req.userId) {
    // Supplement the saved message; a missing provenance chip must not fail
    // an otherwise complete answer. Only a tool that actually ran can bind.
    await bindKnowledgeEvidence(
      req.userId,
      sessionId,
      inserted.id,
      safeRaw,
      args.executedToolCalls,
    ).catch((error) =>
      console.warn(
        '[chat/stream] Tutor evidence binding failed:',
        error instanceof Error ? error.name : 'Error',
      ),
    );
  }

  if (inserted?.id && safeRaw) {
    void indexMessageChunks(inserted.id, sessionId, safeRaw).catch((idxErr) =>
      console.warn('[chat/stream] chunk index failed:', (idxErr as Error).message),
    );
  }

  await db
    .update(sessions)
    .set({
      preview: safeRaw.slice(0, 200),
      updatedAt: new Date(),
      streamingText: null,
      streamingReasoning: null,
    })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, req.userId!)));
}

async function bindKnowledgeEvidence(
  owner: string,
  sessionId: string,
  messageId: string,
  text: string,
  calls: ExecutedToolCall[],
) {
  const candidates = new Map<string, string>();
  for (const call of calls) {
    if (call.name !== TOOL_NAMES.updateKnowledgeMap || call.status !== 'completed' || call.isError)
      continue;
    const nodes = (call.input as { nodes?: unknown })?.nodes;
    if (!Array.isArray(nodes)) continue;
    for (const value of nodes) {
      const { name, evidence } = (value || {}) as { name?: unknown; evidence?: unknown };
      if (typeof name === 'string' && typeof evidence === 'string') {
        candidates.set(
          name
            .trim()
            .replace(/\u0000/g, '')
            .toLocaleLowerCase(),
          evidence.replace(/\u0000/g, '').trim(),
        );
      }
    }
  }
  for (const [name, quote] of candidates) {
    if (!containsUniqueEvidence(text, quote)) candidates.delete(name);
  }
  if (!candidates.size) return;

  const where = and(eq(sessions.id, sessionId), eq(sessions.userId, owner));
  await getDb().transaction(async (tx) => {
    const [session] = await tx
      .select({ nodes: sessions.kbNodes })
      .from(sessions)
      .where(where)
      .for('update')
      .limit(1);
    if (!Array.isArray(session?.nodes)) return;
    let changed = false;
    const nodes = session.nodes.map((value) => {
      if (!value || typeof value !== 'object') return value;
      const { name, lastEvidence } = value as Record<string, unknown>;
      if (
        typeof name !== 'string' ||
        typeof lastEvidence !== 'string' ||
        candidates.get(name.toLocaleLowerCase()) !== lastEvidence
      )
        return value;
      changed = true;
      return {
        ...value,
        evidenceReference: sealKnowledgeEvidence(owner, sessionId, name, lastEvidence, messageId),
      };
    });
    if (changed) await tx.update(sessions).set({ kbNodes: nodes }).where(where);
  });
}

export async function finalizeTurn(input: FinalizeTurnInput): Promise<void> {
  const {
    req,
    emitter,
    turnEvents,
    activity,
    abortController,
    turnId,
    sessionIdFromQuery,
    provider,
    userPrompt,
    fullText,
    fullReasoning,
    executedToolCalls,
    promptTokens,
    completionTokens,
    sawProviderUsage,
    accumulatedProviderUsage,
    clearTurnTimer,
    checkpointTurn,
    onStreamCompleted,
    activityStartedAt,
  } = input;
  let turnRuntime = input.turnRuntime;

  const watchdogExpiry = watchdogExpiryFromReason(abortController.signal.reason);
  const failure = watchdogExpiry
    ? watchdogError(watchdogExpiry)
    : !abortController.signal.aborted &&
        !hasVisibleAnswer({ fullText, turnRuntime, executedToolCalls })
      ? new ApiError(
          502,
          'CHAT_NO_ANSWER',
          'The model ended without an answer. Try again or switch models.',
          null,
          false,
        )
      : null;

  /* Abort guard — with no turn bound, a client disconnect during tool
   * execution skips finalisation (writing [DONE] to a closed socket would
   * throw, and the recordUsage below would charge for an incomplete
   * response). With a turn bound the socket close only detached the feed
   * (see the response close handler): the run continues detached unless
   * the abort came from an explicit Stop (turn_interrupted). */
  if (!failure && abortController.signal.aborted && !turnId) {
    turnRuntime = settleTurnRuntime(turnRuntime, 'stopped');
    /* Still record partial usage so the operator can see incomplete
     * responses in the heatmap and diagnose client-drop patterns. */
    if (
      req.userId &&
      (fullText.length > 0 || (promptTokens && promptTokens > 0) || sawProviderUsage)
    ) {
      const settled = resolveUsage(accumulatedProviderUsage(), {
        promptTokens,
        completionTokens: estimateTokens(fullText),
      });
      recordUsage({
        userId: req.userId,
        model: provider.model,
        sessionId: sessionIdFromQuery,
        promptTokens: settled.promptTokens,
        completionTokens: settled.completionTokens,
        source: 'chat',
        usageSource: settled.usageSource,
      });
    }
    return;
  }
  if (!failure && abortController.signal.aborted && turnId) {
    turnRuntime = settleTurnRuntime(turnRuntime, 'stopped');
    turnEvents.done('stopped', Date.now() - activityStartedAt);
    // Explicit Stop on a bound turn: persist the partial answer so a
    // re-attach sees what had streamed, then stop. The row itself was
    // already flipped to interrupted by the interrupt endpoint.
    clearTurnTimer();
    checkpointTurn();
    if (
      req.userId &&
      (fullText.length > 0 || (promptTokens && promptTokens > 0) || sawProviderUsage)
    ) {
      const settled = resolveUsage(accumulatedProviderUsage(), {
        promptTokens,
        completionTokens: estimateTokens(fullText),
      });
      recordUsage({
        userId: req.userId,
        model: provider.model,
        sessionId: sessionIdFromQuery,
        promptTokens: settled.promptTokens,
        completionTokens: settled.completionTokens,
        source: 'chat',
        usageSource: settled.usageSource,
      });
      if (sessionIdFromQuery && (fullText.length > 0 || executedToolCalls.length > 0)) {
        try {
          await persistTurnMessage({
            req,
            sessionId: sessionIdFromQuery,
            turnId,
            provider,
            fullText,
            fullReasoning,
            turnRuntime,
            executedToolCalls,
            summary: null,
          });
        } catch (err) {
          console.error('[chat/stream] persist interrupted message failed:', err);
        }
      }
    }
    return;
  }

  /* Retrospectives use observed execution facts. Never keep generation
     active after the answer merely to await a decorative provider call. */
  const turnSummary = completedActivitySummary({
    question: userPrompt,
    // Synthetic inline-UI records position the surface for replay; the model
    // never invoked a tool, so they must not read as one in the summary line.
    toolCalls: executedToolCalls.filter(
      (call) => !(call as { uiInline?: boolean }).uiInline,
    ),
    hasReasoning: Boolean(fullReasoning.trim()),
  });
  /* Providers without a native reasoning-summary channel still owe the UI a
     public thinking summary: synthesize one from the reasoning the turn
     already produced instead of ever showing private chain-of-thought. The
     emit lands in the live stream and in turnRuntime before it is settled
     and persisted. */
  if (!failure && fullReasoning.trim() && !hasPublicReasoningSummary(turnRuntime)) {
    const summary = await synthesizeReasoningSummary({
      req,
      provider,
      question: userPrompt,
      reasoning: fullReasoning,
    });
    if (summary) {
      activity.publicSummary?.(summary);
      /* The emit reduced a new runtime object into the pipeline state —
         re-read it so the summary activity is persisted below. */
      turnRuntime = input.currentTurnRuntime?.() ?? turnRuntime;
    }
  }
  if (failure) {
    // Session history does not replay the terminal SSE event. Persist the same
    // failed runtime lifecycle that the live transcript already received.
    turnRuntime = settleTurnRuntime(turnRuntime, 'failed');
    emitter.fatal(failure);
  }

  /* Done — record usage, clear streaming text, and close the stream.
   * Both chat_turns and sessions.messages are now persisted server-side
   * so client disconnection mid-stream never drops dialogue history. */
  if (req.userId) {
    /* Prefer what the provider says it billed. resolveUsage falls back to
       the chars/4 estimate when the upstream reported nothing (gateway
       ignored stream_options, or the stream ended before the usage frame)
       and tags the row so an aggregate can separate measured from guessed. */
    const settled = resolveUsage(accumulatedProviderUsage(), { promptTokens, completionTokens });
    recordUsage({
      userId: req.userId,
      model: provider.model,
      sessionId: sessionIdFromQuery,
      promptTokens: settled.promptTokens,
      completionTokens: settled.completionTokens,
      source: 'chat',
      usageSource: settled.usageSource,
    });
  }
  if (failure) {
    /* The user may already have read this text: a failed generation must not
     * erase it from the session (only chat_turns kept it before). */
    if (sessionIdFromQuery && req.userId) {
      if (fullText || executedToolCalls.length > 0) {
        try {
          await persistTurnMessage({
            req,
            sessionId: sessionIdFromQuery,
            turnId,
            provider,
            fullText,
            fullReasoning,
            turnRuntime,
            executedToolCalls,
            summary: null,
          });
        } catch (err) {
          console.error('[chat/stream] persist failed-turn partial message failed:', err);
        }
      } else {
        /* A turn that failed before it produced a byte still has to drop the
           streaming mirror the close handler wrote; leaving it behind makes a
           reload render a spinner that can never finish. */
        await getDb()
          .update(sessions)
          .set({ streamingText: null, streamingReasoning: null })
          .where(and(eq(sessions.id, sessionIdFromQuery), eq(sessions.userId, req.userId)))
          .catch((err) => {
            console.error('[chat/stream] clear failed-turn stream failed:', err.message);
          });
      }
    }
    if (turnId) {
      clearTurnTimer();
      checkpointTurn();
      await setChatTurnStatus(turnId, 'failed', {
        fullText: fullText || null,
        fullReasoning: fullReasoning || null,
        toolCalls: executedToolCalls,
        turnRuntime,
        error: failure.message,
      }).catch(() => {});
    }
    return;
  }

  /* The live stream settles its runtime on `turn.done`; a completed message
     persisted while the runtime is still `live` would keep aborted streams as
     `streaming` on reload and could keep dropped surfaces out of display. */
  turnRuntime = settleTurnRuntime(turnRuntime, 'done');
  let persistenceFailure: unknown;
  //  & backend persistence — save completed assistant message to messages table
  if (sessionIdFromQuery && req.userId && (fullText || executedToolCalls.length > 0)) {
    try {
      await persistTurnMessage({
        req,
        sessionId: sessionIdFromQuery,
        turnId,
        provider,
        fullText,
        fullReasoning,
        turnRuntime,
        executedToolCalls,
        summary: turnSummary,
        completed: true,
      });
    } catch (err) {
      console.error('[chat/stream] Failed to persist completed assistant message:', err);
      persistenceFailure = err;
    }
  } else if (sessionIdFromQuery) {
    const db = getDb();
    try {
      await db
        .update(sessions)
        .set({ streamingText: null, streamingReasoning: null })
        .where(and(eq(sessions.id, sessionIdFromQuery), eq(sessions.userId, req.userId!)));
    } catch (err) {
      persistenceFailure = err;
      console.error('[chat/stream] Failed to clear completed session stream:', err);
    }
  }

  if (!persistenceFailure && turnId) {
    clearTurnTimer();
    try {
      await setChatTurnStatus(turnId, 'completed', {
        fullText: fullText || null,
        fullReasoning: fullReasoning || null,
        toolCalls: executedToolCalls,
        turnRuntime,
      });
    } catch (err) {
      persistenceFailure = err;
    }
  }

  if (persistenceFailure) {
    const error = new ApiError(
      500,
      'CHAT_PERSISTENCE_FAILED',
      'The response was generated but could not be saved. Please retry.',
      null,
      true,
    );
    if (turnId) {
      await setChatTurnStatus(turnId, 'failed', {
        fullText: fullText || null,
        fullReasoning: fullReasoning || null,
        toolCalls: executedToolCalls,
        turnRuntime: settleTurnRuntime(turnRuntime, 'failed'),
        error: error.message,
      }).catch(() => {});
    }
    emitter.fatal(error);
    return;
  }

  /* The client sees terminal success only after the session reply and turn
     snapshot are durable, so an immediate reload can restore the answer. */
  onStreamCompleted();
  turnEvents.done('done', Date.now() - activityStartedAt);
  activity.done(Date.now() - activityStartedAt);
  if (turnSummary) emitter.event('turn_summary', { summary: turnSummary });
  emitter.finish();
}

/** A turn already carries a provider-emitted public reasoning summary. */
function hasPublicReasoningSummary(runtime: TurnRuntime | null | undefined): boolean {
  return Boolean(
    runtime?.activities?.some(
      (entry) =>
        entry.kind === 'reasoning_summary' &&
        typeof entry.text === 'string' &&
        Boolean(entry.text.trim()),
    ),
  );
}

/**
 * One bounded non-streaming call on the turn's own provider asking for the
 * public summary line. Never throws — a missing summary is cosmetic.
 */
async function synthesizeReasoningSummary(args: {
  req: FinalizeTurnInput['req'];
  provider: FinalizeTurnInput['provider'];
  question: string;
  reasoning: string;
}): Promise<string | null> {
  const { req, provider } = args;
  if (!provider.keyPlaintext) return null;
  const keyPlaintext = provider.keyPlaintext;
  try {
    const systemPrompt = await getReasoningSummaryPrompt();
    if (!systemPrompt) return null;
    return await generateReasoningSummary(
      { question: args.question.slice(0, 400), reasoning: args.reasoning },
      {
        systemPrompt,
        timeoutMs: 10_000,
        complete: async (prompt, signal) => {
          const { content } = await callChatCompletion({
            apiBase: provider.url,
            apiKey: keyPlaintext,
            model: provider.model,
            userId: req.userId,
            instantEncoding: provider.instantEncoding ?? null,
            messages: [{ role: 'user', content: prompt }],
            maxTokens: 128,
            temperature: 0.3,
            signal,
          });
          return content;
        },
      },
    );
  } catch (err) {
    console.warn('[chat/stream] reasoning summary synthesis failed:', (err as Error).message);
    return null;
  }
}
