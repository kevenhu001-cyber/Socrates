import { phaseFromProgress } from '../toolRunState.ts';
import type { ToolRun } from '../toolRunState.ts';
import { createLiveOutputBuffer, renderLivePreview } from '../liveOutput.ts';
import type { LiveOutputBufferHandle } from '../liveOutput.ts';

interface ToolProgress {
  id: string;
  phase: string;
  elapsedMs?: number;
  chunk?: string;
}

interface ProgressEntry {
  id: string;
  _run?: ToolRun;
  _progressPhase?: string;
  _liveBuffer?: LiveOutputBufferHandle;
  _liveOutput?: string;
  _toolResultApplied?: boolean;
}

interface ProgressMessage<TEntry extends ProgressEntry> {
  toolCalls?: TEntry[];
}

interface ProgressRuntimeOptions<
  TEntry extends ProgressEntry,
  TMessage extends ProgressMessage<TEntry>,
> {
  activeMessage: () => TMessage | null;
  findEntry: (message: TMessage | null, id: string) => TEntry | null;
  pushOrphan: (message: TMessage, id: string, progress: ToolProgress) => void;
  setRun: (entry: TEntry, phase: string, patch?: Partial<ToolRun>) => ToolRun | null;
  notifyToolRun: (message: TMessage | null, defer?: boolean) => void;
}

function appendLiveOutput(entry: ProgressEntry, progress: ToolProgress): void {
  if (!progress.chunk || !['stdout', 'stderr', 'timeout_warning'].includes(progress.phase)) return;
  const buffer = entry._liveBuffer || (entry._liveBuffer = createLiveOutputBuffer());
  buffer.push(
    progress.phase === 'timeout_warning' ? '\n[' + progress.chunk + ']\n' : progress.chunk,
  );
  entry._liveOutput = renderLivePreview(buffer.preview());
}

/** Replay early progress once, whether tool_use or a result creates the call. */
export function replayOrphanProgress(
  message: { _orphanProgress?: Record<string, ToolProgress[]> },
  id: string,
  renderProgress: (progress: ToolProgress) => void,
): void {
  const queued = message._orphanProgress?.[id];
  if (!queued) return;
  delete message._orphanProgress![id];
  for (const progress of queued) renderProgress(progress);
}

/** Keep per-tool progress, bounded output and pre-tool buffering in sync. */
export function createProgressRuntime<
  TEntry extends ProgressEntry,
  TMessage extends ProgressMessage<TEntry>,
>(options: ProgressRuntimeOptions<TEntry, TMessage>) {
  function renderProgress(progress: ToolProgress): void {
    const message = options.activeMessage();
    if (!message || !progress || !progress.id) return;
    const entry = options.findEntry(message, progress.id);
    if (!entry) {
      options.pushOrphan(message, progress.id, progress);
      return;
    }
    // A committed result owns the final snapshot; delayed progress is inert.
    if (entry._toolResultApplied) return;
    entry._progressPhase = progress.phase;
    options.setRun(entry, phaseFromProgress(progress), { elapsedMs: progress.elapsedMs || 0 });
    appendLiveOutput(entry, progress);
    options.notifyToolRun(message, true);
  }

  return { renderProgress };
}
