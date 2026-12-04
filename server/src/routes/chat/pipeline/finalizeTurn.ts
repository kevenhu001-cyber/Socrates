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
import { watchdogError, watchdogExpiryFromReason } from '../../../lib/turnWatchdog.js';
import { completedActivitySummary } from '../../../services/turnSummary.js';
import type { SseEmitter } from './sseEmitter.js';
import type { ChatStreamPipelineContext } from './types.js';
import type { ExecutedToolCall } from './turnState.js';

interface FinalizeTurnEvents {
  done(status: 'stopped' | 'failed' | 'done', elapsedMs: number): void;
}

interface FinalizeTurnActivity {
  done(elapsedMs: number): void;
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

/**
 * Tools whose success is itself the visible answer: the transcript draws their
 * result as a card, so a turn that produced no prose still answered. Everything
 * else (search, discovery, contract reads, connector plumbing) is a step, not an
 * answer — a turn that ends after only those has nothing to show the user.
 */
const VISIBLE_ARTIFACT_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
]);

function committedSurfaceCount(runtime: TurnRuntime | null | undefined): number {
  const surfaces = runtime && Array.isArray(runtime.uiSurfaces) ? runtime.uiSurfaces : [];
  return surfaces.filter((surface) => surface && surface.phase === 'committed').length;
}

/**
 * Whether the turn produced something the user can read. A successful tool call
 * is NOT an answer on its own: the models can burn the whole turn on discovery
 * calls (search_connectors / get_ui_contract) and end with zero prose, which
 * used to be recorded as a completed turn with an empty bubble and no retry.
 */
export function hasVisibleAnswer(input: {
  fullText: string;
  turnRuntime: TurnRuntime | null | undefined;
  executedToolCalls: ReadonlyArray<Pick<ExecutedToolCall, 'name' | 'isError'>>;
}): boolean {
  if (String(input.fullText || '').trim().length > 0) return true;
  if (committedSurfaceCount(input.turnRuntime) > 0) return true;
  return input.executedToolCalls.some(
    (call) => call && !call.isError && VISIBLE_ARTIFACT_TOOLS.has(String(call.name || '')),
  );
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
      toolCalls: args.executedToolCalls,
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
        toolCalls: args.executedToolCalls,
        turnRuntime: storedTurnRuntime,
        model: provider.model,
      },
    })
    .returning({ id: messages.id });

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
    toolCalls: executedToolCalls,
    hasReasoning: Boolean(fullReasoning.trim()),
  });
  if (failure) {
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
        turnRuntime: settleTurnRuntime(turnRuntime, 'failed'),
        error: failure.message,
      }).catch(() => {});
    }
    return;
  }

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
    checkpointTurn();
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
