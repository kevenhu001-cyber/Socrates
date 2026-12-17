import { describe, expect, it } from 'vitest';
import { activityRuns } from './activityRuns';
import {
  quietActivityClusters,
  quietActivityDetailItems,
  quietThoughtKey,
  quietToolKey,
} from './quietActivity';

const tool = (toolCallId: string, toolName: string) => ({
  type: 'tool-call' as const,
  toolCallId,
  toolName,
  args: {},
});
const text = (value: string) => ({ type: 'text' as const, text: value });
const thought = (id: string) => ({
  type: 'data' as const,
  name: 'turn-activity',
  id,
  data: { phase: 'done', durationMs: 1200 },
});
const content = (parts: unknown[]) => parts as Parameters<typeof activityRuns>[0];
const keys = (index: ReturnType<typeof quietActivityClusters>) =>
  index.clusters.map((cluster) => cluster.items.map((item) => item.key));

describe('quietActivityClusters', () => {
  it('folds adjacent thought, search and read steps into one ordered unit', () => {
    const parts = content([
      thought('t1'),
      tool('s1', 'web_search'),
      thought('t2'),
      tool('f1', 'web_fetch'),
      text('answer'),
    ]);
    const index = quietActivityClusters(parts, activityRuns(parts));
    expect(keys(index)).toEqual([
      [quietThoughtKey('t1'), quietToolKey('s1'), quietThoughtKey('t2'), quietToolKey('f1')],
    ]);
    expect(index.byKey.get(quietToolKey('f1'))?.firstKey).toBe(quietThoughtKey('t1'));
  });

  it('keeps absorbed members of a web run inside their leader without rendering twice', () => {
    const parts = content([
      thought('t1'),
      tool('s1', 'web_search'),
      tool('s2', 'arxiv_search'),
      text('answer'),
    ]);
    const index = quietActivityClusters(parts, activityRuns(parts));
    expect(keys(index)).toEqual([[quietThoughtKey('t1'), quietToolKey('s1')]]);
    expect(index.byKey.has(quietToolKey('s2'))).toBe(false);
  });

  it('does not replace one visible step with a redundant group', () => {
    const parts = content([thought('t1'), text('answer')]);
    expect(quietActivityClusters(parts, activityRuns(parts)).clusters).toHaveLength(0);
  });

  it('prose and artifact tools preserve separate work units', () => {
    const parts = content([
      thought('t1'),
      tool('s1', 'web_search'),
      text('half answer'),
      thought('t2'),
      tool('v1', 'render_visualization'),
      thought('t3'),
      tool('f1', 'web_fetch'),
    ]);
    const index = quietActivityClusters(parts, activityRuns(parts));
    expect(keys(index)).toEqual([
      [quietThoughtKey('t1'), quietToolKey('s1')],
      [quietThoughtKey('t3'), quietToolKey('f1')],
    ]);
  });
});

describe('quietActivityDetailItems', () => {
  it('omits contentless thought beats when actions carry the audit', () => {
    const parts = content([
      thought('t1'),
      tool('s1', 'web_search'),
      thought('t2'),
      tool('f1', 'web_fetch'),
    ]);
    const [cluster] = quietActivityClusters(parts, activityRuns(parts)).clusters;
    expect(quietActivityDetailItems(cluster!.items).map((item) => item.key)).toEqual([
      quietToolKey('s1'),
      quietToolKey('f1'),
    ]);
  });

  it('keeps summarized thinking and falls back when thoughts are the only work', () => {
    const summarized = {
      ...thought('summary'),
      data: { phase: 'done', durationMs: 1200, summary: 'Compared the release notes.' },
    };
    const parts = content([summarized, tool('s1', 'web_search')]);
    const [cluster] = quietActivityClusters(parts, activityRuns(parts)).clusters;
    expect(quietActivityDetailItems(cluster!.items).map((item) => item.key)).toEqual([
      quietThoughtKey('summary'),
      quietToolKey('s1'),
    ]);

    const thoughts = content([thought('t1'), thought('t2')]);
    const [thoughtCluster] = quietActivityClusters(thoughts, activityRuns(thoughts)).clusters;
    expect(quietActivityDetailItems(thoughtCluster!.items)).toHaveLength(2);
  });
});
