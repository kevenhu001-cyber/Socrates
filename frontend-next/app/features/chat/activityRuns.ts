import type { ThreadMessage } from '@assistant-ui/react';
import { isSearchTool } from './messages';

type Content = ThreadMessage['content'];
type ToolCallPart = Extract<Content[number], { type: 'tool-call' }>;

export function webActivityKind(name: string) {
  return isSearchTool(name) ? 'search' : name === 'web_fetch' ? 'read' : undefined;
}

function isTurnActivityPart(part: unknown) {
  return Boolean(
    part &&
    typeof part === 'object' &&
    (part as { type?: string }).type === 'data' &&
    (part as { name?: string }).name === 'turn-activity' &&
    !(part as { data?: { summary?: string } }).data?.summary?.trim(),
  );
}

type ActivityRun = { parts: ToolCallPart[] };

// Build once per turn. A streamed run keeps its first call as the stable trigger.
export function activityRuns(content: Content) {
  const runs = new Map<string, ActivityRun>();
  let previous: ActivityRun | undefined;
  for (const part of content) {
    if (isTurnActivityPart(part)) continue;
    // Public summaries and prose break adjacency.
    if (part.type !== 'tool-call') {
      previous = undefined;
      continue;
    }
    const kind = webActivityKind(part.toolName);
    if (!previous || !kind || webActivityKind(previous.parts[0]!.toolName) !== kind) {
      previous = { parts: [] };
    }
    previous.parts.push(part);
    runs.set(part.toolCallId, previous);
  }
  return runs;
}

export function webRun(
  runs: ReturnType<typeof activityRuns>,
  toolCallId: string,
  kind: 'search' | 'read',
) {
  const run = runs.get(toolCallId);
  const leader = run?.parts[0];
  return run && leader?.toolCallId === toolCallId && webActivityKind(leader.toolName) === kind
    ? run.parts
    : [];
}
