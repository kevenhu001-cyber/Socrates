/**
 * Mutable state shared by the tool loop and finalisation.
 *
 * One chat turn can make several upstream hops. `fullText`/`fullReasoning`
 * and the accumulated usage totals therefore live in one object rather than
 * in a dozen closure variables.
 */
import type { TurnRuntime } from '@socrates/contracts';
import { normalizeProviderUsage } from '../../../services/core/usageTracker.js';

export interface ExecutedToolCall {
  id: string;
  name: string;
  input: unknown;
  textOffset?: number;
  results?: Array<{ url: string; title: string }>;
  output?: unknown;
  /** Generated one-line caption the row settles on (toolRunSummary). */
  summary?: string;
  isError?: boolean;
  status?: string;
  errorCode?: string | null;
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
 * result as a card, so a turn that produced no prose still answered. Everything
 * else (search, discovery, contract reads, connector plumbing) is a step, not an
 * answer — a turn that ends after only those has nothing to show the user.
 */
const VISIBLE_ARTIFACT_TOOLS = new Set([
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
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
  executedToolCalls: ReadonlyArray<Pick<ExecutedToolCall, 'name' | 'isError'>>;
}): boolean {
  if (String(input.fullText || '').trim().length > 0) return true;
  if (committedSurfaceCount(input.turnRuntime) > 0) return true;
  return input.executedToolCalls.some(
    (call) => call && !call.isError && VISIBLE_ARTIFACT_TOOLS.has(String(call.name || '')),
  );
}
