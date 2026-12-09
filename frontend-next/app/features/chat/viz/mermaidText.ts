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
  const direction =
    (payload as VizSpec['payload'] & { direction?: string }).direction === 'horizontal'
      ? 'LR'
      : 'TB';
  return [
    `flowchart ${direction}`,
    ...nodes.map((node) => `${safeId(node.id)}["${safeLabel(node.label)}"]`),
    ...edges.map(
      (edge) =>
        `${safeId(edge.from)} -->${edge.label ? `|"${safeLabel(edge.label)}"|` : ''} ${safeId(edge.to)}`,
    ),
  ].join('\n');
}
