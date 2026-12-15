import type { ThreadMessage } from '@assistant-ui/react';
import { isSearchTool } from './messages';

type Content = ThreadMessage['content'];
type ToolCallPart = Extract<Content[number], { type: 'tool-call' }>;

export function webActivityKind(name: string) {
  return isSearchTool(name) ? 'search' : name === 'web_fetch' ? 'read' : undefined;
}

/* Artifact-bearing calls are answer content, not trace noise — an inline
   figure or image grid must stay where the model put it. They break a run
   instead of folding into it. */
const RUN_BREAKING_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
  'image_search',
]);

function isTurnActivityPart(part: unknown) {
  return Boolean(
    part && typeof part === 'object'
      && (part as { type?: string }).type === 'data'
      && (part as { name?: string }).name === 'turn-activity',
  );
}

/* Index of the next tool-call part in a direction. turn-activity rows
   (Thinking/synthesis) do not break a work segment — a thought between two
   searches is still one segment — so they are skipped over; text and other
   parts do break it. */
function adjacentToolCall(content: Content, index: number, dir: -1 | 1) {
  for (let i = index + dir; i >= 0 && i < content.length; i += dir) {
    const part = content[i]!;
    if (part.type === 'tool-call') return i;
    if (!isTurnActivityPart(part)) return -1;
  }
  return -1;
}

/* A run is the contiguous span of trace tool calls around index. The same
   adjacency rule drives both the merge candidates and the dispatch. */
export function activityRunAt(content: Content, index: number) {
  const part = content[index];
  if (!part || part.type !== 'tool-call' || RUN_BREAKING_TOOLS.has(part.toolName)) return null;
  const nameAt = (i: number) => (content[i] as { toolName: string }).toolName;
  let start = index;
  for (let p = adjacentToolCall(content, start, -1);
    p !== -1 && !RUN_BREAKING_TOOLS.has(nameAt(p));
    p = adjacentToolCall(content, p, -1)) start = p;
  const parts: ToolCallPart[] = [];
  for (let i = start;
    i !== -1 && !RUN_BREAKING_TOOLS.has(nameAt(i));
    i = adjacentToolCall(content, i, 1)) {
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
      ? { type: 'text' as const, text: '' } : part) as Content;
}

/* The same-kind chain a web row leads: empty for a non-leader (the row is
   absorbed), otherwise the calls of the uniform segment. */
export function webRun(content: Content, toolCallId: string, kind: 'search' | 'read') {
  const index = content.findIndex(
    (part) => part.type === 'tool-call' && part.toolCallId === toolCallId,
  );
  if (index < 0) return [];
  const previous = adjacentToolCall(content, index, -1);
  if (previous !== -1 && webActivityKind((content[previous] as { toolName: string }).toolName) === kind) return [];
  const calls: ToolCallPart[] = [];
  for (let i = index; i !== -1; i = adjacentToolCall(content, i, 1)) {
    const part = content[i]!;
    if (part.type !== 'tool-call' || webActivityKind(part.toolName) !== kind) break;
    calls.push(part);
  }
  return calls;
}
