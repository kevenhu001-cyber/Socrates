/**
 * One chat turn's tool-calling loop.
 *
 * Owns upstream hops, canonical tool-name/argument repair, concurrent
 * dispatch, usage accumulation, length-continue retries, the empty-answer
 * repair hop and the per-turn tool degradation policy. The mutable state
 * object receives the answer, reasoning, runtime and usage when the loop
 * unwinds.
 */
import type { TurnRuntime } from '@socrates/contracts';
import { normalizeTurnSource } from '@socrates/core/turnEvidence';
import { createToolMarkupFilter } from '@socrates/core/turnRuntimeText';
import { requestMessages as clientMessages } from './requestBody.js';
import {
  getToolActivityCaptionPrompt,
  getAnswerRecoveryPrompt,
  getToolProtocolRecoveryPrompt,
} from '../../../lib/prompts.js';
import { createUiPhotos } from '../../../services/intelligentUiPhotos.js';
import { createInlineUiFenceScanner } from '../../../services/intelligentUiFenceScanner.js';
import { CONNECTOR_TOOL_NAMES } from '../../../services/integrations/connectorTools.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import {
  estimateTokens,
  normalizeProviderUsage,
  recordUsage,
  resolveUsage,
} from '../../../services/core/usageTracker.js';
import { setChatTurnStatus } from '../../../services/core/chatTurns.js';
import { streamChatCompletion } from '../../../services/core/llm/stream.js';
import type { TurnCompatibility } from '../../../services/core/llm/types.js';
import { annotateSpan, withSpan } from '../../../lib/telemetry.js';
import type { ChatTiming } from '../../../lib/chatTiming.js';
import type { createTurnWatchdog } from '../../../lib/turnWatchdog.js';
import {
  normalizeToolCalls,
  sanitizeToolCallForProtocol,
  wrapUntrustedToolResult,
} from '../../../services/tools/toolCallSafety.js';
import { prepareToolBatch, withActivityCaptions } from './prepareToolBatch.js';
import { planToolHop } from './toolHopPlan.js';
import { dispatchToolCalls } from '../../../services/tools/toolScheduler.js';
import {
  appendEphemeralTailNote,
  appendNativeToolContract,
  appendToolRoutingHints,
  prependCodeInterpreterPrompt,
  renderTurnNote,
} from '../prepare/prompts.js';
import { SseEmitter } from './sseEmitter.js';
import { resolveErrorLocale } from '../../../lib/errorMessages.js';
import { createToolRunner } from './toolRunner.js';
import { summarizeToolRun } from '../../../services/tools/toolRunSummary.js';
import type { StreamToolContext } from './toolContext.js';
import type { createTurnEventController } from '../../../services/turnEvents.js';
import type { createTurnActivityController } from '../../../services/turnActivity.js';
import type {
  ChatStreamPipelineContext,
  StreamMessage,
  ToolCall,
  ToolCallDelta,
  ToolResult,
} from './types.js';
import {
  hasVisibleAnswer,
  backgroundActionReceipt,
  imageSearchResultsForRecord,
  executionArtifactsForRecord,
  type ExecutedToolCall,
  type ToolLoopState,
} from './turnState.js';

export interface ToolLoopInput {
  req: ChatStreamPipelineContext['req'];
  emitter: SseEmitter;
  timing: ChatTiming;
  watchdog: ReturnType<typeof createTurnWatchdog>;
  abortController: AbortController;
  turnId: string | null;
  sessionIdFromQuery: string | null;
  projectIdFromBody: string | null;
  provider: ChatStreamPipelineContext['prep']['payload']['provider'];
  /* The user's message — used for localized tool captions and action receipts. */
  userPrompt?: string;
  finalMessages: StreamMessage[];
  safeExtraBody: Record<string, unknown> | undefined;
  mode: 'tutor' | 'chat';
  temperature: number;
  maxTokens: number | undefined;
  reasoning_effort?: 'none' | 'low' | 'medium' | 'high';
  responseSpeed: 'standard' | 'fast';
  toolCtxPromise: Promise<StreamToolContext>;
  turnEvents: ReturnType<typeof createTurnEventController>;
  activity: ReturnType<typeof createTurnActivityController>;
  state: ToolLoopState;
  promptTokens: number;
  reportTtfb: (kind: 'content' | 'reasoning') => void;
  checkpointTurn: () => void;
  clearTurnTimer: () => void;
}

/**
 * Some models repeat the answer when retrying a citation. Ignore only an
 * exact, bounded prefix of prose this turn already displayed. A mismatch
 * flushes the buffer verbatim; a new paragraph after the copy stays visible.
 */
function citationRetryPrefix(previous: string) {
  const visible = previous.trimEnd();
  let pending = '';
  let decided = visible.length === 0;
  return (chunk: string, final = false): string => {
    if (decided) return chunk;
    pending += chunk;
    const suffix = pending.startsWith(visible) ? pending.slice(visible.length) : null;
    const paragraphBreak = suffix?.match(/^\r?\n[ \t]*\r?\n/)?.[0];
    if (!final && !paragraphBreak) {
      if (visible.startsWith(pending)) return '';
      if (suffix !== null && suffix.length <= 32 && !suffix.trim()) return '';
    }
    decided = true;
    if (paragraphBreak && suffix !== null) {
      const separator = /\r?\n[ \t]*\r?\n$/.test(previous) ? '' : paragraphBreak;
      return separator + suffix.slice(paragraphBreak.length);
    }
    if (final && suffix !== null && !suffix.trim()) return '';
    return pending;
  };
}

