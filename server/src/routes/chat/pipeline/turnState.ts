/**
 * Mutable state shared by the tool loop and finalisation.
 *
 * One chat turn can make several upstream hops. `fullText`/`fullReasoning`
 * and the accumulated usage totals therefore live in one object rather than
 * in a dozen closure variables.
 */
import { CONNECTOR_TOOL_NAMES } from '../../../services/integrations/connectorTools.js';
import { PROJECT_CONNECTOR_TOOL_NAMES } from '../../../services/integrations/projectConnectorTools.js';
import { getOpenConnectorChatTool } from '../../../services/integrations/openConnectorChatToolCatalog.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import type { TurnRuntime } from '@socrates/contracts';
import { normalizeProviderUsage } from '../../../services/core/usageTracker.js';

export interface ExecutedToolCall {
  id: string;
  name: string;
  input: unknown;
  textOffset?: number;
  results?: Array<{
    url: string;
    title: string;
    sourceUrl?: string;
    author?: string;
    license?: string;
  }>;
  artifacts?: Array<{ id: string; name?: string; mimeType?: string }>;
  output?: unknown;
  /** Generated one-line caption the row settles on (toolRunSummary). */
  summary?: string;
  isError?: boolean;
  status?: string;
  errorCode?: string | null;
  /** Stamped record for an inline-composed surface — the model wrote a fence in
     its prose rather than invoking a tool. Positions the surface for replay,
     Android and shares, but must not read as a tool action in summaries. */
  uiInline?: boolean;
}


/** Bounded persisted shape for image_search previews. The model-facing output omits
 * thumbnail URLs, but both clients need the already-proxied result records to rebuild
 * the inline gallery after a turn is saved. */
export function imageSearchResultsForRecord(value: unknown): NonNullable<ExecutedToolCall['results']> {
  if (!Array.isArray(value)) return [];
  const results: NonNullable<ExecutedToolCall['results']> = [];
  for (const item of value.slice(0, 8)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const url = typeof record.url === 'string' ? record.url : '';
    const title = typeof record.title === 'string' ? record.title.slice(0, 300) : '';
    if (
      (!url.startsWith('/api/v2/intelligent-ui/image?') &&
        !url.startsWith('/api/intelligent-ui/image?')) ||
      !title
    )
      continue;
    const result: NonNullable<ExecutedToolCall['results']>[number] = { url, title };
    for (const key of ['sourceUrl', 'author', 'license'] as const) {
      const text = typeof record[key] === 'string' ? record[key].slice(0, key === 'sourceUrl' ? 2048 : 300) : '';
      if (text) result[key] = text;
    }
    results.push(result);
  }
  return results;
}

/** Persist the same owned file references emitted by the execution tools.
 * Never extract file IDs from model-authored prose or tool stdout. */
export function executionArtifactsForRecord(value: unknown): NonNullable<ExecutedToolCall['artifacts']> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const { id, name, mimeType } = item;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(id)) return [];
    return [
      {
        id,
        ...(typeof name === 'string' ? { name: name.slice(0, 500) } : {}),
        ...(typeof mimeType === 'string' ? { mimeType: mimeType.slice(0, 200) } : {}),
      },
    ];
  });
}

export interface TurnUsageState {
  completionTokens: number;
  sawProviderUsage: boolean;
  usagePromptTotal: number;
  usageCompletionTotal: number;
}

export interface ToolLoopState extends TurnUsageState {
  fullText: string;
  fullReasoning: string;
  turnRuntime: TurnRuntime | null | undefined;
  executedToolCalls: ExecutedToolCall[];
}

export function createToolLoopState(): ToolLoopState {
  return {
    fullText: '',
    fullReasoning: '',
    turnRuntime: null,
    executedToolCalls: [],
    completionTokens: 0,
    sawProviderUsage: false,
    usagePromptTotal: 0,
    usageCompletionTotal: 0,
  };
}

export function addProviderUsage(state: TurnUsageState, raw: unknown): void {
  const usage = normalizeProviderUsage(raw);
  if (!usage) return;
  state.sawProviderUsage = true;
  state.usagePromptTotal += usage.promptTokens;
  state.usageCompletionTotal += usage.completionTokens;
}

/** Shaped like a provider usage object so `resolveUsage` can consume it. */
export function accumulatedProviderUsage(
  state: TurnUsageState,
): { prompt_tokens: number; completion_tokens: number } | null {
  if (!state.sawProviderUsage) return null;
  return { prompt_tokens: state.usagePromptTotal, completion_tokens: state.usageCompletionTotal };
}

