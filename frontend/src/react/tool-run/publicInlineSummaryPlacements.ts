import type { TurnActivityEntry } from '@socrates/contracts';
import {
  activityTimeline,
  publicSummariesOf,
  stepsWithFallback,
  type ThinkingStep,
} from '@socrates/ui/turn';
import { groupOutputCalls, runStartedAt, type TurnSegment } from './toolRunModel';

/**
 * Public summaries have a timestamp but no prose offset. Anchor each to the
 * next chronological tool that already has a paragraph-safe placement.
 * Unanchored summaries remain at the tail rather than splitting prose or
 * guessing offsets. Private reasoning can never enter this projection.
 */
export function publicInlineSummaryPlacements(
  activities: ReadonlyArray<TurnActivityEntry> | undefined,
  publicSummary: string | undefined,
  segments: ReadonlyArray<TurnSegment>,
) {
  const steps = stepsWithFallback(publicSummariesOf(activities), publicSummary);
  const starts = new Map(
    (activities || [])
      .filter(
        (entry) => entry.kind === 'tool' && entry.toolCallId && Number.isFinite(entry.startedAt),
      )
      .map((entry) => [entry.toolCallId, entry.startedAt]),
  );
  const calls = segments.flatMap((segment) =>
    segment.kind === 'group'
      ? groupOutputCalls(segment)
      : segment.kind === 'tool'
        ? [segment.call]
        : [],
  );
  const beforeTool = new Map<string, ThinkingStep[]>();
  let pending: ThinkingStep[] = [];
  for (const entry of activityTimeline(
    steps,
    calls.map((call) => ({
      id: call.id,
      startedAt: starts.get(call.id) ?? (runStartedAt(call) || undefined),
      item: call,
    })),
  )) {
    if (entry.kind === 'step') {
      pending.push(entry.step);
    } else if (pending.length) {
      const next = entry.tools[0];
      // A missing timestamp cannot establish that a summary preceded a tool.
      if (starts.has(next.id) || runStartedAt(next)) {
        beforeTool.set(next.id, pending);
        pending = [];
      }
    }
  }
  return { beforeTool, tail: pending };
}
