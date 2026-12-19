type Concept = { sessionId: string; nodeName: string | null; confidenceScore: number };
type Exercise = { sessionId: string | null; nodeName: string | null; isResolved: boolean };

// A quiz title is not a concept id. Require the same session and an unambiguous
// label. Keep case and mathematical notation intact (e.g. p and P).
function key(item: Concept | Exercise) {
  const name = item.nodeName?.normalize().trim().replace(/\s+/g, ' ');
  return item.sessionId && name ? JSON.stringify([item.sessionId, name]) : null;
}

export function findBlindSpots<N extends Concept, M extends Exercise>(nodes: N[], exercises: M[]) {
  const groups = new Map<string, M[]>();
  for (const exercise of exercises) {
    const id = key(exercise);
    if (!id || exercise.isResolved) continue;
    const group = groups.get(id) ?? [];
    group.push(exercise);
    groups.set(id, group);
  }
  const unique = new Map<string, N | null>();
  for (const node of nodes) {
    const id = key(node);
    if (id) unique.set(id, unique.has(id) ? null : node);
  }
  return Array.from(groups)
    .flatMap(([id, questions]) => {
      const node = unique.get(id);
      return node && node.confidenceScore >= 4 ? [{ node, questions }] : [];
    })
    .sort(
      (a, b) =>
        b.questions.length - a.questions.length || b.node.confidenceScore - a.node.confidenceScore,
    );
}
