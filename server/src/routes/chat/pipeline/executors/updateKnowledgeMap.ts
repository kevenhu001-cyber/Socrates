import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { hasKnowledgeSubstance } from '../../../../lib/knowledgeSubstance.js';
import { getDb } from '../../../../db/index.js';
import { sessions } from '../../../../db/schema/index.js';
import type { ToolExecutionResult, ToolExecutor, ToolExecutorContext } from './types.js';
import type { ToolCall, ToolResult } from '../types.js';

const MAX_NODES = 40;
const NODE_SCHEMA = z
  .object({
    name: z.string().trim().min(1).max(180),
    definition: z.string().max(2000).optional(),
    status: z.enum(['blank', 'fuzzy', 'internalized']).optional(),
    evidence: z.string().max(1000).optional(),
    links: z
      .array(
        z
          .object({
            target: z.string().trim().min(1).max(180),
            relation: z.string().trim().min(1).max(80),
            why: z.string().trim().min(1).max(500),
          })
          .strict(),
      )
      .max(24)
      .optional(),
  })
  .strict();
const UPDATE_SCHEMA = z.object({ nodes: z.array(NODE_SCHEMA).min(1).max(24) }).strict();

type MapNodeInput = z.infer<typeof NODE_SCHEMA>;
type StoredNode = Record<string, unknown> & { name: string; status: string };

function shortString(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).replace(/\u0000/g, '').trim().slice(0, limit);
  return text || undefined;
}

/* Models occasionally omit a link target or attach an note-only row to a
   valid node. Dropping the incomplete link is safer than failing the whole
   knowledge-map update and losing every valid concept in the same turn. */
export function normalizeKnowledgeMapArgs(input: unknown): { nodes: MapNodeInput[] } | null {
  if (!isRecord(input) || !Array.isArray(input.nodes)) return null;
  const nodes: MapNodeInput[] = [];
  for (const raw of input.nodes.slice(0, 24)) {
    if (!isRecord(raw)) continue;
    const name = shortString(raw.name ?? raw.label ?? raw.title ?? raw.concept, 180);
    if (!name) continue;
    const node: MapNodeInput = { name };
    const definition = shortString(raw.definition, 2000);
    if (definition) node.definition = definition;
    const evidence = shortString(raw.evidence, 1000);
    if (evidence) node.evidence = evidence;
    if (isKnowledgeStatus(raw.status)) node.status = raw.status;
    if (Array.isArray(raw.links)) {
      const links: NonNullable<MapNodeInput['links']> = [];
      for (const candidate of raw.links.slice(0, 24)) {
        if (!isRecord(candidate)) continue;
        const target = shortString(candidate.target ?? candidate.name ?? candidate.to, 180);
        const relation = shortString(candidate.relation ?? candidate.label, 80);
        const why = shortString(candidate.why ?? candidate.reason ?? candidate.explanation, 500);
        if (!target || !relation || !why) continue;
        links.push({ target, relation, why });
      }
      if (links.length) node.links = links;
    }
    nodes.push(node);
  }
  return nodes.length ? { nodes } : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function keyOf(name: string): string {
  return name.trim().toLocaleLowerCase();
}

function cleanText(value: string | undefined, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, limit);
  return text || undefined;
}

function isKnowledgeStatus(value: unknown): value is 'blank' | 'fuzzy' | 'internalized' {
  return value === 'blank' || value === 'fuzzy' || value === 'internalized';
}

function fail(
  ctx: ToolExecutorContext,
  call: ToolCall,
  errorCode: string,
  retryable: boolean,
  detail: string,
): ToolExecutionResult {
  const result: ToolResult = { status: 'failed', error: errorCode, errorCode, retryable, detail };
  ctx.emitter.event('tool_result', {
    id: call.id,
    name: 'update_knowledge_map',
    ok: false,
    status: 'failed',
    output: '',
    error: errorCode,
    errorCode,
    retryable,
    userMessage: '未能更新本次学习的知识网络。',
    detail,
  });
  return { result };
}

