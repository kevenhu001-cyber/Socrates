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

// Skip transient stage markers, but never cross a public summary or prose.
function adjacentToolCall(content: Content, index: number, dir: -1 | 1) {
  for (let i = index + dir; i >= 0 && i < content.length; i += dir) {
    const part = content[i]!;
    if (part.type === 'tool-call') return i;
    if (!isTurnActivityPart(part)) return -1;
  }
  return -1;
}

// Only adjacent web operations of the same kind share a disclosure.
export function activityRunAt(content: Content, index: number) {
  const part = content[index];
  if (!part || part.type !== 'tool-call') return null;
  const kind = webActivityKind(part.toolName);
  if (!kind) return { start: index, parts: [part] };
  const sameKind = (i: number) => {
    const next = content[i];
    return next?.type === 'tool-call' && webActivityKind(next.toolName) === kind;
  };
  let start = index;
  for (
    let p = adjacentToolCall(content, start, -1);
    p !== -1 && sameKind(p);
    p = adjacentToolCall(content, p, -1)
  )
    start = p;
  const parts: ToolCallPart[] = [];
  for (let i = start; i !== -1 && sameKind(i); i = adjacentToolCall(content, i, 1)) {
    const member = content[i]!;
    if (member.type === 'tool-call') parts.push(member);
  }
  return { start, parts };
}

export function runForToolCall(content: Content, toolCallId: string) {
  const index = content.findIndex(
    (part) => part.type === 'tool-call' && part.toolCallId === toolCallId,
  );
  return index < 0 ? null : activityRunAt(content, index);
}

/* A search folded into the Sources row must also leave any work segment —
   replacing it with a text-shaped part breaks adjacency exactly like prose
   would, so both the dispatch and the candidates see the same boundaries. */
export function traceContent(content: Content, foldedCallId: string | undefined): Content {
  if (!foldedCallId) return content;
  return content.map((part) =>
    part.type === 'tool-call' && part.toolCallId === foldedCallId
      ? { type: 'text' as const, text: '' }
      : part,
  ) as Content;
}

/* The same-kind chain a web row leads: empty for a non-leader (the row is
   absorbed), otherwise the calls of the uniform segment. */
export function webRun(content: Content, toolCallId: string, kind: 'search' | 'read') {
  const run = runForToolCall(content, toolCallId);
  const leader = run?.parts[0];
  return run && leader?.toolCallId === toolCallId && webActivityKind(leader.toolName) === kind
    ? run.parts
    : [];
}