/**
 * Tools whose success is itself the visible answer: the transcript draws their
 * result as a card, so a turn that produced no prose still answered. Photo
 * tools also need a recorded gallery or file below, not just success. Everything
 * else (search, discovery, contract reads, connector plumbing) is a step, not an
 * answer — a turn that ends after only those has nothing to show the user.
 */
const VISIBLE_ARTIFACT_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
]);

// A progress sentence before a lookup or preparation cannot report its result.
// Scheduling/research creation also needs a genuine post-call acknowledgement.
// Metadata writes (citations, memory) can legitimately follow a complete answer.
const EVIDENCE_TOOLS = new Set<string>([
  TOOL_NAMES.webSearch,
  TOOL_NAMES.webFetch,
  TOOL_NAMES.imageSearch,
  TOOL_NAMES.imageGeneration,
  TOOL_NAMES.readAttachment,
  TOOL_NAMES.readToolResult,
  TOOL_NAMES.searchConnectors,
  TOOL_NAMES.getConnectorSpec,
  TOOL_NAMES.getUiContract,
  TOOL_NAMES.codeInterpreter,
  TOOL_NAMES.createDocument,
  TOOL_NAMES.scheduleTask,
  TOOL_NAMES.startDeepResearch,
  ...Object.values(CONNECTOR_TOOL_NAMES),
  ...Object.values(PROJECT_CONNECTOR_TOOL_NAMES),
]);

// Metadata annotations can fail after a complete answer without invalidating
// the answer. Rejected work tools, including unrecognized tool names, cannot
// make a progress sentence count as a completed response.
const ANSWER_METADATA_TOOLS = new Set<string>([
  TOOL_NAMES.citeSources,
  TOOL_NAMES.saveMemory,
  TOOL_NAMES.updateKnowledgeMap,
  TOOL_NAMES.resolveMistake,
]);

function committedSurfaceCount(runtime: TurnRuntime | null | undefined): number {
  const surfaces = runtime && Array.isArray(runtime.uiSurfaces) ? runtime.uiSurfaces : [];
  return surfaces.filter((surface) => surface && surface.phase === 'committed').length;
}

/**
 * Whether the turn produced something the user can read. A successful tool call
 * is NOT an answer on its own: the models can burn the whole turn on discovery
 * calls (search_connectors / get_ui_contract) and end with zero prose, which
 * used to be recorded as a completed turn with an empty bubble and no retry.
 *
 * Shared by the tool loop, which uses it to run one repair hop before giving
 * up, and by finalisation, which still refuses to persist an empty turn.
 */
export function hasVisibleAnswer(input: {
  fullText: string;
  turnRuntime: TurnRuntime | null | undefined;
  executedToolCalls: ReadonlyArray<
    Pick<ExecutedToolCall, 'name' | 'isError' | 'textOffset' | 'status' | 'results' | 'artifacts'>
  >;
}): boolean {
  let offset = 0;
  for (const call of input.executedToolCalls) {
    const needsSynthesis =
      EVIDENCE_TOOLS.has(call.name) ||
      getOpenConnectorChatTool(call.name) !== null ||
      (call.isError && !ANSWER_METADATA_TOOLS.has(call.name));
    if (needsSynthesis && call.textOffset != null) offset = Math.max(offset, call.textOffset);
  }
  if (
    input.fullText
      .slice(offset)
      .replace(/[\u200B\u2060\uFEFF]/g, '')
      .trim()
  )
    return true;
  if (committedSurfaceCount(input.turnRuntime) > 0) return true;
  return input.executedToolCalls.some(
    (call) =>
      !call.isError &&
      (!call.status || call.status === 'completed') &&
      (VISIBLE_ARTIFACT_TOOLS.has(call.name) ||
        (call.status === 'completed' &&
          call.name === TOOL_NAMES.imageSearch &&
          imageSearchResultsForRecord(call.results).some((image) =>
            image.url.startsWith('/api/v2/intelligent-ui/image?'),
          )) ||
        (call.status === 'completed' &&
          call.name === TOOL_NAMES.imageGeneration &&
          executionArtifactsForRecord(call.artifacts).some((file) =>
            /^image\//i.test(file.mimeType || ''),
          ))),
  );
}