function mergeNode(existing: StoredNode | undefined, input: MapNodeInput, now: Date): StoredNode {
  const name = input.name
    .trim()
    .replace(/\u0000/g, '')
    .slice(0, 180);
  const previousStatus = isKnowledgeStatus(existing?.status) ? existing.status : 'blank';
  const definition = cleanText(input.definition, 2000);
  const evidence = cleanText(input.evidence, 1000);
  const changedEvidence = Boolean(evidence && evidence !== existing?.lastEvidence);
  // A status change must be tied to new conversational evidence. Repeating
  // an old snapshot must not silently promote a learner's mastery state.
  const status = changedEvidence && input.status ? input.status : previousStatus;
  const merged: StoredNode = {
    ...(existing ?? {}),
    name,
    status,
    questions: Math.max(0, Number(existing?.questions) || 0),
    verifiedCount: Math.max(0, Number(existing?.verifiedCount) || 0),
    system_note: typeof existing?.system_note === 'string' ? existing.system_note : '',
    user_note: typeof existing?.user_note === 'string' ? existing.user_note : '',
    confidence_score: Math.max(0, Math.min(5, Number(existing?.confidence_score) || 0)),
    history: Array.isArray(existing?.history) ? existing.history.slice(-30) : [],
  };
  if (definition) merged.definition = definition;
  if (evidence && changedEvidence) {
    merged.lastEvidence = evidence;
    delete merged.evidenceReference;
    merged.lastAssessedAt = now.toISOString();
    merged.questions = Math.min(100000, Number(merged.questions) + 1);
    if (input.status === 'internalized') {
      merged.verifiedCount = Math.min(100000, Number(merged.verifiedCount) + 1);
    }
  }
  if (existing && previousStatus !== status) {
    const history = Array.isArray(merged.history) ? merged.history : [];
    history.push({
      date: now.toISOString().slice(0, 10),
      from: previousStatus,
      to: status,
      reason: 'Tutor dialogue evidence',
    });
    merged.history = history.slice(-30);
  }
  return merged;
}

function mergeLinks(nodes: StoredNode[], inputs: MapNodeInput[]): void {
  const byName = new Map(nodes.map((node) => [keyOf(node.name), node]));
  for (const input of inputs) {
    if (!input.links) continue;
    const node = byName.get(keyOf(input.name));
    if (!node) continue;
    const seen = new Set<string>();
    const links = input.links.flatMap((raw) => {
      const target = raw.target
        .trim()
        .replace(/\u0000/g, '')
        .slice(0, 180);
      const targetNode = byName.get(keyOf(target));
      const relation = raw.relation
        .trim()
        .replace(/\u0000/g, '')
        .slice(0, 80);
      const why = raw.why
        .trim()
        .replace(/\u0000/g, '')
        .slice(0, 500);
      const linkKey = `${keyOf(target)}:${keyOf(relation)}`;
      if (!targetNode || targetNode === node || !relation || !why || seen.has(linkKey)) return [];
      seen.add(linkKey);
      return [{ target: targetNode.name, relation, why }];
    });
    node.links = links;
  }
}

