/**
 * toolRunner — the pipeline dispatcher (LobeHub-alignment: self-
 * registering tools).
 *
 * This module no longer branches on tool names. It owns only the parts
 * every tool shares:
 *   1. the pre-execution rejection path (unknown / withdrawn / invalid /
 *      duplicate calls) with the structured correction package,
 *   2. executor lookup against `executors/executorLookup.ts`,
 *   3. the execution try/catch that must never crash the SSE stream,
 *   4. generic per-tool outcome accounting on the turn policy,
 *   5. the model-facing role:'tool' feedback (`toolResultMessage.ts`).
 *
 * Adding a tool means adding one executor module + one registry entry;
 * the dispatcher stays untouched.
 */

import { buildToolErrorFeedback } from '../../../services/tools/toolCorrectionMessage.js';
import {
  TOOL_ARGUMENT_ERRORS,
  wrapUntrustedToolResult,
} from '../../../services/tools/toolCallSafety.js';
import { recordToolOutcome } from '../../../lib/telemetry.js';
import { inferIntelligentUiExample } from '../../../services/intelligentUiExamples.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';

/** Every code that means "the arguments were wrong", for logging. */
const ARGUMENT_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  ...Object.values(TOOL_ARGUMENT_ERRORS),
  'invalid_tool_arguments',
]);

import type { ToolTurnPolicy } from '../../../services/tools/toolTurnPolicy.js';
import { SseEmitter } from './sseEmitter.js';
import { createToolResultArchive } from '../../../services/tools/toolResultBudget.js';
import { estimateContextTokens } from '../../../services/core/usageTracker.js';
import { formatToolResultContent } from './toolResultMessage.js';
import { canRetryIdenticalToolCall, normalizeToolResultRetryability } from './toolResultPolicy.js';
import { createToolExecutorRegistry } from './executors/executorLookup.js';
import type { ToolExecutorContext } from './executors/types.js';
import type { PreparedCall, StreamMessage, ToolResult } from './types.js';

export interface ToolRunnerDeps {
  publicRuntime?: ToolExecutorContext['publicRuntime'];
  turnId?: string | null;
  req: import('express').Request & { userId?: string; user?: { tier?: string } | null };
  sessionIdFromQuery: string | null;
  projectIdFromBody: string | null;
  mode: string;
  emitter: SseEmitter;
  abortSignal: AbortSignal;
  toolPolicy: ToolTurnPolicy;
  onResult?: (toolCallId: string, result: import('./types.js').ToolResult) => void;
  /** Preserve the existing durable display output separately from the model preview. */
  onDisplayOutput?: (toolCallId: string, content: string) => void;
  /* Called once per executed (non-rejected) call with its final result, so
     the loop can schedule the generated row caption off the critical path. */
  onExecutedCall?: (call: {
    id: string;
    name: string;
    args: unknown;
    result: import('./types.js').ToolResult;
  }) => void;
  schemaForTool: (
    name: string,
  ) => import('../../../services/tools/toolCallSafety.js').JsonSchemaNode | null;
  connectorConnectionsByProvider: ToolExecutorContext['connectorConnectionsByProvider'];
  projectConnectorConnectionsByProvider: ToolExecutorContext['projectConnectorConnectionsByProvider'];
  connectorCatalog: ToolExecutorContext['connectorCatalog'];
  connectorActivation: ToolExecutorContext['connectorActivation'];
}

export type ToolRunner = (entry: PreparedCall, activeToolNames: string[]) => Promise<StreamMessage>;

