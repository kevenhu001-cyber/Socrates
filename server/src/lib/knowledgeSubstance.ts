/** Shared predicate for every server-side knowledge-network path. A node
 *  is worth keeping only when it carries something the learner or the
 *  tutor's own context can act on — a definition, evidence, a link, a note,
 *  a score or an assessed status — rather than just a placeholder name.
 *  Bare-name nodes (a client-generated topic skeleton, or a tool call that
 *  named a concept without saying anything about it) are placeholders, not
 *  knowledge: readers filter them out and update_knowledge_map prunes them
 *  from storage on the next write. */

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function positiveCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function hasKnowledgeSubstance(node: unknown): boolean {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const record = node as Record<string, unknown>;
  if (nonEmptyString(record.status) && record.status !== 'blank') return true;
  return Boolean(
    nonEmptyString(record.definition) ||
    nonEmptyString(record.lastEvidence) ||
    nonEmptyString(record.last_evidence) ||
    nonEmptyString(record.system_note) ||
    nonEmptyString(record.systemNote) ||
    nonEmptyString(record.user_note) ||
    nonEmptyString(record.userNote) ||
    nonEmptyString(record.lastAssessedAt) ||
    (Array.isArray(record.links) && record.links.length > 0) ||
    (Array.isArray(record.history) && record.history.length > 0) ||
    positiveCount(record.confidence_score) ||
    positiveCount(record.confidenceScore) ||
    positiveCount(record.questions) ||
    positiveCount(record.verifiedCount),
  );
}
