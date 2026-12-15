import { describe, expect, it } from 'vitest';
import { activityRunAt, runForToolCall, traceContent, webRun } from './activityRuns';

const tool = (toolCallId: string, toolName: string) => ({
  type: 'tool-call' as const,
  toolCallId,
  toolName,
  args: {},
});
const text = (value: string) => ({ type: 'text' as const, text: value });
const thinking = (id: string) => ({
  type: 'data' as const,
  name: 'turn-activity',
  id,
  data: { phase: 'thinking' },
});
const content = (parts: unknown[]) => parts as Parameters<typeof runForToolCall>[0];
const ids = (parts: { toolCallId: string }[]) => parts.map((part) => part.toolCallId);

describe('runForToolCall', () => {
  it('keeps unrelated tools and their individual results in place', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('c1', 'code_interpreter'),
      tool('s2', 'web_search'),
    ]);
    expect(ids(runForToolCall(parts, 'c1')!.parts)).toEqual(['c1']);
    expect(runForToolCall(parts, 'c1')!.start).toBe(1);
  });

  it('does not replace an attachment row with a code group', () => {
    const parts = content([tool('a', 'read_attachment'), tool('b', 'code_interpreter')]);
    expect(runForToolCall(parts, 'a')!.parts[0]!.toolCallId).toBe('a');
    expect(runForToolCall(parts, 'b')!.parts[0]!.toolCallId).toBe('b');
  });

  it('a thought between calls does not split the segment', () => {
    const parts = content([tool('s1', 'web_search'), thinking('t1'), tool('s2', 'web_search')]);
    expect(ids(runForToolCall(parts, 's2')!.parts)).toEqual(['s1', 's2']);
  });

  it('a visible summary separates two searches', () => {
    const summary = { ...thinking('t1'), data: { summary: 'Compared sources.' } };
    const parts = content([tool('s1', 'web_search'), summary, tool('s2', 'web_search')]);
    expect(ids(webRun(parts, 's2', 'search'))).toEqual(['s2']);
  });

  it('prose breaks the segment', () => {
    const parts = content([tool('s1', 'web_search'), text('answer'), tool('s2', 'web_search')]);
    expect(runForToolCall(parts, 's1')!.parts).toHaveLength(1);
    expect(runForToolCall(parts, 's2')!.parts).toHaveLength(1);
  });

  it('artifact-producing calls break and stay out of the segment', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('v1', 'render_visualization'),
      tool('s2', 'web_search'),
    ]);
    expect(runForToolCall(parts, 's1')!.parts).toHaveLength(1);
    expect(runForToolCall(parts, 's2')!.parts).toHaveLength(1);
    expect(ids(runForToolCall(parts, 'v1')!.parts)).toEqual(['v1']);
  });

  it('an unknown call id finds no run', () => {
    expect(runForToolCall(content([tool('s1', 'web_search')]), 'missing')).toBeNull();
  });
});

describe('traceContent', () => {
  it('a source-folded search leaves the segment', () => {
    const parts = content([tool('s1', 'web_search'), tool('c1', 'code_interpreter')]);
    const traced = traceContent(parts, 's1');
    expect(runForToolCall(traced, 'c1')!.parts).toHaveLength(1);
    expect(runForToolCall(traced, 's1')).toBeNull();
  });

  it('returns the same array when nothing is folded', () => {
    const parts = content([tool('s1', 'web_search')]);
    expect(traceContent(parts, undefined)).toBe(parts);
  });
});

describe('webRun', () => {
  it('the leader carries a uniform chain, later members are absorbed', () => {
    const parts = content([tool('s1', 'web_search'), tool('s2', 'arxiv_search')]);
    expect(ids(webRun(parts, 's1', 'search'))).toEqual(['s1', 's2']);
    expect(webRun(parts, 's2', 'search')).toEqual([]);
  });

  it('a thought between same-kind calls keeps the chain together', () => {
    const parts = content([tool('s1', 'web_search'), thinking('t1'), tool('s2', 'web_search')]);
    expect(ids(webRun(parts, 's1', 'search'))).toEqual(['s1', 's2']);
  });

  it('a different kind breaks the chain', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('f1', 'web_fetch'),
      tool('s2', 'web_search'),
    ]);
    expect(ids(webRun(parts, 's1', 'search'))).toEqual(['s1']);
    expect(ids(webRun(parts, 'f1', 'read'))).toEqual(['f1']);
    expect(ids(webRun(parts, 's2', 'search'))).toEqual(['s2']);
  });

  it('activityRunAt ignores non-tool parts at the edges', () => {
    const parts = content([thinking('t0'), tool('c1', 'code_interpreter'), text('tail')]);
    expect(activityRunAt(parts, 1)!.start).toBe(1);
    expect(ids(activityRunAt(parts, 1)!.parts)).toEqual(['c1']);
  });
});
