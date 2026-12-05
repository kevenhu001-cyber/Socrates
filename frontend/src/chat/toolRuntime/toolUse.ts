import { replayOrphanProgress } from './progress.ts';
import type { ToolRun } from '../toolRunState.ts';

interface ToolUseInput {
  id?: string;
  name?: string;
  input?: unknown;
  executionId?: string;
}

interface ToolCallDelta {
  id: string;
  index: number;
  arguments?: string;
  final?: boolean;
  name?: string;
}

interface ToolProgress {
  id: string;
  phase: string;
  elapsedMs?: number;
  chunk?: string;
}

interface ToolUseEntry {
  id: string;
  name: string;
  input: unknown | null;
  output: string | null;
  isError: boolean;
  artifacts: Array<{ id: string; mimeType: string | null; name: string | null }>;
  executionId?: string;
  textOffset?: number;
  argumentsText?: string;
  _run?: ToolRun;
  _pendingDeltas?: ToolCallDelta[];
  _toolResultApplied?: boolean;
}

interface ToolUseMessage<TEntry extends ToolUseEntry> {
  toolCalls?: TEntry[];
  _orphanDeltas?: Record<string, ToolCallDelta[]>;
  _orphanProgress?: Record<string, ToolProgress[]>;
}

interface ToolUseRuntimeOptions<
  TEntry extends ToolUseEntry,
  TMessage extends ToolUseMessage<TEntry>,
> {
  activeMessage: () => TMessage | null;
  findEntry: (message: TMessage | null, id: string) => TEntry | null;
  onToolActivity: (toolName?: string) => void;
  copyToolData: <T>(value: T) => T;
  setPreparing: (entry: TEntry) => void;
  pendingDeltas: ToolCallDelta[];
  pushPending: (entry: TEntry, value: ToolCallDelta) => void;
  recordRowOffset: (entry: TEntry) => number | null;
  renderProgress: (progress: ToolProgress) => void;

  notifyToolRun: (message: TMessage | null) => void;
}

function updateExistingEntry<TEntry extends ToolUseEntry, TMessage extends ToolUseMessage<TEntry>>(
  options: ToolUseRuntimeOptions<TEntry, TMessage>,
  message: TMessage,
  entry: TEntry,
  call: ToolUseInput,
): void {
  entry.name = String(call.name || entry.name);
  if (call.input != null) entry.input = options.copyToolData(call.input);
  if (call.executionId && !entry.executionId) entry.executionId = call.executionId;

  options.notifyToolRun(message);
}

function createEntry<TEntry extends ToolUseEntry>(call: ToolUseInput, id: string): TEntry {
  return {
    id,
    name: String(call.name),
    input: call.input == null ? null : call.input,
    output: null,
    isError: false,
    artifacts: [],
  } as unknown as TEntry;
}

function drainPreUseDeltas<TEntry extends ToolUseEntry>(
  pendingDeltas: ToolCallDelta[],
  entry: TEntry,
  pushPending: ToolUseRuntimeOptions<TEntry, ToolUseMessage<TEntry>>['pushPending'],
): void {
  if (!pendingDeltas.length) return;
  const kept: ToolCallDelta[] = [];
  for (const delta of pendingDeltas) {
    if (delta && delta.id === entry.id) pushPending(entry, delta);
    else kept.push(delta);
  }
  pendingDeltas.length = 0;
  pendingDeltas.push(...kept);
}

function replayPendingDeltas<TEntry extends ToolUseEntry, TMessage extends ToolUseMessage<TEntry>>(
  options: ToolUseRuntimeOptions<TEntry, TMessage>,
  message: TMessage,
  entry: TEntry,
): void {
  const orphaned = message._orphanDeltas?.[entry.id];
  if (orphaned) delete message._orphanDeltas![entry.id];
  if (Array.isArray(orphaned)) {
    for (const delta of orphaned) options.pushPending(entry, delta);
  }
  drainPreUseDeltas(options.pendingDeltas, entry, options.pushPending);
  const queued = entry._pendingDeltas;
  if (!queued || !queued.length) return;
  for (const delta of queued.splice(0)) {
    if (delta.arguments) entry.argumentsText = delta.arguments;
  }
}

/** Record a tool_use once and replay any data frames that arrived before it. */
export function createToolUseRuntime<
  TEntry extends ToolUseEntry,
  TMessage extends ToolUseMessage<TEntry>,
>(options: ToolUseRuntimeOptions<TEntry, TMessage>) {
  function recordToolUse(call: ToolUseInput): void {
    let message = options.activeMessage();
    if (!call || !call.name || !message) return;
    const id = String(call.id || 'tc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
    if (!options.findEntry(message, id)?._toolResultApplied) {
      options.onToolActivity(call.name);
      message = options.activeMessage();
      if (!message) return;
    }
    const existing = options.findEntry(message, id);
    if (existing) {
      updateExistingEntry(options, message, existing, call);
      return;
    }

    const entry = createEntry<TEntry>(call, id);
    if (call.input != null) entry.input = options.copyToolData(call.input);
    options.setPreparing(entry);
    if (!Array.isArray(message.toolCalls)) message.toolCalls = [];
    message.toolCalls.push(entry);
    options.recordRowOffset(entry);
    replayPendingDeltas(options, message, entry);
    replayOrphanProgress(message, entry.id, options.renderProgress);
    if (call.executionId) entry.executionId = call.executionId;

    options.notifyToolRun(message);
    return;
  }

  return { recordToolUse };
}