export function createToolRunner(deps: ToolRunnerDeps): ToolRunner {
  const registry = createToolExecutorRegistry();
  const toolResultArchive = createToolResultArchive();
  const executorContext: ToolExecutorContext = {
    publicRuntime: deps.publicRuntime,
    toolResultArchive,
    req: deps.req,
    turnId: deps.turnId,
    sessionIdFromQuery: deps.sessionIdFromQuery,
    projectIdFromBody: deps.projectIdFromBody,
    mode: deps.mode,
    emitter: deps.emitter,
    abortSignal: deps.abortSignal,
    toolPolicy: deps.toolPolicy,
    schemaForTool: deps.schemaForTool,
    connectorConnectionsByProvider: deps.connectorConnectionsByProvider,
    projectConnectorConnectionsByProvider: deps.projectConnectorConnectionsByProvider,
    connectorCatalog: deps.connectorCatalog,
    connectorActivation: deps.connectorActivation,
  };

  const runToolCall = async (
    entry: PreparedCall,
    activeToolNames: string[],
  ): Promise<StreamMessage> => {
    const tc = entry.call;
    const toolName: string = entry.toolName;
    const releaseRegisteredCall = () => {
      if (entry.registeredArgumentsHash != null) {
        deps.toolPolicy.unmarkCall(toolName, entry.registeredArgumentsHash);
      }
    };
    const cancelled = (): StreamMessage => {
      const result = {
        status: 'cancelled',
        error: 'tool_cancelled',
        errorCode: 'tool_cancelled',
        retryable: false,
      };
      deps.emitter.event('tool_result', { id: tc.id, name: toolName, ok: false, ...result });
      deps.onResult?.(tc.id, result);
      recordToolOutcome({
        tool: toolName,
        outcome: 'cancelled',
        errorCode: 'tool_cancelled',
        retryable: false,
        stage: 'cancelled',
      });
      // Stopping is not a tool failure and must not consume its retry budget.
      releaseRegisteredCall();
      return {
        role: 'tool',
        tool_call_id: tc.id,
        name: toolName,
        content: wrapUntrustedToolResult(toolName, '[cancelled] Tool execution was stopped.'),
      };
    };
    // This runner may only be reached after waiting for a concurrency/serial
    // slot. The pipeline's pre-batch check cannot protect that queue window.
    if (deps.abortSignal.aborted) return cancelled();

    /* One rejection path for every pre-execution failure. The model
     * gets the field errors, the tool's schema, and a copy-ready
     * example call; the card gets the same detail so a user can see
     * exactly what was wrong. */
    if (entry.rejection) {
      const { code, retryable, hint, fieldErrors, userMessage } = entry.rejection;
      const exampleOverride =
        toolName === 'render_intelligent_ui'
          ? inferIntelligentUiExample(entry.args, tc.function?.arguments)
          : null;
      const feedback = buildToolErrorFeedback({
        toolName,
        schema: deps.schemaForTool(toolName),
        errorCode: code,
        retryable,
        hint: hint || null,
        fieldErrors: fieldErrors || null,
        availableTools: activeToolNames,
        userMessageOverride: userMessage || null,
        exampleOverride,
      });
      if (ARGUMENT_ERROR_CODES.has(code)) {
        /* The code itself now carries the stage (parse / schema / size),
           which used to be a single `invalid_tool_arguments` for all three;
           `stage` is kept in the log line for continuity with old logs. */
        console.warn(
          '[chat/stream] invalid tool arguments',
          JSON.stringify({
            id: tc.id,
            name: toolName || 'unknown_tool',
            code,
            stage:
              code === TOOL_ARGUMENT_ERRORS.schema
                ? 'schema'
                : code === TOOL_ARGUMENT_ERRORS.tooLarge
                  ? 'size'
                  : 'parse',
            fieldErrors: fieldErrors ? String(fieldErrors).slice(0, 300) : undefined,
            length: typeof tc.function?.arguments === 'string' ? tc.function.arguments.length : 0,
            remainingRetries: deps.toolPolicy.remainingRetries(toolName),
          }),
        );
      }
      /* A retryable `tool_not_available` is the discovery gate telling the
         model to read the connector spec first. That is a recoverable step,
         not a failure of the tool; counting it withdrew a healthy connector
         after three honest discovery nudges. */
      const recoverableDiscovery = code === 'tool_not_available' && retryable;
      /* A repeated identical call must count against the tool's per-turn
         budget: leaving it out let a model stuck on the same rejected call
         loop forever, since nothing else in the loop ends that pattern. */
      if (!recoverableDiscovery) {
        deps.toolPolicy.recordResult(toolName, false, code);
      }
      recordToolOutcome({
        tool: code === 'unknown_tool' ? 'unknown_tool' : toolName || 'unknown_tool',
        outcome: 'failed',
        errorCode: code,
        retryable,
        stage: 'rejected',
      });
      deps.emitter.event('tool_result', {
        id: tc.id,
        name: toolName,
        ok: false,
        status: 'failed',
        output: '',
        stderr: '',
        artifacts: [],
        error: code,
        errorCode: code,
        retryable,
        userMessage: feedback.userMessage,
        detail: feedback.detail,
      });
      deps.onResult?.(tc.id, { status: 'failed', errorCode: code, retryable });
      return {
        role: 'tool',
        tool_call_id: tc.id,
        /* `name` is part of the OpenAI tool-message contract and some
           compatible providers (MiniMax among them) validate it — a
           missing name turns the NEXT hop into a provider-side 400. */
        name: toolName,
        content: wrapUntrustedToolResult(toolName, feedback.modelMessage),
      };
    }

    const executor = registry.get(toolName);
    let outcome: Awaited<ReturnType<NonNullable<typeof executor>>>;
    if (executor) {
      /* Server-side backoff: after a failure the policy asks the next
         attempt of THIS tool to wait out an exponential delay, so a
         rate-limited or flaky upstream is not re-hit on every hop. The
         sleep is abortable and bounded (policy caps it at
         CHAT_TOOL_BACKOFF_MAX_MS). */
      const backoffMs = deps.toolPolicy.retryDelayMs(toolName);
      if (backoffMs > 0 && !deps.abortSignal.aborted) {
        await new Promise<void>((resolve) => {
          const settle = () => {
            clearTimeout(timer);
            deps.abortSignal.removeEventListener('abort', settle);
            resolve();
          };
          const timer = setTimeout(settle, backoffMs);
          if (deps.abortSignal.aborted) {
            settle();
            return;
          }
          deps.abortSignal.addEventListener('abort', settle, { once: true });
        });
      }
      if (deps.abortSignal.aborted) return cancelled();
      try {
        outcome = await executor(entry.args, tc, executorContext, { activeToolNames });
      } catch (err) {
        if (deps.abortSignal.aborted) return cancelled();
        // Tool execution itself threw — never let this bubble out
        // and crash the SSE stream. Tell the model so it can pivot.
        const msg = String((err && (err as Error).message) || err);
        const result = normalizeToolResultRetryability({
          status: 'failed',
          error: msg,
          errorCode: 'tool_execution_failed',
          retryable: false,
        });
        recordToolOutcome({
          tool: toolName,
          outcome: 'failed',
          errorCode: 'tool_execution_failed',
          retryable: false,
          stage: 'threw',
        });
        deps.emitter.event('tool_result', {
          id: tc.id,
          name: toolName,
          ok: false,
          status: result.status,
          output: '',
          stderr: '',
          artifacts: [],
          error: result.error,
          errorCode: result.errorCode,
          retryable: result.retryable,
          userMessage: '工具执行失败。',
          detail: msg,
        });
        outcome = { result };
      }
    } else {
      /* A tool that exists in the registry but has no executor here
         (a wiring gap, not a model mistake) still gets the standard
         correction package so the model can pivot. */
      const feedback = buildToolErrorFeedback({
        toolName,
        errorCode: 'unknown_tool',
        retryable: false,
        availableTools: activeToolNames,
      });
      recordToolOutcome({
        tool: toolName,
        outcome: 'failed',
        errorCode: 'unknown_tool',
        retryable: false,
        stage: 'missing_executor',
      });
      deps.emitter.event('tool_result', {
        id: tc.id,
        ok: false,
        status: 'failed',
        output: '',
        stderr: '',
        artifacts: [],
        error: 'unknown_tool',
        errorCode: 'unknown_tool',
        retryable: false,
        userMessage: feedback.userMessage,
        detail: feedback.detail,
      });
      outcome = {
        result: {
          status: 'failed',
          error: 'unknown_tool',
          errorCode: 'unknown_tool',
          correction: feedback.modelMessage,
        },
      };
    }

    const result: ToolResult = normalizeToolResultRetryability(outcome.result);
    if (deps.abortSignal.aborted && result.status === 'cancelled') return cancelled();
    deps.onResult?.(tc.id, result);
    deps.onExecutedCall?.({ id: tc.id, name: toolName, args: entry.args, result });
    recordToolOutcome({
      tool: toolName,
      outcome:
        result.status === 'completed'
          ? 'completed'
          : result.status === 'cancelled'
            ? 'cancelled'
            : 'failed',
      errorCode: result.errorCode || result.error || null,
      retryable: result.retryable,
      stage: 'executed',
    });

    /* Per-tool outcome accounting for every executor that did not need
       the post-failure count itself. A tool only loses its slot after
       its own consecutive-failure limit, and never takes the rest of
       the toolset down with it. */
    if (!outcome.outcomeRecorded && result.status !== 'cancelled') {
      deps.toolPolicy.recordResult(
        toolName,
        result.status === 'completed',
        String(result.errorCode || result.error || 'tool_failed'),
      );
    }

    // Keep deterministic rejections pinned until the model changes arguments.
    if (canRetryIdenticalToolCall(result, entry.registryEntry?.pure === true)) {
      releaseRegisteredCall();
    }

    let content: string;
    try {
      const rawContent = formatToolResultContent(toolName, result);
      const toolContent = activeToolNames.includes(TOOL_NAMES.readToolResult)
        ? toolResultArchive.preview(tc.id, toolName, rawContent, {
            correction: Boolean(result.correction),
            failed: result.status !== 'completed',
          })
        : rawContent;
      if (toolContent !== rawContent) {
        deps.onDisplayOutput?.(tc.id, wrapUntrustedToolResult(toolName, rawContent));
        if (process.env.CHAT_TOOL_RESULT_METRICS === '1') {
          console.info(
            '[tool-result-budget]',
            JSON.stringify({
              tool: toolName,
              originalTokens: estimateContextTokens(rawContent),
              previewTokens: estimateContextTokens(toolContent),
            }),
          );
        }
      }
      content = wrapUntrustedToolResult(toolName, toolContent);
    } catch (err) {
      /* The executor already produced a result, and the assistant turn has
         already declared this tool_call. A formatting fault must not drop the
         tool message: the next upstream hop would then fail on a declared
         call with no response. */
      const detail = String((err as Error | undefined)?.message || err).slice(0, 200);
      console.error(
        '[chat/stream] tool result formatting failed',
        JSON.stringify({ id: tc.id, name: toolName, detail }),
      );
      content = wrapUntrustedToolResult(
        toolName,
        `[tool_failed] The result could not be formatted (${detail}).`,
      );
    }
    return {
      role: 'tool',
      tool_call_id: tc.id,
      /* See the rejection path above: `name` is part of the OpenAI
         tool-message contract and is validated by some providers. */
      name: toolName,
      content,
    };
  };

  return runToolCall;
}