export async function runToolLoop(input: ToolLoopInput): Promise<'failed' | void> {
  const {
    req,
    emitter,
    timing,
    watchdog,
    abortController,
    turnId,
    sessionIdFromQuery,
    projectIdFromBody,
    provider,
    userPrompt,
    finalMessages,
    safeExtraBody,
    mode,
    temperature,
    maxTokens,
    reasoning_effort,
    responseSpeed,
    toolCtxPromise,
    turnEvents,
    activity,
    state,
    promptTokens,
    reportTtfb,
    checkpointTurn,
    clearTurnTimer,
  } = input;

  let fullText = state.fullText;
  let fullReasoning = state.fullReasoning;
  let completionTokens = 0;
  let usagePromptTotal = 0;
  let usageCompletionTotal = 0;
  let sawProviderUsage = false;
  const executedToolCalls = state.executedToolCalls;
  /* Generated row captions run off the critical path: each resolves into a
     `tool_summary` SSE patch (live + replay) and stamps the executed call
     so a reload keeps the caption. Drained briefly at loop end so a fast
     finish does not strand one mid-flight. */
  const pendingToolSummaries = new Set<Promise<void>>();
  const toolSummaries = new Map<string, string>();
  const scheduleToolSummary = (call: {
    id: string;
    name: string;
    args: unknown;
    result: import('./types.js').ToolResult;
  }) => {
    if (call.result.status !== 'completed') return;
    const task = summarizeToolRun(
      { toolName: call.name, args: call.args, result: call.result, userPrompt: userPrompt ?? '' },
      { provider, signal: abortController.signal },
    )
      .then((summary) => {
        if (!summary) return;
        toolSummaries.set(call.id, summary);
        const entry = executedToolCalls.find((c) => c.id === call.id);
        if (entry) entry.summary = summary;
        emitter.event('tool_summary', { id: call.id, name: call.name, summary });
      })
      .catch(() => {});
    pendingToolSummaries.add(task);
    void task.finally(() => pendingToolSummaries.delete(task));
  };

  function addProviderUsage(raw: unknown): void {
    const usage = normalizeProviderUsage(raw);
    if (!usage) return;
    sawProviderUsage = true;
    usagePromptTotal += usage.promptTokens;
    usageCompletionTotal += usage.completionTokens;
  }

  function accumulatedProviderUsage(): { prompt_tokens: number; completion_tokens: number } | null {
    if (!sawProviderUsage) return null;
    return { prompt_tokens: usagePromptTotal, completion_tokens: usageCompletionTotal };
  }

  /* Hoisted for the finalizer: the scanner itself is created once photos
     exists, but the flush must run on every exit path. */
  let inlineScanner: ReturnType<typeof createInlineUiFenceScanner> | null = null;
  const pendingInlineCommits = new Set<Promise<unknown>>();
  try {
    /* ─── Tool-calling loop ─────────────────────────────────────────
     * The LLM may decide mid-stream to call a native tool. We run
     * streamChatCompletion, and on finish_reason === 'tool_calls' we:
     *   1. Emit `event: tool_use` so the client can render a card.
     *   2. Execute each tool call (concurrently where safe).
     *   3. Emit `event: tool_result` with the outcome.
     *   4. Append the tool result as a `role:'tool'` message and
     *      stream another chat completion that wraps up the answer.
     *
     * createToolTurnPolicy owns the degradation policy for the turn:
     * the duplicate-call guard and per-tool failure accounting. There is
     * no call budget — hard volume caps mostly truncated legitimate
     * recovery. A failing tool only withdraws itself; the turn keeps the
     * rest of its toolset, which is the behaviour users previously lost
     * whenever one malformed argument object appeared twice.
     * ───────────────────────────────────────────────────────────── */
    const toolCtx = await toolCtxPromise;
    timing.mark('tools_ready');
    const {
      toolPolicy,
      toolRegistry,
      schemaForTool,
      toolExamples,
      connectorConnectionsByProvider,
      projectConnectorConnectionsByProvider,
      connectorCatalog,
      connectorActivation,
    } = toolCtx;
    const executionResults = new Map<string, import('./types.js').ToolResult>();
    const displayOutputs = new Map<string, string>();
    const runToolCall = createToolRunner({
      publicRuntime: {
        registerSources: turnEvents.registerSources,
        patchUi: turnEvents.patchUi,
        citeSources: (args) => turnEvents.citeSources(args, fullText),
      },
      req,
      turnId,
      sessionIdFromQuery,
      projectIdFromBody,
      mode,
      emitter,
      abortSignal: abortController.signal,
      toolPolicy,
      schemaForTool,
      onResult: (id, result) => executionResults.set(id, result),
      onDisplayOutput: (id, content) => displayOutputs.set(id, content),
      onExecutedCall: scheduleToolSummary,
      connectorConnectionsByProvider,
      projectConnectorConnectionsByProvider,
      connectorCatalog,
      connectorActivation,
    });

    // Only the explicit composer preset requests a native first-hop search.
    // webSearch=true alone means permission, including in ordinary chat.
    const first = clientMessages(req.body)[0];
    const searchPreset =
      req.body?.webSearch === true &&
      first?.role === 'system' &&
      typeof first.content === 'string' &&
      first.content.startsWith('[User custom instructions]\n[web_search]\n');
    /* Kept structurally loose to match the legacy `finalMessages` shape that
       appendNativeToolContract / prependCodeInterpreterPrompt accept. */
    let workingMessages: StreamMessage[] = [...finalMessages];
    /* Calls that exceeded the per-iteration cap on the previous hop and were
     * dropped without executing — surfaced in the contract so the model
     * knows they never ran (they are not echoed upstream either). */
    let lastDroppedCalls = 0;
    let speedFallbackEmitted = false;
    /* finish_reason='length' means the upstream hit max_tokens mid-answer.
       Rather than ending the turn on a truncated sentence, we re-ask the
       model to continue exactly where it stopped — bounded so a pathological
       loop cannot run forever. */
    const rawMaxLengthContinues = Number(process.env.CHAT_LENGTH_CONTINUE_MAX);
    const MAX_LENGTH_CONTINUES =
      Number.isFinite(rawMaxLengthContinues) && rawMaxLengthContinues >= 0
        ? Math.min(5, Math.floor(rawMaxLengthContinues))
        : 2;
    let lengthContinues = 0;
    /* A truncated answer is finished in prose, so the one hop that resumes it
       must not advertise tools. The suppression is per hop: holding it for the
       rest of the turn used to remove every tool after a single `length` stop. */
    let continuingAnswer = false;
    /* A hop can end with no tool call and no prose: models do spend a whole
     * round on discovery calls (search_connectors, get_ui_contract) and then
     * stop on an empty message. Finalisation refuses to persist that, so the
     * turn used to fail with CHAT_NO_ANSWER even though every step succeeded.
     * One tools-disabled repair hop asks for the answer from the results
     * already in the conversation, which is the same machinery the
     * length-continue retry uses. Bounded to a single attempt. */
    const MAX_EMPTY_ANSWER_REPAIRS = process.env.CHAT_EMPTY_ANSWER_REPAIR === '0' ? 0 : 1;
    let emptyAnswerRepairs = 0;
    let markupRepairHop = -1;
    const usedToolCallIds = new Set<string>();
    /* One set per turn: a field a provider already rejected once is skipped
       by later hops instead of paying the same failed round trip again. */
    const turnCompatibility: TurnCompatibility = new Set();
    let citationSealed = false;
    let citationRetryText = '';
    /* The tool surface the model was actually offered — names, definitions
       and the static budget facts — refreshed on every tools-on hop and
       reused verbatim on tools-off (synthesis/continuation) hops. The system
       prompt and the `tools` array are both part of the upstream cacheable
       prefix: if either one changes when the final synthesis hop withdraws
       tools, the longest conversation state of the turn is reprocessed at
       full price. Freezing keeps every hop byte-identical; hop-level intent
       ("no more calls, write the answer") travels in the ephemeral tail
       note and the continuation user-notes instead, and compliant upstreams
       enforce it through tool_choice 'none'. */
    const photos = createUiPhotos(toolPolicy, abortController.signal);
    /* Inline single-pass Intelligent UI (ADR 0031): watch the answer text
       stream for ```sui fences and raise them to first-class surfaces. The
       scanner is turn-scoped (text accumulates across hops) and sees exactly
       the bytes appended to fullText, so its offsets are fullText coordinates. */
    let allowPhotosInline = false;
    let inlineSurfaceId: string | null = null;
    let inlineSurfaceOffset = 0;
    let inlineSurfaceSeq = 0;
    let inlineBody = '';
    /* Commits waiting on a bounded image lookup join the caption drain at
       loop end, so turn.done never beats the merged nodes into the runtime. */
    const stampInlineToolRecord = (
      id: string,
      textOffset: number,
      nodes: import('@socrates/contracts').TurnUiNode[],
    ) => {
      /* Replay/shares/Android all rebuild surfaces from tool records. Stamping
         the committed inline document as a render_intelligent_ui record keeps
         every client on the existing wire contract — no client-side fallback
         needs to know the fence ever was inline prose. Web dedups the surface
         against this record by the shared id. */
      executedToolCalls.push({
        id,
        name: TOOL_NAMES.renderIntelligentUi,
        input: { version: 1, nodes },
        textOffset,
        output: null,
        status: 'completed',
        isError: false,
        /* Not a model-invoked action: the marker keeps retrospective
           summaries and activity counts honest while the record still
           positions the surface for replay, Android and shares. Clients
           ignore unknown fields per the wire contract. */
        uiInline: true,
      });
    };
    inlineScanner =
      process.env.INTELLIGENT_UI_INLINE === '0'
        ? null
        : createInlineUiFenceScanner({
            onOpen: (textOffset) => {
              inlineSurfaceSeq += 1;
              inlineSurfaceId = `inline-${turnId ?? 'turn'}-${inlineSurfaceSeq}`;
              inlineSurfaceOffset = textOffset;
              inlineBody = '';
              turnEvents.inlineUiOpen(inlineSurfaceId, textOffset);
            },
            onBody: (text) => {
              if (!inlineSurfaceId) return;
              inlineBody += text;
              turnEvents.inlineUiBody(inlineSurfaceId, inlineBody, (node, patch) =>
                photos.preview(node, allowPhotosInline, patch),
              );
            },
            onClose: (explicit) => {
              if (!inlineSurfaceId) return;
              const closed = turnEvents.inlineUiClose(inlineSurfaceId, explicit, async (nodes) => {
                // resolve mutates the array in place and returns void.
                await photos.resolve(nodes, allowPhotosInline);
                return nodes;
              });
              const id = inlineSurfaceId;
              const offset = inlineSurfaceOffset;
              if (closed) {
                if (closed.pending) {
                  const task = closed.pending.then((nodes) =>
                    stampInlineToolRecord(id, offset, nodes),
                  );
                  pendingInlineCommits.add(task);
                  void task.finally(() => pendingInlineCommits.delete(task));
                } else {
                  stampInlineToolRecord(id, offset, closed.nodes);
                }
              }
              inlineSurfaceId = null;
              inlineBody = '';
            },
          });
    const captionPrompt = toolCtx.toolDefs.length ? await getToolActivityCaptionPrompt() : null;
    let offeredSurface: {
      names: string[];
      defs: typeof toolCtx.toolDefs;
      limits: Record<string, unknown> | null;
    } | null = null;
    /* No iteration ceiling: the loop ends when a hop emits no tool calls
       (the natural stop), when the client disconnects, or when every tool
       the model keeps calling has withdrawn itself after consecutive
       failures. Length-continue and empty-answer repairs stay separately
       bounded because they re-ask for prose, not tool work. */
    for (let iter = 0; !abortController.signal.aborted; iter++) {
      const {
        toolsAllowed,
        definitions,
        names: activeToolNames,
        limits,
      } = planToolHop(toolCtx, iter, continuingAnswer, state.turnRuntime);
      const allowPhotos =
        toolsAllowed &&
        activeToolNames.includes(TOOL_NAMES.imageSearch) &&
        activeToolNames.includes(TOOL_NAMES.renderIntelligentUi);
      allowPhotosInline = allowPhotos;
      const activeToolDefs = withActivityCaptions(definitions, captionPrompt);
      const proseOnly = continuingAnswer;
      const citationSealedHop = citationSealed && !proseOnly;
      continuingAnswer = false;
      /* The wire surface is the full enabled initial set — including
         patch_intelligent_ui, which the per-hop plan keeps out of the
         EXECUTABLE set until a surface is committed — frozen at the first
         tools-on hop, then extended ONLY when search_connectors activates a
         connected-app tool: that schema has to reach the model or the
         discovery hop was wasted. Everything else that changes mid-turn
         (withdrawals, the patch unlock) is enforced at execution time and
         rides the ephemeral tail note, so the cacheable prefix stays
         byte-identical across the hops where nothing genuinely new was
         discovered. */
      const activated = toolCtx.connectorActivation.active();
      const surfaceNames0 = offeredSurface?.names ?? [];
      const surfaceStale =
        offeredSurface !== null && activated.some((name) => !surfaceNames0.includes(name));
      if (toolsAllowed && activeToolDefs.length > 0 && (!offeredSurface || surfaceStale)) {
        const wireNames = new Set([
          ...toolCtx.initialToolNames,
          ...activated,
          ...(offeredSurface?.names ?? []),
        ]);
        const wireDefs = withActivityCaptions(
          toolCtx.toolDefs
            .filter((tool) => wireNames.has(tool.function?.name || ''))
            .sort((a, b) =>
              String(a.function?.name || '').localeCompare(String(b.function?.name || ''), 'en'),
            ),
          captionPrompt,
        );
        offeredSurface = {
          names: wireDefs.map((tool) => tool.function?.name || ''),
          defs: wireDefs,
          limits,
        };
      }
      /* Appendix inputs come from the frozen surface, not this hop's active
         set: identical bytes on tools-on and tools-off hops alike. On a
         never-tooled turn the surface is null and the empty-registry variant
         renders exactly as before. */
      const surfaceNames = offeredSurface?.names ?? activeToolNames;
      const previousCitationText = citationRetryText;
      const filterCitationPrefix = previousCitationText
        ? citationRetryPrefix(previousCitationText)
        : null;
      citationRetryText = '';
      // Stable tool guidance comes before the changing per-hop budget. A
      // counter update must not invalidate the large visualization/code prefix.
      let requestMessages = await appendToolRoutingHints(
        workingMessages,
        surfaceNames,
        toolCtx.chartTemplate,
        toolCtx.acAnalysis,
        toolCtx.sliderFunction,
        toolCtx.connectorCatalog.services,
      );
      /* Keep the code-runtime appendix aligned with the executable tool
       * list. In particular, the final tools-disabled hop must not tell
       * the model that code_interpreter is callable. The helper inserts
       * the appendix before FINAL_OUTPUT_CONSTRAINTS and is idempotent. */
      if (surfaceNames.includes('code_interpreter')) {
        requestMessages = await prependCodeInterpreterPrompt(requestMessages);
      }
      requestMessages = appendNativeToolContract(requestMessages, surfaceNames, {
        limits: limits ?? offeredSurface?.limits ?? null,
        disabledTools: toolPolicy.disabledTools(),
        examples: toolExamples,
        droppedCalls: lastDroppedCalls,
      });
      /* The mutable half of the turn contract — live counters, withdrawals,
         dropped-call notices — rides ephemerally on the last tool message so
         the system prompt stays byte-stable across hops and upstream prompt
         caching keeps its hit for the whole conversation. */
      const turnNote = renderTurnNote({
        disabledTools: toolPolicy.disabledTools(),
        droppedCalls: lastDroppedCalls,
        finalAnswer: !toolsAllowed && !proseOnly && offeredSurface !== null,
      });
      if (turnNote) {
        requestMessages = appendEphemeralTailNote(requestMessages, turnNote);
      }
      let iterFinishReason: string | null = null;
      const toolCallsThisTurn: ToolCall[] = [];
      /* Content and reasoning emitted during THIS hop only. When the hop
         ends in tool_calls, both must be replayed on the assistant message
         we append to workingMessages — reasoning providers (DeepSeek
         `reasoning_content`, MiniMax `reasoning_details`) treat a bare
         assistant tool-call turn as a protocol violation or silently
         degrade the next hop into re-asking the question. */
      let iterContent = '';
      const markup = createToolMarkupFilter();
      const publish = (raw: string, final = false) => {
        const chunk = filterCitationPrefix ? filterCitationPrefix(raw, final) : raw;
        if (!chunk) return;
        turnEvents.generation();
        iterContent += chunk;
        if (!citationSealedHop) {
          fullText += chunk;
          state.fullText = fullText;
          inlineScanner?.push(chunk);
          emitter.content(chunk);
        }
        completionTokens = estimateTokens(fullText);
        reportTtfb('content');
      };
      let iterReasoning = '';
      let iterReasoningDetails: Record<string, unknown>[] | undefined;

      let upstreamErr: Error | null = null;
      /* One span per upstream call. A tool-using turn makes several, so the
         iteration index is an attribute rather than a separate span name —
         that keeps them groupable while still showing which hop was slow.
         This is the span that answers "was it the provider or was it us". */
      timing.mark('upstream_started');
      /* a new upstream hop is progress too: the turn is
       * alive, it just has not produced bytes yet. */
      watchdog.touch();
      await withSpan(
        'llm.stream',
        {
          'llm.model': provider.model,
          'llm.tools_offered':
            toolsAllowed && activeToolDefs.length > 0
              ? activeToolDefs.length
              : (offeredSurface?.defs.length ?? 0),
          'socrates.tool_iteration': iter,
        },
        async () =>
          await streamChatCompletion(
            {
              apiBase: provider.url,
              apiKey: provider.keyPlaintext,
              model: provider.model,
              userId: req.userId,
              cacheSessionId: sessionIdFromQuery ?? undefined,
              usedToolCallIds,
              turnCompatibility,
              /* the operator's own statement
               * about their endpoint wins over the registry's host heuristic. */
              instantEncoding: provider.instantEncoding ?? null,
              messages: requestMessages,
              maxTokens,
              temperature,
              signal: abortController.signal,
              reasoning_effort,
              response_speed: responseSpeed,
              extra_body: safeExtraBody,
              onPreferenceFallback: (detail) => {
                if (speedFallbackEmitted) return;
                speedFallbackEmitted = true;
                emitter.event('preference_fallback', detail);
              },
              ...(offeredSurface
                ? {
                    /* The wire tools array is the frozen first-hop surface on
                       every hop, so the cacheable prefix stays byte-identical
                       for the whole turn — even when this hop's executable set
                       has shrunk (a withdrawn tool) or grown (patch unlocking
                       after a commit). What the model may actually run is
                       enforced server-side at execution time; the no-calls
                       intent of a synthesis/continuation hop is carried by
                       tool_choice 'none' and the ephemeral tail note. */
                    tools: offeredSurface.defs,
                    tool_choice:
                      iter === 0 && searchPreset && activeToolNames.includes(TOOL_NAMES.webSearch)
                        ? { type: 'function', function: { name: TOOL_NAMES.webSearch } }
                        : toolsAllowed
                          ? 'auto'
                          : 'none',
                  }
                : toolsAllowed && activeToolDefs.length > 0
                  ? {
                      tools: activeToolDefs,
                      tool_choice:
                        iter === 0 && searchPreset && activeToolNames.includes(TOOL_NAMES.webSearch)
                          ? { type: 'function', function: { name: TOOL_NAMES.webSearch } }
                          : 'auto',
                    }
                  : {}),
            } as Parameters<typeof streamChatCompletion>[0],
            // onChunk
            (chunk: string) => {
              watchdog.touch();
              publish(markup.push(chunk));
            },
            // onDone — capture finish_reason so the loop can dispatch, and the
            // provider's `usage` object when it sent one. The tool loop can run
            // several upstream calls per turn, so usage accumulates across
            // iterations rather than being overwritten by the last one.
            ({ finishReason, usage, reasoningDetails }) => {
              iterFinishReason = finishReason;
              iterReasoningDetails = reasoningDetails;
              addProviderUsage(usage);
            },
            // onError
            (err: Error) => {
              upstreamErr = err;
              if (!abortController.signal.aborted) emitter.fatal(err);
            },
            // onReasoning — emit reasoning_content as SSE delta so the
            // client renders the thinking pill. Also accumulate so
            // streaming_text captures it on disconnect.
            (reasoning: string) => {
              activity.thinking();
              turnEvents.reasoning();
              watchdog.touch();
              fullReasoning += reasoning;
              state.fullReasoning = fullReasoning;
              iterReasoning += reasoning;
              reportTtfb('reasoning');
              emitter.reasoning(reasoning);
            },
            // onToolUse — accumulate tool calls for this iteration. Flush
            // happens after the stream ends so the client sees a complete
            // tool_use event even if multiple tool_calls arrive split.
            (tc: ToolCall) => {
              toolCallsThisTurn.push(tc);
            },
            // forward partial tool_call deltas as
            // `event: tool_call_delta` SSE frames. The chat route uses
            // this to let the frontend render the in-progress JSON
            // (typically the Python source for code_interpreter, or the
            // query string for web_search) live, instead of waiting for
            // finish_reason='tool_calls'. The frontend correlates the
            // delta to the eventual tool_use frame via the tool_call id.
            (delta: ToolCallDelta) => {
              watchdog.touch();
              emitter.toolCallDelta(delta);
              turnEvents.toolArguments(delta, fullText.length, (node, patch) =>
                photos.preview(node, allowPhotos, patch),
              );
            },
            (summary: string) => {
              watchdog.touch();
              activity.publicSummary(summary);
            },
          ),
      );

      if (!abortController.signal.aborted && !upstreamErr) publish(markup.finish(), true);
      /* Recorded after the call so a slow turn can be attributed without
         correlating logs: whether the provider reported real token counts is
         itself diagnostic, since a missing usage frame means the stream ended
         early. */
      annotateSpan({
        'llm.finish_reason': iterFinishReason || 'none',
        'llm.response_chars': fullText.length,
        'llm.usage_reported': sawProviderUsage,
        'llm.tool_calls': toolCallsThisTurn.length,
        'llm.tool_markup_filtered': markup.detected,
      });

      if (upstreamErr && !abortController.signal.aborted) {
        // Error path already wrote [DONE] and ended the response.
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
        if (turnId) {
          clearTurnTimer();
          checkpointTurn();
          // An explicit Stop already flipped the row to interrupted via the
          // interrupt endpoint; don't overwrite it with failed.
          if (abortController.signal.reason !== 'turn_interrupted') {
            await setChatTurnStatus(turnId, 'failed', {
              fullText: fullText || null,
              fullReasoning: fullReasoning || null,
              toolCalls: executedToolCalls,
              turnRuntime: state.turnRuntime,
              error: (upstreamErr as Error).message,
            }).catch(() => {});
          }
        }
        return 'failed';
      }

      if (abortController.signal.aborted) break;
      const reasoningForNextHop = iterReasoningDetails?.length
        ? { reasoning_details: iterReasoningDetails }
        : iterReasoning
          ? { reasoning_content: iterReasoning }
          : {};

      /* No per-round call cap: every call the model emitted is normalized
         and dispatched. The duplicate guard and per-tool failure withdrawal
         are the runaway protections, not volume. */
      const boundedToolCalls = normalizeToolCalls(toolCallsThisTurn, {
        iteration: iter,
        maxCalls: Number.MAX_SAFE_INTEGER,
      }) as ToolCall[];

      // No tool call → done — unless the answer was truncated by the output
      // token limit. In that case the partial text is echoed back as an
      // assistant turn plus a "continue" instruction, and the next hop keeps
      // streaming into the same assistant bubble. Bounded by
      // CHAT_LENGTH_CONTINUE_MAX (default 2).
      if (boundedToolCalls.length === 0) {
        // Never manufacture calls from text. Mixed responses with a native
        // call take the ordinary dispatch path and must not be replayed.
        if (markup.detected && markupRepairHop < 0 && !proseOnly && !toolCallsThisTurn.length) {
          const prompt = await getToolProtocolRecoveryPrompt();
          if (prompt?.trim()) {
            markupRepairHop = iter + 1;
            continuingAnswer = !toolsAllowed;
            if (iterContent.trim())
              workingMessages = workingMessages.concat({ role: 'assistant', content: iterContent });
            workingMessages = workingMessages.concat({ role: 'user', content: prompt.trim() });
            continue;
          }
        }
        // Stripped markup isn't a truncation to continue. A marker-only
        // synthesis hop can still use the existing bounded prose recovery.
        if (
          !markup.detected &&
          iterFinishReason === 'length' &&
          iterContent.trim() &&
          lengthContinues < MAX_LENGTH_CONTINUES &&
          !citationSealedHop &&
          !abortController.signal.aborted
        ) {
          lengthContinues += 1;
          continuingAnswer = true;
          workingMessages = workingMessages.concat([
            { role: 'assistant', content: iterContent, ...reasoningForNextHop },
            {
              role: 'user',
              content:
                '[System note: your previous reply was cut off at the output token limit. Continue exactly where you stopped — do not restart, repeat earlier text, or add a preamble.]',
            },
          ]);
          continue;
        }
        /* Nothing was written and nothing visible was produced, so there is
         * no answer to persist yet. Ask once more, with tools withdrawn so the
         * model has to write prose, before the turn is allowed to fail. */
        if (
          emptyAnswerRepairs < MAX_EMPTY_ANSWER_REPAIRS &&
          !abortController.signal.aborted &&
          !hasVisibleAnswer({ fullText, turnRuntime: state.turnRuntime, executedToolCalls })
        ) {
          const prompt = await getAnswerRecoveryPrompt();
          if (!prompt?.trim()) break;
          emptyAnswerRepairs += 1;
          continuingAnswer = true;
          workingMessages = workingMessages.concat({ role: 'user', content: prompt.trim() });
          continue;
        }
        break;
      }
      if (!toolsAllowed) break;

      /* ── Resolve names and repair arguments once per batch ──────────
       * Models address tools by synonyms (`search`, `functions.web_search`)
       * and mis-shape arguments in a few repeatable ways. Both are fixed
       * here, before dispatch, so scheduling hints, the tool_use frame the
       * client renders, and execution all agree on one canonical name and
       * one canonical argument object. Anything that cannot be explained
       * becomes a structured rejection carrying the tool's schema and a
       * copy-ready example. */
      const droppedCalls = Math.max(0, toolCallsThisTurn.length - boundedToolCalls.length);
      lastDroppedCalls = droppedCalls;

      const prepared = prepareToolBatch(boundedToolCalls, toolCtx, activeToolNames);

      await Promise.all(
        prepared.map((entry) =>
          !entry.rejection && entry.toolName === TOOL_NAMES.renderIntelligentUi
            ? photos.resolve(entry.args.nodes, allowPhotos)
            : undefined,
        ),
      );
      // Place every tool in the batch after the prose that preceded it.
      const textOffset = fullText.length;
      for (const entry of prepared) activity.tool(entry.call.id, entry.toolName);
      emitter.event(
        'tool_use',
        prepared.map((entry) => ({
          id: entry.call.id,
          name: entry.toolName,
          input: entry.args,
          ...(entry.summary ? { summary: entry.summary } : {}),
          textOffset,
        })),
      );

      // Echo the assistant's tool_calls back as a role:'assistant'
      // message — required by the OpenAI protocol so the next hop
      // can reference the tool_call_id. The echo uses the CANONICAL
      // tool names and REPAIRED argument JSON (the same view the
      // executors consumed), run through sanitizeToolCallForProtocol
      // so any remnant the repair pass could not fix still reaches the
      // provider as syntactically valid JSON.
      const protocolToolCalls = prepared.map((entry) => sanitizeToolCallForProtocol(entry.call));
      const assistantToolMessage: StreamMessage = {
        role: 'assistant',
        /* Empty string is valid OpenAI content and is accepted by
         * compatibility gateways that reject `content: null`. The
         * hop's streamed prose is replayed here so the model keeps its
         * own wording in context instead of an artificial blank. */
        content: citationSealedHop ? '' : iterContent || '',
        tool_calls: protocolToolCalls.map((t) => ({
          id: t.id,
          type: 'function',
          function: t.function,
        })),
        ...reasoningForNextHop,
      };
      workingMessages = workingMessages.concat([assistantToolMessage]);

      // Abort guard — if the client disconnected during this turn's
      // LLM streaming, skip tool execution and terminate the loop.
      if (abortController.signal.aborted) break;

      // Run independent tool calls concurrently to cut turn latency when a
      // model emits several in one turn (e.g. web_search + visualization).
      // The registry marks code_interpreter sessionSerial because its
      // scratch directory is mutable; dispatchToolCalls queues those calls
      // while retaining the original result order for the provider hop.
      // SSE frames from independent tools may interleave, but the client
      // correlates every frame by tool_call id.
      const toolMessages = await withSpan(
        'tools.batch',
        {
          'socrates.tool_iteration': iter,
          'socrates.tool_count': prepared.length,
        },
        () =>
          dispatchToolCalls(
            prepared,
            /* Scheduling hints follow the resolved name so an alias cannot
               bypass a serial lane. */
            (entry) => entry.toolName,
            toolRegistry,
            (entry) => runToolCall(entry, activeToolNames),
            /* Every declared tool_call must get exactly one tool message.
               If formatting or a callback throws outside the executor's own
               error boundary, substitute a failure here instead of rejecting
               the batch — a missing tool message turns the next provider hop
               into a protocol error. */
            (entry, error) => {
              const detail = String(
                (error as Error | undefined)?.message || error || 'unknown',
              ).slice(0, 200);
              console.error(
                '[chat/stream] tool dispatch failed',
                JSON.stringify({ id: entry.call.id, name: entry.toolName, detail }),
              );
              toolPolicy.recordResult(entry.toolName, false, 'tool_dispatch_failed');
              executionResults.set(entry.call.id, {
                status: 'failed',
                error: 'tool_dispatch_failed',
                errorCode: 'tool_dispatch_failed',
                retryable: false,
              });
              emitter.event('tool_result', {
                id: entry.call.id,
                name: entry.toolName,
                ok: false,
                status: 'failed',
                output: '',
                stderr: '',
                artifacts: [],
                error: 'tool_dispatch_failed',
                errorCode: 'tool_dispatch_failed',
                retryable: false,
                detail,
              });
              return {
                role: 'tool',
                tool_call_id: entry.call.id,
                name: entry.toolName,
                content: wrapUntrustedToolResult(
                  entry.toolName,
                  '[tool_failed] The tool could not produce a result. Continue without it or change the call.',
                ),
              } satisfies StreamMessage;
            },
          ),
      );
      workingMessages = workingMessages.concat(toolMessages);
      activity.synthesizing();
      for (let i = 0; i < prepared.length; i++) {
        const prepCall = prepared[i];
        const toolMsg = toolMessages.find(
          (message) => 'tool_call_id' in message && message.tool_call_id === prepCall.call.id,
        );
        const execution = executionResults.get(prepCall.call.id);
        const sourcePages =
          (prepCall.toolName === TOOL_NAMES.webSearch ||
            prepCall.toolName === TOOL_NAMES.webFetch ||
            prepCall.toolName === CONNECTOR_TOOL_NAMES.ARXIV) &&
          Array.isArray(execution?.results)
            ? execution.results.slice(0, 80).flatMap((item) => {
                const source = normalizeTurnSource({
                  id: 'page',
                  url: item?.url,
                  title: item?.title,
                });
                return source && source.kind !== 'pdf-page'
                  ? [{ url: source.url, title: source.title }]
                  : [];
              })
            : [];
        const imageResults =
          prepCall.toolName === TOOL_NAMES.imageSearch
            ? imageSearchResultsForRecord(execution?.results)
            : [];
        const persistedResults = sourcePages.length ? sourcePages : imageResults;
        const artifacts =
          prepCall.toolName === TOOL_NAMES.codeInterpreter || prepCall.toolName === TOOL_NAMES.imageGeneration
            ? executionArtifactsForRecord(execution?.artifactFileIds)
            : [];
        executedToolCalls.push({
          id: prepCall.call.id,
          name: prepCall.toolName,
          input: prepCall.args,
          ...(prepCall.summary ? { summary: prepCall.summary } : {}),
          textOffset,
          /* The caption usually resolves while the next hop streams — a
             resolved one is stamped here, a still-flying one stamps the
             entry by reference when it lands. */
          ...(toolSummaries.has(prepCall.call.id)
            ? { summary: toolSummaries.get(prepCall.call.id) }
            : {}),
          ...(persistedResults.length ? { results: persistedResults } : {}),
          ...(artifacts.length ? { artifacts } : {}),
          // Keep the executor JSON used by the site card and verified action receipts.
          // The model-facing tool message keeps its untrusted-data envelope.
          output:
            (prepCall.toolName === TOOL_NAMES.createSite ||
              prepCall.toolName === TOOL_NAMES.scheduleTask ||
              prepCall.toolName === TOOL_NAMES.startDeepResearch) && execution?.status === 'completed'
              ? execution.output ?? null
              : displayOutputs.get(prepCall.call.id) ?? (toolMsg?.content || null),
          status: execution?.status,
          errorCode: execution?.errorCode,
          isError: execution
            ? execution.status !== 'completed'
            : !prepCall.registryEntry || prepCall.rejection != null,
        });
      }

      // A successful citation-only batch may close a visible answer. A
      // rejected attempt or a batch doing other work must not hide synthesis.
      const citationOnly =
        prepared.length > 0 && prepared.every((entry) => entry.toolName === TOOL_NAMES.citeSources);
      const citationsCommitted =
        citationOnly &&
        prepared.every((entry) => executionResults.get(entry.call.id)?.status === 'completed');
      citationSealed =
        citationsCommitted &&
        hasVisibleAnswer({ fullText, turnRuntime: state.turnRuntime, executedToolCalls });
      if (citationOnly && !citationsCommitted) {
        const answer = iterContent || previousCitationText;
        if (answer.length <= 4096) citationRetryText = answer;
      }

      displayOutputs.clear();
      executionResults.clear();

      // A hop whose calls all fail can still write the answer on the next
      // hop, so no terminal error is emitted here.
    }
    // Bounded model recovery can still end silently after an action was saved.
    // A verified saved action deserves a receipt, but a single tool call is
    // not proof that the user's whole request was action-only. Keep the
    // incomplete synthesis state separate from the successful action.
    if (!abortController.signal.aborted &&
        !hasVisibleAnswer({ fullText, turnRuntime: state.turnRuntime, executedToolCalls })) {
      const locale = /[\u3400-\u9fff]/.test(userPrompt ?? '') ? 'zh' : resolveErrorLocale(req.headers);
      const receipt = backgroundActionReceipt(executedToolCalls, locale);
      if (receipt) {
        state.receiptOnly = true;
        const chunk = (fullText.trim() ? '\n\n' : '') + receipt;
        fullText += chunk;
        state.fullText = fullText;
        turnEvents.generation();
        emitter.content(chunk);
        reportTtfb('content');
      }
    }
  } finally {
    /* End of the answer stream: an unclosed inline fence auto-closes so its
       partial program still commits; an interrupted turn keeps partial work. */
    try {
      inlineScanner?.flush();
    } catch {
      /* empty-catch: intentional — a malformed trailing program must not break turn finalization */
    }
    Object.assign(state, {
      fullText,
      fullReasoning,
      completionTokens,
      usagePromptTotal,
      usageCompletionTotal,
      sawProviderUsage,
      executedToolCalls,
    });
  }

  /* Captions still in flight when the turn ends land as `tool_summary`
     frames after the final event — pointless on this connection but still
     stamped for the reload. A short drain catches the common fast-finish
     without holding the stream open for a slow provider. */
  if (pendingToolSummaries.size || pendingInlineCommits.size) {
    const drain = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2500);
      timer.unref?.();
    });
    await Promise.race([
      Promise.allSettled([...pendingToolSummaries, ...pendingInlineCommits]),
      drain,
    ]);
  }
}
