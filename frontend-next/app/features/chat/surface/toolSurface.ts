import { parseIntelligentUiRecords, type IntelligentUiNode } from '@socrates/core/intelligentUi';
import { normalizeIntelligentUiArgs } from '@socrates/core/intelligentUiNormalize';
import { applyIntelligentUiPatch } from '@socrates/core/intelligentUiPatch';
import { validateIntelligentUi } from '@socrates/core/intelligentUiValidation';
import { messageId, stepKey, toolId, type StoredMessage } from '../messages';

type RecordValue = Record<string, unknown>;
const successful = new Set(['completed', 'succeeded', 'done', 'success']);
const failed = new Set(['failed', 'error', 'cancelled', 'stopped', 'aborted', 'timeout']);
const record = (value: unknown): RecordValue | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as RecordValue) : undefined;

function parseRecord(value: unknown): RecordValue | undefined {
  if (typeof value !== 'string') return record(value);
  if (value.length > 64_000) return undefined;
  try {
    return record(JSON.parse(value));
  } catch {
    return undefined;
  }
}

function inputs(call: RecordValue) {
  const direct = parseRecord(call.input ?? call.args);
  return [parseRecord(direct?.__raw), direct, parseRecord(call.argumentsText)].filter(
    (value): value is RecordValue => Boolean(value),
  );
}

function completed(call: RecordValue) {
  if (call.ok === false || call.isError === true) return false;
  const phases = [record(call._run)?.phase, call.progressPhase, call.status]
    .filter((value): value is string => typeof value === 'string' && Boolean(value))
    .map((value) => value.toLowerCase());
  if (phases.some((phase) => failed.has(phase))) return false;
  return phases.length
    ? successful.has(phases[0])
    : call.ok === true ||
        call.output != null ||
        call.result != null ||
        (Array.isArray(call.outputs) && call.outputs.length > 0);
}

export function savedVisualization(call: unknown): RecordValue | undefined {
  const value = record(call);
  if (!value || !completed(value)) return undefined;
  if (Array.isArray(value.outputs)) {
    for (const output of value.outputs) {
      const entry = record(output);
      const spec = record(entry?.spec);
      if (entry?.kind === 'visualization' && spec?.version === 1) return spec;
    }
  }
  return record(value.visualization) ?? record(record(value.result)?.visualization);
}

function savedNodes(call: RecordValue): IntelligentUiNode[] {
  for (const input of inputs(call)) {
    const spec = normalizeIntelligentUiArgs(input);
    const validation = validateIntelligentUi(spec);
    if (validation.ok || validation.kind === 'learning' || validation.kind === 'control') {
      const nodes = parseIntelligentUiRecords(JSON.stringify(spec));
      if (nodes.length) return nodes;
    }
  }
  return [];
}

export function streamingSurfaceIds(messages: StoredMessage[] | undefined): Set<string> {
  const ids = new Set<string>();
  for (const message of messages ?? []) {
    if (message.state !== 'working') continue;
    for (const surface of message.turnRuntime?.uiSurfaces ?? []) {
      if (
        surface?.toolCallId &&
        surface.phase === 'streaming' &&
        Array.isArray(surface.nodes) &&
        surface.nodes.length
      ) {
        ids.add(stepKey(messageId(message), surface.toolCallId));
      }
    }
  }
  return ids;
}

// Completed message objects are immutable. Reuse their normalized documents
// across stream ticks and let the query cache lifetime bound retention.
const savedSurfaces = new WeakMap<StoredMessage, Map<string, unknown[]>>();

export function toolSurfaceIndex(messages: StoredMessage[] | undefined): Map<string, unknown[]> {
  const index = new Map<string, unknown[]>();
  for (const message of messages ?? []) {
    if (!message.turnRuntime?.uiSurfaces?.length && !message.toolCalls?.length) continue;
    const cached = message.state === 'working' ? undefined : savedSurfaces.get(message);
    if (cached) {
      for (const [id, nodes] of cached) index.set(stepKey(messageId(message), id), nodes);
      continue;
    }
    const current = new Map<string, unknown[]>();
    const runtime = new Set<string>();
    for (const surface of message.turnRuntime?.uiSurfaces ?? []) {
      if (!surface?.toolCallId) continue;
      const preview = message.state === 'working' && surface.phase === 'streaming';
      if (
        (preview || surface.phase === 'committed') &&
        Array.isArray(surface.nodes) &&
        surface.nodes.length
      ) {
        current.set(surface.toolCallId, surface.nodes);
        // Only a surface that actually supplies nodes replaces the persisted
        // tool-call record. An aborted/dropped/empty runtime entry must leave
        // the recovery path open or the whole card silently disappears.
        runtime.add(surface.toolCallId);
      }
    }
    // Shares already carry completed tool records. Rebuild their surfaces from
    // that same data, including accepted edits, without exposing private runtime.
    const recovered = new Map<string, { nodes: IntelligentUiNode[]; revision: number }>();
    for (const raw of message.toolCalls ?? []) {
      const call = record(raw);
      if (!call || !completed(call)) continue;
      const name = call.name ?? call.tool ?? call.toolName;
      const id = toolId(call);
      if (!id || runtime.has(id)) continue;
      if (name === 'image_search' && Array.isArray(call.results)) {
        // Reuse the same gallery for live and saved results. Never refetch
        // the query or load a third-party thumbnail directly.
        const images = call.results.slice(0, 8).flatMap((item) => {
          const image = record(item);
          if (
            typeof image?.url !== 'string' ||
            !image.url.startsWith('/api/v2/intelligent-ui/image?')
          )
            return [];
          const title = typeof image.title === 'string' ? image.title : '';
          const caption = [title, image.author, image.license]
            .filter((part) => typeof part === 'string' && part)
            .join(' · ');
          return [{ src: image.url, alt: title, caption, sourceUrl: image.sourceUrl }];
        });
        if (images.length) current.set(id, [{ id: 'images', type: 'image-gallery', images }]);
      } else if (name === 'render_intelligent_ui') {
        const nodes = savedNodes(call);
        if (nodes.length) recovered.set(id, { nodes, revision: 0 });
      } else if (name === 'patch_intelligent_ui') {
        const patch = inputs(call).find((value) => typeof value.surfaceId === 'string');
        const base =
          patch && typeof patch.surfaceId === 'string' ? recovered.get(patch.surfaceId) : undefined;
        if (!base || patch?.revision !== base.revision) continue;
        const result = applyIntelligentUiPatch(base.nodes, patch.operations);
        if (!result.ok || !validateIntelligentUi({ version: 1, nodes: result.nodes }).ok) continue;
        const nodes = parseIntelligentUiRecords(
          JSON.stringify({ version: 1, nodes: result.nodes }),
        );
        if (!nodes.length) continue;
        base.nodes = nodes;
        base.revision += 1;
      }
    }
    for (const [id, { nodes }] of recovered) current.set(id, nodes);
    if (message.state !== 'working') savedSurfaces.set(message, current);
    for (const [id, nodes] of current) index.set(stepKey(messageId(message), id), nodes);
  }
  return index;
}
