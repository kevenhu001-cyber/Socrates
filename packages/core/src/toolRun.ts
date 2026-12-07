/** Shared tool-run lifecycle for the Web and Android renderer.
 * The persisted tool calls and SSE wire format are unchanged. */
import type { ToolRun } from '@socrates/contracts';
export type { ToolRun } from '@socrates/contracts';

export interface ToolRunSummary {
  total: number;
  active: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  timed_out: number;
}

export const TOOL_RUN_PHASES: Record<string, string> = Object.freeze({
  queued: 'queued',
  preparing: 'preparing',
  running: 'running',
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'cancelled',
  timed_out: 'timed_out',
});

const TERMINAL = new Set([
  TOOL_RUN_PHASES.succeeded,
  TOOL_RUN_PHASES.failed,
  TOOL_RUN_PHASES.cancelled,
  TOOL_RUN_PHASES.timed_out,
]);

export function isTerminalToolPhase(phase: string): boolean {
  return TERMINAL.has(phase);
}

export function phaseFromProgress(progress: { phase?: string } | null): string {
  const phase = String((progress && progress.phase) || '').toLowerCase();
  if (phase === 'queued') return TOOL_RUN_PHASES.queued;
  if (phase === 'ready' || phase === 'preparing' || phase === 'booting')
    return TOOL_RUN_PHASES.preparing;
  if (phase === 'completed' || phase === 'complete') return TOOL_RUN_PHASES.succeeded;
  if (phase === 'cancelled' || phase === 'skipped') return TOOL_RUN_PHASES.cancelled;
  if (phase === 'timeout') return TOOL_RUN_PHASES.timed_out;
  // A warning is not terminal: the worker may still produce a valid result.
  if (phase === 'timeout_warning') return TOOL_RUN_PHASES.running;
  if (phase === 'failed' || phase === 'error') return TOOL_RUN_PHASES.failed;
  return TOOL_RUN_PHASES.running;
}

/** The first terminal event wins: delayed SSE frames cannot rewrite a settled result. */
export function transitionToolRun(
  run: ToolRun | null,
  nextPhase: string,
  patch?: Partial<ToolRun>,
): ToolRun {
  const current = run || { id: '', tool: '', phase: TOOL_RUN_PHASES.preparing, startedAt: 0 };
  if (isTerminalToolPhase(current.phase)) return current;
  const phase = nextPhase || current.phase;
  return { ...current, ...(patch || {}), phase };
}

export function summarizeToolRuns(runs: (ToolRun | null)[]): ToolRunSummary {
  const list = Array.isArray(runs) ? runs : [];
  const counts: ToolRunSummary = {
    total: list.length,
    active: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    timed_out: 0,
  };
  for (const run of list) {
    if (!run || !run.phase) continue;
    if (run.phase === TOOL_RUN_PHASES.succeeded) counts.succeeded++;
    else if (run.phase === TOOL_RUN_PHASES.failed) counts.failed++;
    else if (run.phase === TOOL_RUN_PHASES.cancelled) counts.cancelled++;
    else if (run.phase === TOOL_RUN_PHASES.timed_out) counts.timed_out++;
    else counts.active++;
  }
  return counts;
}
