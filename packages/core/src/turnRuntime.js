import { normalizeTurnSource, normalizeTurnCitation, normalizeTurnClaim } from './turnEvidence.js';
import { applyIntelligentUiPatch } from './intelligentUiPatch.js';
import { validateIntelligentUi } from './intelligentUiValidation.js';

const PHASES = ['running', 'done', 'failed', 'stopped'];
const KINDS = ['waiting', 'reasoning', 'tool', 'synthesis', 'reasoning_summary'];
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const id = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200;
const time = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const offset = (value) => Number.isSafeInteger(value) && value >= 0;

/* A turn may commit several large surfaces (each up to 60 KB of nodes) plus
   sources and claims. The snapshot has to stay bounded, but a valid commit
   must never vanish silently because earlier surfaces filled the budget. */
const RUNTIME_JSON_LIMIT = 500000;

function activityOf(value) {
  if (
    !record(value) ||
    !id(value.id) ||
    !KINDS.includes(value.kind) ||
    !PHASES.includes(value.phase) ||
    !time(value.startedAt)
  )
    return null;
  if (value.endedAt !== undefined && !time(value.endedAt)) return null;
  if (
    value.text !== undefined &&
    (value.kind !== 'reasoning_summary' ||
      typeof value.text !== 'string' ||
      value.text.length > 500)
  )
    return null;
  if (value.toolCallId !== undefined && !id(value.toolCallId)) return null;
  if (value.toolName !== undefined && !id(value.toolName)) return null;
  return {
    id: value.id,
    kind: value.kind,
    phase: value.phase,
    startedAt: value.startedAt,
    ...(value.endedAt !== undefined ? { endedAt: value.endedAt } : {}),
    ...(value.text !== undefined ? { text: value.text } : {}),
    ...(value.kind === 'reasoning_summary' &&
    (value.summarySource === 'answer' || value.summarySource === 'activity')
      ? { summarySource: value.summarySource }
      : {}),
    ...(value.toolCallId ? { toolCallId: value.toolCallId } : {}),
    ...(value.toolName ? { toolName: value.toolName } : {}),
  };
}

/** A committed layout can still be empty. Check its document, not the fact
 * that the render tool returned successfully. Only exclude known empty
 * structure; dynamic expressions may acquire values in the client. */
export function hasUiContent(nodes, includeUnavailablePhotos = false) {
  if (!Array.isArray(nodes)) return false;
  const children = new Map();
  const ids = new Set();
  for (const node of nodes) {
    if (!record(node) || typeof node.id !== 'string' || typeof node.type !== 'string' || ids.has(node.id))
      continue;
    ids.add(node.id);
    const siblings = children.get(node.parent) ?? [];
    siblings.push(node);
    children.set(node.parent, siblings);
  }
  const hasHeading = (value) =>
    value != null && (typeof value !== 'string' || Boolean(value.replace(/[\u200B\u2060\uFEFF]/g, '').trim()));
  const content = (parent) =>
    (children.get(parent) ?? []).some((node) => {
      // A literally hidden parent hides its whole subtree. Leave state/tool
      // expressions to the renderer rather than guessing their values here.
      if (node.when === false || node.when === 0 || node.when === '' || node.when === null)
        return false;
      if (node.type === 'divider') return false;
      // These leaf renderers return no content without a literal source,
      // a readable label, or at least one item. Keep dynamic expressions
      // for the renderer, rather than evaluating model state here.
      if (node.type === 'image') return hasHeading(node.src ?? node.url);
      if (node.type === 'text') return hasHeading(node.text ?? node.value);
      if (node.type === 'badge') return hasHeading(node.label ?? node.text);
      if (node.type === 'steps' || node.type === 'accordion')
        return Array.isArray(node.items) && node.items.some(record);

      // A settled photo search with no returned image is not an answer by
      // itself. Keep pending searches and useful siblings in the document.
      if (
        !includeUnavailablePhotos &&
        node.type === 'image-gallery' &&
        node.photoQuery &&
        node.photoDone === true &&
        (!Array.isArray(node.images) || node.images.length === 0)
      )
        return false;
      if (node.type === 'panel' && (hasHeading(node.title) || hasHeading(node.description)))
        return true;
      if (node.type === 'panel' || node.type === 'stack' || node.type === 'grid')
        return content(node.id);
      return true;
    });
  return content();
}

