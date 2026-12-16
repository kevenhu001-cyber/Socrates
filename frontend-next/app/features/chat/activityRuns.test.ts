import { describe, expect, it } from 'vitest';
import { activityRuns, webRun } from './activityRuns';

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
const content = (parts: unknown[]) => parts as Parameters<typeof activityRuns>[0];
const ids = (parts: { toolCallId: string }[]) => parts.map((part) => part.toolCallId);

describe('activityRuns', () => {
  it('keeps unrelated tools and their individual results in place', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('c1', 'code_interpreter'),
      tool('s2', 'web_search'),
    ]);
    expect(ids(activityRuns(parts).get('c1')!.parts)).toEqual(['c1']);
    expect([...activityRuns(parts).keys()]).toEqual(['s1', 'c1', 's2']);
  });

  it('does not replace an attachment row with a code group', () => {
    const parts = content([tool('a', 'read_attachment'), tool('b', 'code_interpreter')]);
    expect(activityRuns(parts).get('a')!.parts[0]!.toolCallId).toBe('a');
    expect(activityRuns(parts).get('b')!.parts[0]!.toolCallId).toBe('b');
  });

  it('a thought between calls does not split the segment', () => {
    const parts = content([tool('s1', 'web_search'), thinking('t1'), tool('s2', 'web_search')]);
    expect(ids(activityRuns(parts).get('s2')!.parts)).toEqual(['s1', 's2']);
  });

  it('a visible summary separates two searches', () => {
    const summary = { ...thinking('t1'), data: { summary: 'Compared sources.' } };
    const parts = content([tool('s1', 'web_search'), summary, tool('s2', 'web_search')]);
    expect(ids(webRun(activityRuns(parts), 's2', 'search'))).toEqual(['s2']);
  });

  it('prose breaks the segment', () => {
    const parts = content([tool('s1', 'web_search'), text('answer'), tool('s2', 'web_search')]);
    expect(activityRuns(parts).get('s1')!.parts).toHaveLength(1);
    expect(activityRuns(parts).get('s2')!.parts).toHaveLength(1);
  });

  it('artifact-producing calls break and stay out of the segment', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('v1', 'render_visualization'),
      tool('s2', 'web_search'),
    ]);
    expect(activityRuns(parts).get('s1')!.parts).toHaveLength(1);
    expect(activityRuns(parts).get('s2')!.parts).toHaveLength(1);
    expect(ids(activityRuns(parts).get('v1')!.parts)).toEqual(['v1']);
  });

  it('an unknown call id finds no run', () => {
    expect(activityRuns(content([tool('s1', 'web_search')])).get('missing')).toBeUndefined();
  });
});

describe('inline lookup steps', () => {
  it('keeps a single lookup even when the answer has a sources list', () => {
    const parts = content([text('Before'), tool('s1', 'web_search'), text('After')]);
    expect(ids(webRun(activityRuns(parts), 's1', 'search'))).toEqual(['s1']);
  });

  it('shares a single indexed run across a burst of 200 lookups', () => {
    const parts = content(Array.from({ length: 200 }, (_, i) => tool(String(i), 'web_search')));
    const runs = activityRuns(parts);
    expect(runs.get('0')).toBe(runs.get('199'));
    expect(runs.get('0')!.parts).toHaveLength(200);
  });
});

describe('webRun', () => {
  it('the leader carries a uniform chain, later members are absorbed', () => {
    const parts = content([tool('s1', 'web_search'), tool('s2', 'arxiv_search')]);
    expect(ids(webRun(activityRuns(parts), 's1', 'search'))).toEqual(['s1', 's2']);
    expect(webRun(activityRuns(parts), 's2', 'search')).toEqual([]);
  });

  it('a thought between same-kind calls keeps the chain together', () => {
    const parts = content([tool('s1', 'web_search'), thinking('t1'), tool('s2', 'web_search')]);
    expect(ids(webRun(activityRuns(parts), 's1', 'search'))).toEqual(['s1', 's2']);
  });

  it('a different kind breaks the chain', () => {
    const parts = content([
      tool('s1', 'web_search'),
      tool('f1', 'web_fetch'),
      tool('s2', 'web_search'),
    ]);
    expect(ids(webRun(activityRuns(parts), 's1', 'search'))).toEqual(['s1']);
    expect(ids(webRun(activityRuns(parts), 'f1', 'read'))).toEqual(['f1']);
    expect(ids(webRun(activityRuns(parts), 's2', 'search'))).toEqual(['s2']);
  });

  it('activityRuns ignores non-tool parts at the edges', () => {
    const parts = content([thinking('t0'), tool('c1', 'code_interpreter'), text('tail')]);
    expect([...activityRuns(parts).keys()]).toEqual(['c1']);
    expect(ids(activityRuns(parts).get('c1')!.parts)).toEqual(['c1']);
  });
});
