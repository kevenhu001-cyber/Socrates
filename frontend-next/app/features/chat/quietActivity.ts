import type { ThreadMessage } from '@assistant-ui/react';
import { webActivityKind, webRun, type activityRuns } from './activityRuns';

type Content = ThreadMessage['content'];
type ContentPart = Content[number];
type DataPart = Extract<ContentPart, { type: 'data' }>;
type ToolCallPart = Extract<ContentPart, { type: 'tool-call' }>;

export type QuietActivityKind = 'thought' | 'search' | 'read';
export type QuietActivityItem = {
  key: string;
  kind: QuietActivityKind;
  part: DataPart | ToolCallPart;
};
export type QuietActivityCluster = {
  firstKey: string;
  keys: ReadonlySet<string>;
  items: QuietActivityItem[];
};
export type QuietActivityIndex = {
  clusters: QuietActivityCluster[];
  byKey: Map<string, QuietActivityCluster>;
};

export const quietThoughtKey = (id: string) => `thought:${id}`;
export const quietToolKey = (toolCallId: string) => `tool:${toolCallId}`;

function isThoughtPart(part: ContentPart): part is DataPart {
  return part.type === 'data' && 'name' in part && part.name === 'turn-activity';
}

function visibleWebLeader(
  runs: ReturnType<typeof activityRuns>,
  part: ToolCallPart,
): QuietActivityKind | undefined {
  const kind = webActivityKind(part.toolName);
  if (!kind) return undefined;
  return webRun(runs, part.toolCallId, kind).length ? kind : undefined;
}


/** Reasoning beats with no inspectable summary are already accounted for in
 * the cluster's elapsed time. Detailed inspection should emphasize the actions
 * and the thoughts that carry evidence, while never opening an empty audit. */
export function quietActivityDetailItems(items: readonly QuietActivityItem[]) {
  const meaningful = items.filter((item) => {
    if (item.kind !== 'thought' || item.part.type !== 'data') return true;
    const summary = (item.part.data as { summary?: unknown }).summary;
    return typeof summary === 'string' && summary.trim().length > 0;
  });
  return meaningful.length ? meaningful : [...items];
}

/** Adjacent lookup and thought rows are one unit of work for the reader.
 * Prose, files and artifact-producing tools still break the unit, preserving
 * the original message boundary. Absorbed members of a web run neither render
 * nor split it: their leader already speaks for the whole burst. */
export function quietActivityClusters(
  content: Content,
  runs: ReturnType<typeof activityRuns>,
): QuietActivityIndex {
  const clusters: QuietActivityCluster[] = [];
  let segment: QuietActivityItem[] = [];

  const flush = () => {
    if (segment.length >= 2) {
      const cluster: QuietActivityCluster = {
        firstKey: segment[0]!.key,
        keys: new Set(segment.map((item) => item.key)),
        items: segment,
      };
      clusters.push(cluster);
    }
    segment = [];
  };

  for (const part of content) {
    if (isThoughtPart(part) && typeof part.id === 'string' && part.id) {
      segment.push({ key: quietThoughtKey(part.id), kind: 'thought', part });
      continue;
    }
    if (part.type === 'tool-call') {
      const kind = visibleWebLeader(runs, part);
      if (kind) {
        segment.push({ key: quietToolKey(part.toolCallId), kind, part });
        continue;
      }
      // A non-leader member of the same web run is already represented by its
      // leader. It is quiet, but it is not another visible step.
      if (webActivityKind(part.toolName) && runs.has(part.toolCallId)) continue;
    }
    flush();
  }
  flush();

  const byKey = new Map<string, QuietActivityCluster>();
  for (const cluster of clusters) {
    for (const key of cluster.keys) byKey.set(key, cluster);
  }
  return { clusters, byKey };
}
