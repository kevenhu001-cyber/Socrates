import { reduceTurnEvent } from '@socrates/core/turnRuntime';
import { validateIntelligentUi as validateEnvelope } from '@socrates/core/intelligentUiValidation';
import { normalizeTurnSource, citableTurnMatches } from '@socrates/core/turnEvidence';
import { applyIntelligentUiPatch } from '@socrates/core/intelligentUiPatch';
import { randomUUID } from 'node:crypto';
import type {
  PublicTurnActivity,
  TurnActivityEntry,
  TurnEvent,
  TurnEventPayload,
  TurnUiNode,
  TurnUiEdit,
  TurnRuntime,
  PdfPageTurnSource,
  WebTurnSource,
  TurnClaim,
  TurnCitation,
} from '@socrates/contracts';
import { validateIntelligentUi } from './intelligentUi.js';
import {
  normalizeIntelligentUiArgs,
  normalizeIntelligentUiNode,
} from './intelligentUiNormalize.js';
import { createIntelligentUiNodeStream } from './intelligentUiStream.js';

/** All modern public events for one turn share identity, ordering and time. */
export function createTurnEventController(
  emit: (event: TurnEvent) => void,
  turnId: string = randomUUID(),
) {
  let seq = 0;
  let runtime: TurnRuntime | null | undefined = null;
  let sourceSeq = 0;
  let claimSeq = 0;
  let finished = false;
  let generated = false;
  let processId = 0;
  let process: TurnActivityEntry | undefined;
  const tools = new Map<string, TurnActivityEntry>();
  const surfaces = new Map<
    string,
    {
      parser: ReturnType<typeof createIntelligentUiNodeStream>;
      nodes: TurnUiNode[];
      published: Set<string>;
      aborted: boolean;
      deferred: boolean;
      inlineBody: string;
    }
  >();
  const publish = (payload: TurnEventPayload): boolean => {
    if (finished) return false;
    const event: TurnEvent = { version: 1, turnId, seq: seq + 1, at: Date.now(), ...payload };
    const next = reduceTurnEvent(runtime, event);
    if (!next || next === runtime) return false;
    runtime = next;
    seq++;
    emit(event);
    return true;
  };
  const update = (activity: TurnActivityEntry) => publish({ type: 'activity.upsert', activity });
  const endProcess = () => {
    if (process?.phase === 'running') update({ ...process, phase: 'done', endedAt: Date.now() });
    process = undefined;
  };
  const startProcess = (kind: TurnActivityEntry['kind'], text?: string) => {
    if (process?.kind === kind && process.text === text) return;
    endProcess();
    process = {
      id: `process-${++processId}`,
      kind,
      phase: 'running',
      startedAt: Date.now(),
      ...(text ? { text } : {}),
    };
    update(process);
  };
  const beginSurface = (id: string, textOffset: number, origin?: 'inline' | 'tool') => {
    if (surfaces.has(id) || surfaces.size >= 20) return surfaces.get(id);
    const surface = {
      parser: createIntelligentUiNodeStream(),
      nodes: [] as TurnUiNode[],
      published: new Set<string>(),
      aborted: false,
      deferred: false,
      inlineBody: '',
    };
    surfaces.set(id, surface);
    publish({
      type: 'ui.begin',
      surfaceId: id,
      toolCallId: id,
      textOffset,
      ...(origin ? { origin } : {}),
    });
    return surface;
  };
  const abortSurface = (id: string) => {
    const surface = surfaces.get(id);
    if (!surface || surface.aborted) return;
    surface.aborted = true;
    publish({ type: 'ui.abort', surfaceId: id });
  };
  /* Shared progressive publish pipeline for tool-argument and inline-fence
     surfaces: normalize nodes as they stream, validate connected prefixes and
     emit ui.add/ui.patch. Any rough intermediate shape defers or aborts the
     preview only — the validated commit stays authoritative. */
  const pushSurfaceNodes = (
    id: string,
    surface: NonNullable<ReturnType<typeof beginSurface>>,
    result: ReturnType<ReturnType<typeof createIntelligentUiNodeStream>['push']>,
    onPhoto?: (node: TurnUiNode, patch: (images: unknown[]) => void) => void,
  ) => {
    if (result.failed) {
      // A provider can rewrite the prefix or send arguments that need repair.
      // Stop previewing, but let the fully validated tool result decide.
      surface.deferred = true;
      return;
    }
    for (const candidate of result.nodes) {
      /* Normalize before publishing: the live card renders this node while
         the arguments are still streaming, so it must not see an
         XML-style `{item: ...}` program the commit path would repair. */
      const node = normalizeIntelligentUiNode(candidate) as TurnUiNode;
      const missingId =
        candidate !== null &&
        typeof candidate === 'object' &&
        !Array.isArray(candidate) &&
        !Object.hasOwn(candidate, 'id');
      if (
        !node ||
        typeof node !== 'object' ||
        (!missingId && surface.nodes.some((entry) => entry.id === node.id))
      ) {
        abortSurface(id);
        return;
      }
      // A tab reference only makes sense with its parent. Check both
      // together below, before publishing the connected subtree.
      const preview = validateEnvelope({
        version: 1,
        nodes: [{ ...node, parent: undefined, tab: undefined }],
      });
      if (!preview.ok) {
        // Reject unsafe or oversized documents immediately. A malformed
        // node can still be repaired by the executor (e.g. quoted payload).
        if (preview.kind === 'document') abortSurface(id);
        else surface.deferred = true;
        return;
      }
      // Future explicit IDs might collide with any generated ID. Do not
      // expose a provisional ID in a stream that could change on commit.
      // Explicit-ID legacy streams still preview progressively.
      if (missingId) {
        surface.deferred = true;
        return;
      }
      surface.nodes.push(node);
    }
    for (const patch of result.patches) {
      if (
        !patch ||
        typeof patch.nodeId !== 'string' ||
        !patch.props ||
        typeof patch.props !== 'object' ||
        Array.isArray(patch.props)
      )
        continue;
      const index = surface.nodes.findIndex((entry) => entry.id === patch.nodeId);
      if (index < 0) continue;
      const existing = surface.nodes[index];
      const next = normalizeIntelligentUiNode({ ...existing, ...patch.props }) as TurnUiNode;
      if (
        !next ||
        typeof next !== 'object' ||
        next.id !== existing.id ||
        next.type !== existing.type ||
        next.parent !== existing.parent
      )
        continue;
      const candidate = surface.nodes.map((entry, position) =>
        position === index ? next : entry,
      );
      const visible = candidate.filter((entry) => surface.published.has(entry.id));
      if (!validateIntelligentUi({ version: 1, nodes: visible }).ok) {
        surface.deferred = true;
        return;
      }
      surface.nodes[index] = next;
      if (surface.published.has(next.id)) {
        publish({
          type: 'ui.patch',
          surfaceId: id,
          nodeId: next.id,
          props: patch.props,
        });
      }
    }
    // Emit connected subtrees only; forward references remain buffered.
    let advanced = true;
    while (advanced) {
      advanced = false;
      for (const node of surface.nodes) {
        if (
          surface.published.has(node.id) ||
          (node.parent && !surface.published.has(node.parent))
        )
          continue;
        const visible = surface.nodes.filter((entry) => surface.published.has(entry.id));
        if (!validateIntelligentUi({ version: 1, nodes: [...visible, node] }).ok) {
          surface.deferred = true;
          return;
        }
        surface.published.add(node.id);
        if (
          publish({ type: 'ui.add', surfaceId: id, node }) &&
          node.type === 'image-gallery' &&
          node.photoQuery
        ) {
          onPhoto?.(node, (images) => {
            if (!surface.aborted && !finished) {
              publish({
                type: 'ui.patch',
                surfaceId: id,
                nodeId: node.id,
                props: { images, photoDone: true },
              });
            }
          });
        }
        advanced = true;
      }
    }
  };
  return {
    registerPdfSources(values: PdfPageTurnSource[]) {
      for (const value of values) {
        const source = normalizeTurnSource(value);
        if (source?.kind === 'pdf-page') publish({ type: 'source.upsert', source });
      }
    },
    registerSources(
      values: Array<{ url?: unknown; title?: unknown; snippet?: unknown }>,
    ): WebTurnSource[] {
      if (finished) return [];
      const registered: WebTurnSource[] = [];
      for (const value of values.slice(0, 80)) {
        const candidate = normalizeTurnSource({ ...value, id: `source-${sourceSeq + 1}` });
        if (!candidate || candidate.kind === 'pdf-page') continue;
        const existing = runtime?.sources?.find(
          (source) => source.kind !== 'pdf-page' && source.url === candidate.url,
        );
        if (existing && existing.kind !== 'pdf-page') {
          registered.push(existing);
          continue;
        }
        if (publish({ type: 'source.upsert', source: candidate })) {
          sourceSeq++;
          registered.push(candidate);
        }
      }
      return registered;
    },
    citeSources(args: Record<string, unknown>, text: string) {
      const fail = (error: string) => ({ ok: false as const, error });
      if (finished || !Array.isArray(args.claims) || !args.claims.length || args.claims.length > 20)
        return fail('Expected 1–20 claims in a live turn');
      const pending: Array<{ claim: TurnClaim; citations: TurnCitation[] }> = [];
      for (const input of args.claims) {
        if (
          !input ||
          typeof input.quote !== 'string' ||
          !input.quote.trim() ||
          input.quote.length > 2000 ||
          !Array.isArray(input.sourceIds) ||
          !input.sourceIds.length ||
          input.sourceIds.length > 8 ||
          !input.sourceIds.every((id: unknown) =>
            runtime?.sources?.some((source) => source.id === id),
          )
        )
          return fail('Use exact prose quotes and registered source IDs');
        const positions = citableTurnMatches(text, input.quote);
        const occurrence = input.occurrence;
        if (
          occurrence !== undefined &&
          (!Number.isSafeInteger(occurrence) || occurrence < 0 || occurrence > 1000)
        )
          return fail('Invalid quote occurrence');
        const match = positions[occurrence ?? 0];
        // The model recovers from a citation rejection only when the reply
        // says which way it failed: a quote copied from the page never
        // matches, and a repeated one needs an occurrence to pick from.
        if (match === undefined || (positions.length !== 1 && occurrence === undefined)) {
          if (!positions.length)
            return fail(
              'This quote does not appear in the answer text you have written so far. Quote a phrase from your own prose, never text copied from a page or snippet.',
            );
          if (occurrence === undefined)
            return fail(
              `This quote appears ${positions.length} times in your prose. Supply occurrence (zero-based) to choose which one.`,
            );
          return fail(
            `This quote appears ${positions.length} times in your prose; occurrence ${occurrence} is out of range.`,
          );
        }
        const start = match.start;
        /* A fold match (exact:false) already resolved the canonical prose
           span: quote anchors to the exact substring at start..end, so the
           renderer's slice(start, end) === quote invariant holds regardless
           of case/width/whitespace/punctuation drift in the model's input.
           An exact match keeps the model's own bytes — they are identical. */
        const exactQuote = match.exact ? input.quote : text.slice(start, match.end);
        const citations: TurnCitation[] = [...new Set<string>(input.sourceIds)].map((sourceId) => ({
          id: `citation-${sourceId}`,
          sourceId,
        }));
        const claim: TurnClaim = {
          id: `claim-${claimSeq + pending.length + 1}`,
          start,
          end: start + exactQuote.length,
          quote: exactQuote,
          citationIds: citations.map((citation) => citation.id),
        };
        pending.push({ claim, citations });
      }
      // Preflight the complete batch, including snapshot budgets and overlaps.
      let candidate = runtime;
      for (const [index, item] of pending.entries()) {
        const next = reduceTurnEvent(candidate, {
          version: 1,
          turnId,
          seq: seq + index + 1,
          at: Date.now(),
          type: 'claim.annotate',
          ...item,
        });
        if (next === candidate || !next)
          return fail('Overlapping claim or evidence limit exceeded');
        candidate = next;
      }
      for (const item of pending) publish({ type: 'claim.annotate', ...item });
      claimSeq += pending.length;
      return {
        ok: true as const,
        output: `Annotated ${pending.length} claims with registered source references.`,
      };
    },
    patchUi(args: Record<string, unknown>) {
      const fail = (error: string) => ({ ok: false as const, error });
      const surface = runtime?.uiSurfaces.find((entry) => entry.id === args.surfaceId);
      if (finished || !surface || surface.phase !== 'committed')
        return fail('Unknown or uncommitted surface in this turn');
      if (!Number.isSafeInteger(args.revision) || args.revision !== (surface.revision || 0))
        return fail(`Stale revision; current revision is ${surface.revision || 0}`);
      const result = applyIntelligentUiPatch(surface.nodes, args.operations);
      if (!result.ok) return fail(result.error);
      const validation = validateIntelligentUi({ version: 1, nodes: result.nodes });
      if (!validation.ok) return fail(validation.error);
      if (
        !publish({
          type: 'ui.edit',
          surfaceId: surface.id,
          baseRevision: surface.revision || 0,
          operations: args.operations as TurnUiEdit[],
        })
      )
        return fail('Turn snapshot limit exceeded');
      return {
        ok: true as const,
        output: `Updated surface ${surface.id}; revision ${(surface.revision || 0) + 1}. Nodes: ${result.nodes.map((node) => node.id).join(', ')}`,
      };
    },
    activity(value: PublicTurnActivity) {
      if (value.type === 'thinking') {
        if (!process && !generated) startProcess('waiting');
      } else if (value.type === 'synthesizing') {
        startProcess('synthesis');
      } else if (value.type === 'public_reasoning_summary') {
        const text = value.text.trim().slice(0, 500);
        if (!text) return;
        // A summary describes a step; publishing it doesn't start a separate
        // reasoning interval or count time spent streaming tool arguments.
        endProcess();
        const now = Date.now();
        update({
          id: `process-${++processId}`,
          kind: 'reasoning_summary',
          phase: 'done',
          startedAt: now,
          endedAt: now,
          text,
          ...(value.summarySource && { summarySource: value.summarySource }),
        });
      } else if (value.type === 'tool') {
        endProcess();
        if (!tools.has(value.toolCallId) && tools.size < 128) {
          const entry: TurnActivityEntry = {
            id: `tool-${value.toolCallId}`,
            kind: 'tool',
            phase: 'running',
            startedAt: Date.now(),
            toolCallId: value.toolCallId,
            toolName: value.toolName,
          };
          tools.set(value.toolCallId, entry);
          update(entry);
        }
      }
    },
    reasoning() {
      startProcess('reasoning');
    },
    generation() {
      if (!generated) {
        generated = true;
        publish({ type: 'generation', phase: 'streaming' });
      }
      // Prose ends the preceding wait, reasoning, or synthesis interval.
      endProcess();
    },
    toolArguments(
      delta: { id?: string | null; name?: string | null; arguments?: string },
      textOffset: number,
      onPhoto?: (node: TurnUiNode, patch: (images: unknown[]) => void) => void,
    ) {
      if (
        !delta.id ||
        delta.name !== 'render_intelligent_ui' ||
        typeof delta.arguments !== 'string'
      )
        return;
      const surface = beginSurface(delta.id, textOffset, 'tool');
      if (!surface || surface.aborted || surface.deferred) return;
      pushSurfaceNodes(delta.id, surface, surface.parser.push(delta.arguments), onPhoto);
    },
    /* Inline single-pass generation (ADR 0031): the model writes a ```sui
       fence directly in its prose. The pipeline scanner reports the body as it
       grows; here it is fed to the same progressive parser as a synthetic
       type-first jsx tool-argument snapshot, so inline composition and the
       tool path share one compile/validate/publish pipeline. */
    inlineUiOpen(id: string, textOffset: number) {
      beginSurface(id, textOffset, 'inline');
    },
    inlineUiBody(
      id: string,
      body: string,
      onPhoto?: (node: TurnUiNode, patch: (images: unknown[]) => void) => void,
    ) {
      const surface = surfaces.get(id);
      if (!surface || surface.aborted || surface.deferred) return;
      if (!body.startsWith(surface.inlineBody)) {
        surface.deferred = true;
        return;
      }
      if (body.length === surface.inlineBody.length) return;
      surface.inlineBody = body;
      // The progressive parser reads a JSON argument snapshot; wrap the raw
      // fence body as the encoded source string of a type-first jsx node.
      // JSON string encoding is positional, so snapshots stay prefix-stable —
      // but only with the closing quote stripped, since the string is still open.
      const snapshot =
        '{"nodes":[{"type":"jsx","source":"' + JSON.stringify(body).slice(1, -1);
      pushSurfaceNodes(id, surface, surface.parser.push(snapshot), onPhoto);
    },
    /* Returns the committed nodes so the pipeline can stamp a synthetic
       tool record for replay/shares/Android, or null when nothing valid
       commit-worthy exists. When the final program does not compile — a
       fence cut off mid-layout by Stop — the already-validated preview is
       committed instead of discarding controls the user could see. */
    inlineUiClose(
      id: string,
      explicit: boolean,
      resolvePhotos?: (nodes: TurnUiNode[]) => Promise<TurnUiNode[]>,
    ): { nodes: TurnUiNode[]; pending?: Promise<TurnUiNode[]> } | null {
      const surface = surfaces.get(id);
      // No aborted early-return: as with the tool path, the validated commit
      // is authoritative even when the provisional preview broke off.
      if (!surface) return null;
      const body = surface.inlineBody.trim();
      const previewNodes = surface.nodes.filter((node) => surface.published.has(node.id));
      const previewValid =
        previewNodes.length > 0 && validateIntelligentUi({ version: 1, nodes: previewNodes }).ok;
      let input: unknown;
      try {
        input = body.startsWith('{')
          ? JSON.parse(body)
          : { version: 1, nodes: [{ type: 'jsx', source: body }] };
      } catch {
        input = undefined;
      }
      const normalized = input
        ? (normalizeIntelligentUiArgs(input) as { nodes?: TurnUiNode[] })
        : undefined;
      const compiledValid =
        normalized && validateIntelligentUi(normalized).ok && Array.isArray(normalized?.nodes);
      /* The preview is a salvage path for truncation — Stop or end-of-stream
         cutting the fence mid-layout. An explicitly closed fence whose program
         does not compile is the model finishing malformed JSX: fall back to
         displaying the source rather than committing a misleading partial
         widget the user cannot distinguish from the intended one. */
      const committedNodes = compiledValid
        ? normalized.nodes
        : !explicit && previewValid
          ? previewNodes
          : null;
      if (!committedNodes) {
        abortSurface(id);
        return null;
      }
      const commit = (nodes: TurnUiNode[]) => {
        const validation = validateIntelligentUi({ version: 1, nodes });
        publish({
          type: 'ui.commit',
          surfaceId: id,
          nodes: validation.ok ? nodes : committedNodes,
        });
        return validation.ok ? nodes : committedNodes;
      };
      const hasPhotoQuery = committedNodes.some((node) => node.photoQuery);
      if (!resolvePhotos || !hasPhotoQuery) {
        return { nodes: commit(committedNodes) };
      }
      // Mirror the tool path: image lookups merge into the committed document
      // for replay. The wait is bounded so a slow search never stalls the turn;
      // a miss commits the query-only nodes exactly as the tool path does.
      /* Resolvers merge images by mutating nodes in place; hand them a copy
         so a validation failure can still fall back to the pristine
         query-only document instead of a half-mutated one. */
      const pristine = JSON.parse(JSON.stringify(committedNodes)) as TurnUiNode[];
      const resolvable = JSON.parse(JSON.stringify(committedNodes)) as TurnUiNode[];
      const commitWithFallback = (nodes: TurnUiNode[]) => {
        const validation = validateIntelligentUi({ version: 1, nodes });
        publish({
          type: 'ui.commit',
          surfaceId: id,
          nodes: validation.ok ? nodes : pristine,
        });
        return validation.ok ? nodes : pristine;
      };
      const pending = Promise.race([
        resolvePhotos(resolvable).catch(() => pristine),
        new Promise<TurnUiNode[]>((resolve) => {
          const timer = setTimeout(() => resolve(pristine), 2000);
          timer.unref?.();
        }),
      ])
        .then((nodes) => commitWithFallback(nodes))
        .catch(() => pristine);
      return { nodes: committedNodes, pending };
    },
    toolResult(id: string, ok: boolean, input?: unknown, textOffset = 0) {
      const activity = tools.get(id);
      if (activity?.phase === 'running') {
        const settled: TurnActivityEntry = {
          ...activity,
          phase: ok ? 'done' : 'failed',
          endedAt: Date.now(),
        };
        tools.set(id, settled);
        update(settled);
      }
      if (input !== undefined) {
        const surface = beginSurface(id, textOffset);
        if (!surface) return;
        const normalized = normalizeIntelligentUiArgs(input) as { nodes?: TurnUiNode[] };
        if (ok && validateIntelligentUi(normalized).ok && Array.isArray(normalized?.nodes)) {
          // The event reducer validates a copy of these nodes; publish that
          // canonical representation rather than the unnormalized model input.
          // Even if the provisional stream preview aborted on a rough node,
          // the executor's repaired, validated document is authoritative.
          publish({
            type: 'ui.commit',
            surfaceId: id,
            nodes: normalized.nodes,
          });
        } else abortSurface(id);
      } else if (!ok) abortSurface(id);
    },
    done(phase: 'done' | 'failed' | 'stopped', durationMs?: number) {
      publish({ type: 'turn.done', phase, durationMs });
      finished = true;
      surfaces.clear();
      tools.clear();
    },
  };
}