export function createTurnRuntime(turnId) {
  return {
    version: 1,
    turnId,
    seq: 0,
    lifecycle: 'live',
    generation: 'waiting',
    activities: [],
    uiSurfaces: [],
  };
}

/** Transport validation also applies to reconnect/replay and stored snapshots. */
export function normalizeTurnEvent(value) {
  if (
    !record(value) ||
    value.version !== 1 ||
    !id(value.turnId) ||
    !offset(value.seq) ||
    value.seq === 0 ||
    !time(value.at)
  )
    return null;
  const base = { version: 1, turnId: value.turnId, seq: value.seq, at: value.at, type: value.type };
  if (value.type === 'activity.upsert') {
    const activity = activityOf(value.activity);
    return activity ? { ...base, activity } : null;
  }
  if (value.type === 'source.upsert') {
    const source = normalizeTurnSource(value.source);
    return source ? { ...base, source } : null;
  }
  if (value.type === 'claim.annotate') {
    const claim = normalizeTurnClaim(value.claim);
    const citations =
      Array.isArray(value.citations) && value.citations.length <= 8
        ? value.citations.map(normalizeTurnCitation)
        : null;
    return claim &&
      citations?.length &&
      citations.every(Boolean) &&
      new Set(citations.map((entry) => entry.id)).size === citations.length
      ? { ...base, claim, citations }
      : null;
  }
  if (value.type === 'generation')
    return value.phase === 'streaming' ? { ...base, phase: 'streaming' } : null;
  if (value.type === 'turn.done')
    return ['done', 'failed', 'stopped'].includes(value.phase) &&
      (value.durationMs === undefined || time(value.durationMs))
      ? {
          ...base,
          phase: value.phase,
          ...(value.durationMs !== undefined ? { durationMs: value.durationMs } : {}),
        }
      : null;
  if (!id(value.surfaceId)) return null;
  const surface = { ...base, surfaceId: value.surfaceId };
  switch (value.type) {
    case 'ui.edit':
      return offset(value.baseRevision) &&
        Array.isArray(value.operations) &&
        value.operations.length <= 40
        ? { ...surface, baseRevision: value.baseRevision, operations: value.operations }
        : null;
    case 'ui.begin': {
      const origin = value.origin === 'inline' || value.origin === 'tool' ? value.origin : undefined;
      return id(value.toolCallId) && offset(value.textOffset)
        ? {
            ...surface,
            toolCallId: value.toolCallId,
            textOffset: value.textOffset,
            ...(origin ? { origin } : {}),
          }
        : null;
    }
    case 'ui.add':
      return record(value.node) ? { ...surface, node: value.node } : null;
    case 'ui.patch':
      return id(value.nodeId) && record(value.props)
        ? { ...surface, nodeId: value.nodeId, props: value.props }
        : null;
    case 'ui.commit':
      return Array.isArray(value.nodes) ? { ...surface, nodes: value.nodes } : null;
    case 'ui.abort':
      return surface;
    default:
      return null;
  }
}

