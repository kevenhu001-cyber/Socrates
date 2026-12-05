/**
 * chat/toolRuntime/index.ts — per-message tool-call state.
 *
 * Data-only orchestrator for the tool lifecycle:
 *   tool_call_delta -> tool_use -> tool_progress -> tool_result
 *
 * Rendering belongs to react/tool-run, which draws rows and groups from
 * `message.toolCalls[]`. This module never touches the DOM: mutations stay in
 * private drafts. High-frequency progress updates publish detached snapshots
 * at most once per frame; terminal transitions publish immediately. The chat
 * message controller supplies ownership and the textOffset callback; this
 * module never reaches into global chat state directly.
 *
 * What used to live here and where it went:
 *   inline rows / cards — react/tool-run
 *   row copy — react/tool-run/labels.ts (single source)
 *   category table — render/toolCategory.ts (single source)
 *   snapshot projection — chat/toolRuntime/projection.ts
 *   progress and tool-use event lifecycles — chat/toolRuntime/progress.ts, toolUse.ts
 *   terminal result projection and write-back — chat/toolRuntime/resultProjection.ts, resultRuntime.ts
 */
/* Type-only: the stream controller injects the runtime event publisher so
   this data orchestrator does not depend on a browser global or React tree. */
import type { ChatRuntimeEvent } from '../../react/types/domain';

import { TOOL_RUN_PHASES, isTerminalToolPhase, transitionToolRun } from '../toolRunState.ts';
import type { ToolRun } from '../toolRunState.ts';
import type { LiveOutputBufferHandle } from '../liveOutput.ts';
import { copyToolData, mergeToolCalls } from './projection.ts';
import { createToolUseRuntime } from './toolUse.ts';
import { createToolResultRuntime } from './resultRuntime.ts';
import type { ToolResultInput } from './resultProjection.ts';
import { createProgressRuntime } from './progress.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface ToolCallEntry {
  id: string;
  name: string;
  input: unknown | null;
  output: string | null;
  isError: boolean;
  artifacts: Array<{ id: string; mimeType: string | null; name: string | null }>;
  executionId?: string;
  status?: string;
  durationMs?: number;
  visualizations?: unknown[];
  results?: unknown[];
  /** Structured error layers mirrored from the tool_result payload so the
      declarative row can render userMessage / detail / stderr separately
      instead of falling back to the flattened `output` string. */
  userMessage?: string;
  error?: string | null;
  stderr?: string;
  errorCode?: string | null;
  detail?: unknown;
  retryable?: boolean;
  /** Persisted character offset for inline placement and history replay. */
  textOffset?: number;
  /** Cumulative streamed `arguments` JSON while the call is in flight.
      The declarative row shows this as a live code/command preview. */
  argumentsText?: string;
  /** Client-only runtime metadata — not persisted. */
  _run?: ToolRun;
  _pendingDeltas?: ToolCallDelta[];
  _toolResultApplied?: boolean;
  _progressPhase?: string;
  /** Bounded live-output buffer for the running stream (client-only). */
  _liveBuffer?: LiveOutputBufferHandle;
  /**
   * Flattened stdout/stderr tail while the call runs, so a declarative row can
   * show output as it arrives instead of waiting for the result. Derived from
   * `_liveBuffer` — same string, on the data instead of in a DOM node.
   */
  _liveOutput?: string;
}

interface ToolMessage {
  toolCalls?: ToolCallEntry[];
  /** Identity the React message list keys this entry by. */
  clientId?: string;
  id?: string | number;
  /** Bumped on every tool-lifecycle mutation (see notifyToolRun). */
  _toolRunRev?: number;
  _orphanDeltas?: Record<string, ToolCallDelta[]>;
  _orphanProgress?: Record<string, ToolProgress[]>;
}

interface ToolProgress {
  id: string;
  phase: string;
  elapsedMs?: number;
  chunk?: string;
}

interface ToolCallDelta {
  id: string;
  index: number;
  arguments?: string;
  final?: boolean;
  name?: string;
}

interface ExecutionEvent {
  id: string;
  executionId: string;
}

type ToolResult = ToolResultInput;