export const executeUpdateKnowledgeMap: ToolExecutor = async (
  args,
  call,
  ctx,
): Promise<ToolExecutionResult> => {
  const userId = ctx.req.userId;
  const sessionId = ctx.sessionIdFromQuery;
  if (!userId || !sessionId) {
    return fail(
      ctx,
      call,
      'tutor_session_required',
      false,
      'This tool requires an authenticated Tutor session.',
    );
  }
  const normalized = normalizeKnowledgeMapArgs(args);
  const parsed = UPDATE_SCHEMA.safeParse(normalized ?? {});
  if (!parsed.success) {
    return fail(
      ctx,
      call,
      'invalid_knowledge_map',
      true,
      'Provide up to 24 named nodes with concise definitions and links to existing nodes.',
    );
  }
  const names = new Set<string>();
  for (const node of parsed.data.nodes) {
    const key = keyOf(node.name);
    if (names.has(key)) {
      return fail(
        ctx,
        call,
        'duplicate_knowledge_node',
        true,
        'Each concept name must be unique.',
      );
    }
    names.add(key);
  }
  if (ctx.abortSignal.aborted) {
    return fail(
      ctx,
      call,
      'tool_cancelled',
      false,
      'The chat turn was cancelled before the network update.',
    );
  }

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const [session] = await tx
        .select({ mode: sessions.mode, kind: sessions.kind, kbNodes: sessions.kbNodes })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .for('update')
        .limit(1);
      if (!session) return { error: 'session_not_found' as const };
      if (session.mode !== 'tutor' && session.kind !== 'tutor')
        return { error: 'tutor_session_required' as const };
      if (ctx.abortSignal.aborted) return { error: 'tool_cancelled' as const };

      const existing = (Array.isArray(session.kbNodes) ? session.kbNodes : [])
        .filter(isRecord)
        .filter((node): node is StoredNode => typeof node.name === 'string');
      const nodes = existing.map((node) => ({ ...node }));
      const positions = new Map(nodes.map((node, index) => [keyOf(node.name), index]));
      const now = new Date();
      for (const input of parsed.data.nodes) {
        const key = keyOf(input.name);
        const position = positions.get(key);
        if (position === undefined) {
          if (nodes.length >= MAX_NODES) continue;
          /* A concept must carry something — a definition, evidence, or a
             link. A bare name is a placeholder, not knowledge, and would
             only add another hollow pill to the learner's network. */
          if (!input.definition && !input.evidence && !input.links?.length) continue;
          positions.set(key, nodes.length);
          nodes.push(mergeNode(undefined, input, now));
        } else {
          nodes[position] = mergeNode(nodes[position], input, now);
        }
      }
      mergeLinks(nodes, parsed.data.nodes);
      /* Prune nodes that still carry nothing — placeholder skeletons left by
         older clients, or concepts whose content never materialised. A
         hollow node stays only while a live link points at it, since the
         link itself is an AI-asserted statement about the concept. */
      const linkedTargets = new Set<string>();
      for (const node of nodes) {
        if (!Array.isArray(node.links)) continue;
        for (const link of node.links) {
          if (isRecord(link) && typeof link.target === 'string')
            linkedTargets.add(keyOf(link.target));
        }
      }
      const kept = nodes.filter(
        (node) => hasKnowledgeSubstance(node) || linkedTargets.has(keyOf(node.name)),
      );
      await tx
        .update(sessions)
        .set({ kbNodes: kept, updatedAt: now })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
      const edgeCount = kept.reduce(
        (total, node) => total + (Array.isArray(node.links) ? node.links.length : 0),
        0,
      );
      return { nodeCount: kept.length, edgeCount };
    });
    if ('error' in outcome && typeof outcome.error === 'string') {
      return fail(
        ctx,
        call,
        outcome.error,
        outcome.error !== 'tutor_session_required',
        outcome.error === 'session_not_found'
          ? 'The active session no longer exists for this user.'
          : outcome.error === 'tool_cancelled'
            ? 'The chat turn was cancelled before the network update.'
            : 'Knowledge network updates are only available in Tutor sessions.',
      );
    }
    const output = `Knowledge network saved (${outcome.nodeCount} concepts, ${outcome.edgeCount} links).`;
    const result: ToolResult = { status: 'completed', output };
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: 'update_knowledge_map',
      ok: true,
      status: 'completed',
      output,
    });
    return { result };
  } catch (error) {
    return fail(
      ctx,
      call,
      'knowledge_map_write_failed',
      true,
      String((error as Error).message || error).slice(0, 500),
    );
  }
};