/** Immutable, ordered and idempotent; generation never closes the activity track. */
export function reduceTurnEvent(previous, input) {
  const event = normalizeTurnEvent(input);
  if (!event) return previous;
  const state = previous || createTurnRuntime(event.turnId);
  if (state.turnId !== event.turnId || event.seq <= state.seq || state.lifecycle !== 'live')
    return previous;
  let next = { ...state, seq: event.seq };
  if (event.type === 'activity.upsert') {
    const index = state.activities.findIndex((entry) => entry.id === event.activity.id);
    if (index < 0 && state.activities.length >= 256) return previous;
    next.activities =
      index < 0
        ? [...state.activities, event.activity]
        : state.activities.map((entry, i) => (i === index ? event.activity : entry));
  } else if (event.type === 'source.upsert') {
    const sources = state.sources || [];
    const existing = sources.find((entry) => entry.id === event.source.id);
    const source = event.source;
    if ((existing && (existing.kind !== source.kind ||
        (source.kind === 'pdf-page'
          ? existing.reference !== source.reference || existing.page !== source.page
          : existing.url !== source.url))) || (!existing && sources.length >= 80)) return previous;
    next.sources = existing
      ? sources.map((entry) => (entry.id === event.source.id ? event.source : entry))
      : [...sources, event.source];
  } else if (event.type === 'claim.annotate') {
    const claims = state.claims || [],
      citations = state.citations || [],
      sources = state.sources || [];
    if (
      !event.citations.every(
        (citation) =>
          sources.some((source) => source.id === citation.sourceId) &&
          !citations.some(
            (existing) => existing.id === citation.id && existing.sourceId !== citation.sourceId,
          ),
      )
    )
      return previous;
    const merged = [
      ...citations,
      ...event.citations.filter(
        (citation) => !citations.some((existing) => existing.id === citation.id),
      ),
    ];
    if (
      merged.length > 80 ||
      !event.claim.citationIds.every((id) => merged.some((citation) => citation.id === id)) ||
      claims.some(
        (claim) =>
          claim.id !== event.claim.id &&
          event.claim.start < claim.end &&
          event.claim.end > claim.start,
      ) ||
      (!claims.some((claim) => claim.id === event.claim.id) && claims.length >= 128)
    )
      return previous;
    next.citations = merged;
    next.claims = [...claims.filter((claim) => claim.id !== event.claim.id), event.claim];
  } else if (event.type === 'ui.edit') {
    const surface = state.uiSurfaces.find((entry) => entry.id === event.surfaceId);
    if (!surface || surface.phase !== 'committed' || (surface.revision || 0) !== event.baseRevision)
      return previous;
    const result = applyIntelligentUiPatch(surface.nodes, event.operations);
    if (!result.ok) return previous;
    next.uiSurfaces = state.uiSurfaces.map((entry) =>
      entry === surface
        ? { ...entry, nodes: result.nodes, revision: event.baseRevision + 1 }
        : entry,
    );
  } else if (event.type === 'generation') {
    next.generation = 'streaming';
  } else if (event.type === 'turn.done') {
    next = settleTurnRuntime(next, event.phase, event.at);
    if (event.durationMs !== undefined) next.durationMs = event.durationMs;
  } else if (event.type === 'ui.begin') {
    if (
      state.uiSurfaces.length >= 20 ||
      state.uiSurfaces.some((entry) => entry.id === event.surfaceId)
    )
      return previous;
    next.uiSurfaces = [
      ...state.uiSurfaces,
      {
        id: event.surfaceId,
        toolCallId: event.toolCallId,
        textOffset: event.textOffset,
        ...(event.origin ? { origin: event.origin } : {}),
        phase: 'streaming',
        nodes: [],
      },
    ];
  } else {
    const surface = state.uiSurfaces.find((entry) => entry.id === event.surfaceId);
    if (!surface) return previous;
    /* A streaming preview can abort on a node shape that argument repair fixes
       before the executor runs. The final validated commit is authoritative,
       so let it replace an aborted preview instead of staying invisible. */
    if (event.type === 'ui.commit') {
      if (!validateIntelligentUi({ version: 1, nodes: event.nodes }).ok) return previous;
      next.uiSurfaces = state.uiSurfaces.map((entry) =>
        entry === surface ? { ...entry, nodes: event.nodes, phase: 'committed' } : entry,
      );
    } else {
      if (surface.phase !== 'streaming') return previous;
      let nodes = surface.nodes;
      let phase = surface.phase;
      if (event.type === 'ui.abort') {
        nodes = [];
        phase = 'aborted';
      }
      if (event.type === 'ui.add') nodes = [...nodes, event.node];
      if (event.type === 'ui.patch') {
        if (
          !nodes.some((node) => node.id === event.nodeId) ||
          ['id', 'type', 'parent'].some((key) => key in event.props)
        )
          return previous;
        nodes = nodes.map((node) =>
          node.id === event.nodeId ? { ...node, ...event.props } : node,
        );
      }
      if (phase !== 'aborted' && !validateIntelligentUi({ version: 1, nodes }).ok) return previous;
      next.uiSurfaces = state.uiSurfaces.map((entry) =>
        entry === surface ? { ...entry, nodes, phase } : entry,
      );
    }
  }
  // Bound the complete snapshot as well as individual surfaces. When a new
  // commit exceeds the budget, retire the oldest committed surfaces (clients
  // can rebuild them from the persisted tool call) rather than dropping the
  // newest usable UI.
  if (JSON.stringify(next).length <= RUNTIME_JSON_LIMIT) return next;
  if (event.type === 'ui.commit' && next.uiSurfaces.length > 1) {
    let trimmed = next;
    for (const surface of next.uiSurfaces) {
      if (surface.id === event.surfaceId || surface.phase !== 'committed') continue;
      trimmed = {
        ...trimmed,
        uiSurfaces: trimmed.uiSurfaces.filter((entry) => entry.id !== surface.id),
      };
      if (JSON.stringify(trimmed).length <= RUNTIME_JSON_LIMIT) return trimmed;
    }
  }
  return previous;
}