interface ToolRuntimeOptions {
  stillOwnsSlot?: () => boolean;
  getMessage?: () => ToolMessage | null;
  /** Commit detached tool data through the owning session action. */
  updateMessage: (patch: Pick<ToolMessage, 'toolCalls' | '_toolRunRev'>) => void;
  /** Notify the chat snapshot owner after the message data is committed. */
  publishRuntimeEvent?: (event: ChatRuntimeEvent) => void;
  onToolActivity?: (toolName?: string) => void;
  requestAnimationFrame?: (callback: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  /** Character offset in the raw answer when the tool is first observed. */
  getTextOffset?: () => number;
}

export interface ToolRuntime {
  hasActiveTools: () => boolean;
  recordToolUse: (call: {
    id?: string;
    name?: string;
    input?: unknown;
    executionId?: string;
  }) => void;
  recordToolProgress: (progress: ToolProgress) => void;
  recordToolCallDelta: (delta: ToolCallDelta) => void;
  recordExecutionStart: (event: ExecutionEvent) => void;
  recordToolResult: (result: ToolResult) => void;
  cancel: () => void;
  dispose: () => void;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function findEntry(message: ToolMessage | null, id: string): ToolCallEntry | null {
  if (!message || !Array.isArray(message.toolCalls)) return null;
  for (let i = 0; i < message.toolCalls.length; i++) {
    if (message.toolCalls[i].id === id) return message.toolCalls[i];
  }
  return null;
}

function getRun(entry: ToolCallEntry | null): ToolRun | null {
  return entry && entry._run ? entry._run : null;
}

function setRun(
  entry: ToolCallEntry | null,
  phase: string,
  patch?: Partial<ToolRun>,
): ToolRun | null {
  if (!entry) return null;
  const next = transitionToolRun(
    getRun(entry) || {
      id: entry.id,
      tool: entry.name,
      phase: TOOL_RUN_PHASES.preparing,
      startedAt: Date.now(),
    },
    phase,
    patch,
  );
  // Runtime metadata must not leak into the persisted `toolCalls` schema.
  if (!Object.prototype.hasOwnProperty.call(entry, '_run')) {
    Object.defineProperty(entry, '_run', {
      value: next,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } else {
    entry._run = next;
  }
  return next;
}

interface ToolRuntimeLifecycle {
  disposed: boolean;
}

interface ToolRuntimeMessageReader {
  readMessage: () => ToolMessage | null;
  getMessage: () => ToolMessage | null;
}

function createToolRuntimeMessageReader(options: ToolRuntimeOptions): ToolRuntimeMessageReader {
  const readMessage = options.getMessage || ((): ToolMessage | null => null);
  let draft: ToolMessage | null = null;
  function getMessage(): ToolMessage | null {
    const current = readMessage();
    if (!current) return null;
    if (!draft) {
      draft = {
        clientId: current.clientId,
        id: current.id,
        _toolRunRev: current._toolRunRev,
        toolCalls: (current.toolCalls || []).map((entry) => {
          const copy = copyToolData(entry);
          if (entry._run) setRun(copy, entry._run.phase, copyToolData(entry._run));
          return copy;
        }),
      };
    }
    if (String(current.clientId || current.id || '') !== String(draft.clientId || draft.id || ''))
      return null;
    return draft;
  }
  return { readMessage, getMessage };
}

interface ToolRuntimePublisher extends ToolRuntimeMessageReader {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  activeMessage: () => ToolMessage | null;
  commitToolRunSnapshot: (message: ToolMessage | null) => void;
  flushPendingToolPublish: () => void;
  notifyToolRun: (message: ToolMessage | null, defer?: boolean) => void;
}

function createToolRuntimePublisher(
  options: ToolRuntimeOptions,
  stillOwnsSlot: () => boolean,
  lifecycle: ToolRuntimeLifecycle,
): ToolRuntimePublisher {
  const { readMessage, getMessage } = createToolRuntimeMessageReader(options);
  const requestFrame =
    options.requestAnimationFrame || ((callback: () => void) => requestAnimationFrame(callback));
  const cancelFrame = options.cancelAnimationFrame || ((id: number) => cancelAnimationFrame(id));
  let toolPublishFrame: number | null = null;
  let pendingToolPublish: ToolMessage | null = null;

  function activeMessage(): ToolMessage | null {
    if (lifecycle.disposed) return null;
    if (!stillOwnsSlot()) return null;
    return getMessage() || null;
  }

  function commitToolRunSnapshot(message: ToolMessage | null): void {
    if (!message || !stillOwnsSlot()) return;
    const current = readMessage();
    if (!current || getMessage() !== message) return;
    message._toolRunRev = (current._toolRunRev || 0) + 1;
    options.updateMessage({
      toolCalls: mergeToolCalls(current.toolCalls, message.toolCalls || []),
      _toolRunRev: message._toolRunRev,
    });
    const messageId = String(message.clientId || message.id || '');
    if (!messageId) return;
    const event: ChatRuntimeEvent = { type: 'tool-run-updated', messageId };
    try {
      options.publishRuntimeEvent?.(event);
    } catch (error) {
      reportEmptyCatch(error, 'chat/toolRuntime.publishRuntimeEvent');
      /* A notification error must not break the stream. */
    }
  }

  function flushPendingToolPublish(): void {
    const pending = pendingToolPublish;
    if (toolPublishFrame !== null) cancelFrame(toolPublishFrame);
    toolPublishFrame = null;
    pendingToolPublish = null;
    if (pending) commitToolRunSnapshot(pending);
  }

  function notifyToolRun(message: ToolMessage | null, defer = false): void {
    if (!message) return;
    const canSchedule =
      typeof options.requestAnimationFrame === 'function' ||
      typeof requestAnimationFrame === 'function';
    if (!defer || !canSchedule) {
      if (toolPublishFrame !== null) cancelFrame(toolPublishFrame);
      toolPublishFrame = null;
      pendingToolPublish = null;
      commitToolRunSnapshot(message);
      return;
    }
    pendingToolPublish = message;
    if (toolPublishFrame !== null) return;
    let firedSynchronously = false;
    try {
      const handle = requestFrame(() => {
        firedSynchronously = true;
        toolPublishFrame = null;
        const pending = pendingToolPublish;
        pendingToolPublish = null;
        commitToolRunSnapshot(pending);
      });
      if (!firedSynchronously) toolPublishFrame = handle;
    } catch (_) {
      pendingToolPublish = null;
      commitToolRunSnapshot(message);
    }
  }

  return {
    readMessage,
    getMessage,
    requestFrame,
    cancelFrame,
    activeMessage,
    commitToolRunSnapshot,
    flushPendingToolPublish,
    notifyToolRun,
  };
}

const ORPHAN_KEY_CAP = 50;
const ORPHAN_LIST_CAP = 50;
const PENDING_LIST_CAP = 200;

function pushPendingDelta(entry: ToolCallEntry, delta: ToolCallDelta): void {
  const list = entry._pendingDeltas || (entry._pendingDeltas = []);
  list.push(delta);
  if (list.length > PENDING_LIST_CAP) list.splice(0, list.length - PENDING_LIST_CAP);
}

function pushOrphan(
  message: ToolMessage,
  bucket: '_orphanProgress' | '_orphanDeltas',
  id: string,
  value: never,
): void {
  const store = message as unknown as Record<string, Record<string, never[]>>;
  if (!store[bucket] || typeof store[bucket] !== 'object' || Array.isArray(store[bucket]))
    store[bucket] = {};
  const map = store[bucket];
  if (!Array.isArray(map[id])) {
    if (Object.keys(map).length >= ORPHAN_KEY_CAP) {
      const oldest = Object.keys(map)[0];
      if (oldest) delete map[oldest];
    }
    map[id] = [];
  }
  const list = map[id];
  list.push(value);
  if (list.length > ORPHAN_LIST_CAP) list.splice(0, list.length - ORPHAN_LIST_CAP);
}

interface ToolDeltaFlushContext {
  activeMessage: () => ToolMessage | null;
  pendingDeltas: ToolCallDelta[];
  clearFrame: () => void;
  notifyToolRun: (message: ToolMessage | null) => void;
}

function flushToolCallDeltas(context: ToolDeltaFlushContext): void {
  context.clearFrame();
  const message = context.activeMessage();
  if (!message || !context.pendingDeltas.length) return;
  const latest = new Map<string, ToolCallDelta>();
  for (let i = 0; i < context.pendingDeltas.length; i++) {
    const delta = context.pendingDeltas[i];
    if (!delta) continue;
    latest.set((delta.id || '?') + ':' + (delta.index || 0), delta);
  }
  context.pendingDeltas.length = 0;

  let argumentsChanged = false;
  latest.forEach((delta) => {
    if (!delta || !delta.id || typeof delta.arguments !== 'string') return;
    const entry = findEntry(message, delta.id);
    if (!entry || entry._toolResultApplied || entry.argumentsText === delta.arguments) return;
    entry.argumentsText = delta.arguments;
    argumentsChanged = true;
  });
  if (argumentsChanged) context.notifyToolRun(message);

  latest.forEach((delta) => {
    if (!delta || !delta.id) return;
    const entry = findEntry(message, delta.id);
    if (entry) return;
    pushOrphan(message, '_orphanDeltas', delta.id, delta as never);
  });
}

interface ToolRuntimeHandlers {
  renderProgress: ReturnType<typeof createProgressRuntime>['renderProgress'];
  resultRuntime: ReturnType<typeof createToolResultRuntime>;
  toolUseRuntime: ReturnType<typeof createToolUseRuntime>;
}

function createToolRuntimeHandlers(context: {
  options: ToolRuntimeOptions;
  activeMessage: () => ToolMessage | null;
  pendingDeltas: ToolCallDelta[];
  recordRowOffset: (entry: ToolCallEntry) => number | null;
  notifyToolRun: (message: ToolMessage | null, defer?: boolean) => void;
}): ToolRuntimeHandlers {
  const onToolActivity =
    context.options.onToolActivity ||
    (() => {
      /* no-op */
    });
  const progressRuntime = createProgressRuntime({
    activeMessage: context.activeMessage,
    findEntry,
    pushOrphan: (message, id, progress) =>
      pushOrphan(message, '_orphanProgress', id, progress as never),
    setRun: (entry, phase, patch) => setRun(entry, phase, patch),
    notifyToolRun: context.notifyToolRun,
  });
  const renderProgress = progressRuntime.renderProgress;
  const resultRuntime = createToolResultRuntime({
    activeMessage: context.activeMessage,
    findEntry,
    setPreparing: (entry) => {
      setRun(entry, TOOL_RUN_PHASES.preparing);
    },
    recordRowOffset: context.recordRowOffset,
    getRun,
    isTerminalToolPhase,
    renderProgress,
    setRun: (entry, phase, patch) => setRun(entry, phase, patch),
    notifyToolRun: context.notifyToolRun,
  });
  const toolUseRuntime = createToolUseRuntime({
    activeMessage: context.activeMessage,
    findEntry,
    onToolActivity,
    copyToolData,
    setPreparing: (entry) => {
      setRun(entry, TOOL_RUN_PHASES.preparing);
    },
    pendingDeltas: context.pendingDeltas,
    pushPending: pushPendingDelta,
    recordRowOffset: context.recordRowOffset,
    renderProgress,
    notifyToolRun: context.notifyToolRun,
  });
  return {
    renderProgress,
    resultRuntime,
    toolUseRuntime,
  };
}

function createExecutionStartHandler(
  activeMessage: () => ToolMessage | null,
  notifyToolRun: (message: ToolMessage | null) => void,
): (event: ExecutionEvent) => void {
  return function recordExecutionStart(event: ExecutionEvent): void {
    const message = activeMessage();
    if (!message || !event || !event.executionId || !event.id) return;
    const entry = findEntry(message, event.id);
    if (entry) {
      if (getRun(entry) && isTerminalToolPhase(getRun(entry)!.phase)) return;
      entry.executionId = event.executionId;
      setRun(entry, TOOL_RUN_PHASES.running);
      notifyToolRun(message);
    }
  };
}

interface ToolDisposerDeps {
  lifecycle: ToolRuntimeLifecycle;
  flushPendingToolPublish: () => void;
  getMessage: () => ToolMessage | null;
  pendingDeltas: ToolCallDelta[];
  getDeltaFrame: () => number | null;
  setDeltaFrame: (frame: number | null) => void;
  cancelFrame: (frame: number) => void;
  stillOwnsSlot: () => boolean;
  notifyToolRun: (message: ToolMessage | null) => void;
}

function createToolRuntimeDisposer(deps: ToolDisposerDeps) {
  function dispose(): void {
    if (deps.lifecycle.disposed) return;
    /* A turn can finish before the scheduled progress paint. Commit the
       latest draft before finishRender reads the session snapshot. */
    deps.flushPendingToolPublish();
    deps.lifecycle.disposed = true;
    deps.pendingDeltas.length = 0;
    const deltaFrame = deps.getDeltaFrame();
    if (deltaFrame != null) {
      deps.cancelFrame(deltaFrame);
      deps.setDeltaFrame(null);
    }
  }

  function cancel(): void {
    const message = deps.stillOwnsSlot() ? deps.getMessage() : null;
    if (message && Array.isArray(message.toolCalls)) {
      for (let i = 0; i < message.toolCalls.length; i++) {
        const entry = message.toolCalls[i];
        if (!entry || (getRun(entry) && isTerminalToolPhase(getRun(entry)!.phase))) continue;
        setRun(entry, TOOL_RUN_PHASES.cancelled, { endedAt: Date.now() });
      }
      /* Runs settle as stopped, not spinning: the declarative renderer reads
         run.phase off the entry, so the cancel has to publish. */
      deps.notifyToolRun(message);
    }
    dispose();
  }

  return { dispose, cancel };
}

/* ------------------------------------------------------------------ */
/*  createToolRuntime                                                  */
/* ------------------------------------------------------------------ */

export function createToolRuntime(options: ToolRuntimeOptions): ToolRuntime {
  const stillOwnsSlot = options.stillOwnsSlot || (() => true);
  const lifecycle: ToolRuntimeLifecycle = { disposed: false };
  const publisher = createToolRuntimePublisher(options, stillOwnsSlot, lifecycle);
  const {
    getMessage,
    requestFrame,
    cancelFrame,
    activeMessage,
    flushPendingToolPublish,
    notifyToolRun,
  } = publisher;
  const pendingDeltas: ToolCallDelta[] = [];
  let deltaFrame: number | null = null;

  // Stamp the offset once, before the entry is published. The renderer derives
  // groups from adjacent offsets; finish and recovery need no second ledger.
  function recordRowOffset(entry: ToolCallEntry): number | null {
    if (typeof entry.textOffset === 'number') return entry.textOffset;
    try {
      const offset = options.getTextOffset?.();
      if (typeof offset === 'number' && Number.isFinite(offset)) {
        entry.textOffset = offset;
        return offset;
      }
    } catch (error) {
      reportEmptyCatch(error, 'chat/toolRuntime.getTextOffset');
    }
    return null;
  }

  function hasActiveTools(): boolean {
    const message = activeMessage();
    const calls = message && Array.isArray(message.toolCalls) ? message.toolCalls : [];
    return calls.some(function (entry: ToolCallEntry) {
      const run = getRun(entry);
      if (run) return !isTerminalToolPhase(run.phase);
      return !entry._toolResultApplied && entry.output == null && !entry.isError;
    });
  }
  const handlers = createToolRuntimeHandlers({
    options,
    activeMessage,
    pendingDeltas,
    recordRowOffset,
    notifyToolRun,
  });
  const { renderProgress, resultRuntime, toolUseRuntime } = handlers;

  function flushDeltas(): void {
    flushToolCallDeltas({
      activeMessage,
      pendingDeltas,
      clearFrame: () => {
        deltaFrame = null;
      },
      notifyToolRun,
    });
  }

  function recordToolProgress(progress: ToolProgress): void {
    if (!activeMessage()) return;
    renderProgress(progress);
  }

  function recordToolCallDelta(delta: ToolCallDelta): void {
    if (!activeMessage() || !delta) return;
    pendingDeltas.push(delta);
    if (deltaFrame == null) {
      let fired = false;
      const frame = requestFrame(() => {
        fired = true;
        flushDeltas();
      });
      if (!fired) deltaFrame = frame;
    }
  }

  const recordExecutionStart = createExecutionStartHandler(activeMessage, notifyToolRun);

  const { dispose, cancel } = createToolRuntimeDisposer({
    lifecycle,
    flushPendingToolPublish,
    getMessage,
    pendingDeltas,
    getDeltaFrame: () => deltaFrame,
    setDeltaFrame: (frame) => {
      deltaFrame = frame;
    },
    cancelFrame,
    stillOwnsSlot,
    notifyToolRun,
  });

  return {
    hasActiveTools,
    recordToolUse: toolUseRuntime.recordToolUse,
    recordToolProgress,
    recordToolCallDelta,
    recordExecutionStart,
    recordToolResult: resultRuntime.recordToolResult,
    cancel,
    dispose,
  };
}
