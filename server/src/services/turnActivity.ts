import type { PublicTurnActivity } from '@socrates/contracts';

/** Emits observations at provider/tool boundaries, never private reasoning. */
export function createTurnActivityController(emit: (activity: PublicTurnActivity) => void) {
  let previous: PublicTurnActivity | null = null;
  const publish = (activity: PublicTurnActivity) => {
    if (previous?.type === 'done') return;
    if (JSON.stringify(previous) === JSON.stringify(activity)) return;
    previous = activity;
    emit(activity);
  };
  return {
    thinking: () => publish({ type: 'thinking' }),
    publicSummary: (text: string, summarySource?: 'answer' | 'activity') =>
      publish({ type: 'public_reasoning_summary', text, ...(summarySource && { summarySource }) }),
    synthesizing: () => publish({ type: 'synthesizing' }),
    tool: (toolCallId: string, toolName: string) => publish({ type: 'tool', toolCallId, toolName }),
    done: (durationMs: number) => publish({ type: 'done', durationMs }),
  };
}
