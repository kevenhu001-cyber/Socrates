/**
 * Structure templates (`flowchart`, `concept_map`, `mindmap`, `tree`,
 * `network`, `sequence`, `state`) are drawn by mermaid from the same
 * nodes/edges payload the legacy client uses. Keeping the converter here
 * means both clients produce identical diagrams from one spec.
 */
import { truncateLabel } from './labels';
import type { VizSpec } from './spec';

function compactMermaidLabel(value: unknown, max = 48) {
  return truncateLabel(
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
    max,
  );
}

function mindmapLabel(value: unknown) {
  return compactMermaidLabel(value, 40)
    .replace(/[\r\n()[\]{}]/g, ' ')
    .replace(/::+/g, ': ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildMindmapText(
  nodes: ReadonlyArray<{ id?: string; label?: string }>,
  edges: ReadonlyArray<{ from: string; to: string }>,
): string | null {
  if (!nodes.length) return null;
  const byId = new Map<string, { id?: string; label?: string }>();
  for (const node of nodes) {
    if (!node.id) return null;
    byId.set(node.id, node);
  }
  const children = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of byId.keys()) {
    children.set(id, []);
    inDegree.set(id, 0);
  }
  for (const edge of edges) {
    const from = edge.from;
    const to = edge.to;
    if (!byId.has(from) || !byId.has(to) || from === to) return null;
    children.get(from)!.push(to);
    inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
  }
  const roots = [...inDegree.entries()].filter(([, degree]) => degree === 0).map(([id]) => id);
  if (roots.length !== 1) return null;
  const visited = new Set<string>();
  const lines = ['mindmap'];
  const visit = (id: string, depth: number): boolean => {
    if (visited.has(id) || depth > 8) return false;
    visited.add(id);
    const node = byId.get(id)!;
    const label = mindmapLabel(node.label) || id;
    const indent = '  '.repeat(depth);
    lines.push(depth === 1 ? `${indent}root((${label}))` : `${indent}${label}`);
    for (const child of children.get(id) ?? []) {
      if (!visit(child, depth + 1)) return false;
    }
    return true;
  };
  if (!visit(roots[0]!, 1) || visited.size !== nodes.length) return null;
  return lines.join('\n');
}

export function mermaidText(spec: VizSpec) {
  const payload = spec.payload || {};
  const nodes = payload.nodes || [];
  const edges = payload.edges || [];
  const safeId = (value: unknown) => `n_${String(value).replace(/[^a-zA-Z0-9_]/g, '_')}`;
  const safeLabel = (value: unknown) =>
    compactMermaidLabel(value)
      .replace(/[\r\n]/g, ' ')
      .replace(/[&<>;#"|]/g, (char) => `#${char.charCodeAt(0)};`);
  if (spec.template === 'sequence') {
    const participants = nodes.map(
      (node) => `participant ${safeId(node.id)} as ${safeLabel(node.label)}`,
    );
    const messages = edges.map(
      (edge) => `${safeId(edge.from)}->>${safeId(edge.to)}: ${safeLabel(edge.label || '')}`,
    );
    return ['sequenceDiagram', ...participants, ...messages].join('\n');
  }
  if (spec.template === 'state') {
    return [
      'stateDiagram-v2',
      ...nodes.map((node) => `state "${safeLabel(node.label)}" as ${safeId(node.id)}`),
      ...edges.map(
        (edge) =>
          `${safeId(edge.from)} --> ${safeId(edge.to)}${edge.label ? ` : ${safeLabel(edge.label)}` : ''}`,
      ),
    ].join('\n');
  }
  if (spec.template === 'mindmap') {
    const native = buildMindmapText(nodes, edges);
    if (native) return native;
  }
  const direction =
    (payload as VizSpec['payload'] & { direction?: string }).direction === 'horizontal'
      ? 'LR'
      : 'TB';
  /* Anchor the visual entry point: nodes with no incoming edge receive a
     subtle focal class so trees, concept maps and flows read top-down at a
     glance instead of as a flat grid of identical grey boxes. */
  const targets = new Set(edges.map((edge) => String(edge.to)));
  const entryIds =
    nodes.length > 2 && edges.length > 0
      ? nodes.filter((node) => !targets.has(String(node.id))).map((node) => safeId(node.id))
      : [];
  const accentEntries = entryIds.length > 0 && entryIds.length <= 2;
  return [
    `flowchart ${direction}`,
    ...nodes.map((node) => `${safeId(node.id)}["${safeLabel(node.label)}"]`),
    ...edges.map(
      (edge) =>
        `${safeId(edge.from)} -->${edge.label ? `|"${safeLabel(edge.label)}"|` : ''} ${safeId(edge.to)}`,
    ),
    ...(accentEntries ? [`class ${entryIds.join(',')} scRoot`] : []),
  ].join('\n');
}