/** Used for local stop/failure too, when no terminal server frame arrives. */
export function settleTurnRuntime(state, phase = 'done', at = Date.now()) {
  if (!state || state.lifecycle !== 'live') return state;
  return {
    ...state,
    lifecycle: phase,
    generation: 'done',
    activities: state.activities.map((entry) =>
      entry.phase === 'running'
        ? { ...entry, phase: phase === 'done' ? 'done' : phase, endedAt: at }
        : entry,
    ),
    // A turn ending does not validate an unfinished UI document.
    uiSurfaces: state.uiSurfaces.map((entry) =>
      entry.phase === 'streaming' ? { ...entry, phase: 'aborted', nodes: [] } : entry,
    ),
  };
}

export function normalizeTurnRuntime(value) {
  if (
    !record(value) ||
    value.version !== 1 ||
    !id(value.turnId) ||
    !offset(value.seq) ||
    !['live', 'done', 'failed', 'stopped'].includes(value.lifecycle) ||
    !['waiting', 'streaming', 'done'].includes(value.generation) ||
    !Array.isArray(value.activities) ||
    value.activities.length > 256 ||
    !Array.isArray(value.uiSurfaces) ||
    value.uiSurfaces.length > 20 ||
    (value.durationMs !== undefined && !time(value.durationMs))
  )
    return null;
  if (JSON.stringify(value).length > RUNTIME_JSON_LIMIT) return null;
  const evidence = {};
  for (const [key, normalize, limit] of [
    ['sources', normalizeTurnSource, 80],
    ['citations', normalizeTurnCitation, 80],
    ['claims', normalizeTurnClaim, 128],
  ]) {
    if (value[key] === undefined) continue;
    if (!Array.isArray(value[key]) || value[key].length > limit) return null;
    const entries = value[key].map(normalize);
    if (
      entries.some((entry) => !entry) ||
      new Set(entries.map((entry) => entry.id)).size !== entries.length
    )
      return null;
    evidence[key] = entries;
  }
  if (
    evidence.citations?.some(
      (citation) => !evidence.sources?.some((source) => source.id === citation.sourceId),
    ) ||
    evidence.claims?.some(
      (claim, index, claims) =>
        !claim.citationIds.every((id) =>
          evidence.citations?.some((citation) => citation.id === id),
        ) ||
        claims.some(
          (other, i) => index !== i && claim.start < other.end && claim.end > other.start,
        ),
    )
  )
    return null;
  const activities = value.activities.map(activityOf);
  if (
    activities.some((entry) => !entry) ||
    new Set(activities.map((entry) => entry.id)).size !== activities.length
  )
    return null;
  const uiSurfaces = [];
  for (const surface of value.uiSurfaces) {
    if (
      !record(surface) ||
      !id(surface.id) ||
      !id(surface.toolCallId) ||
      !offset(surface.textOffset) ||
      !['streaming', 'committed', 'aborted'].includes(surface.phase) ||
      !Array.isArray(surface.nodes) ||
      (surface.revision !== undefined && !offset(surface.revision)) ||
      (surface.nodes.length
        ? !validateIntelligentUi({ version: 1, nodes: surface.nodes }).ok
        : surface.phase === 'committed')
    )
      return null;
    uiSurfaces.push({
      id: surface.id,
      toolCallId: surface.toolCallId,
      textOffset: surface.textOffset,
      ...(surface.origin === 'inline' || surface.origin === 'tool' ? { origin: surface.origin } : {}),
      phase: surface.phase,
      nodes: surface.phase === 'aborted' ? [] : surface.nodes,
      ...(surface.revision !== undefined ? { revision: surface.revision } : {}),
    });
  }
  if (new Set(uiSurfaces.map((surface) => surface.id)).size !== uiSurfaces.length) return null;
  return {
    version: 1,
    turnId: value.turnId,
    seq: value.seq,
    lifecycle: value.lifecycle,
    generation: value.generation,
    activities,
    uiSurfaces,
    ...evidence,
    ...(value.durationMs !== undefined ? { durationMs: value.durationMs } : {}),
  };
}
