import {
  displayIntelligentUiValue,
  isSafeIntelligentUiStateKey,
  resolveIntelligentUiValue,
  type IntelligentUiNode,
  type IntelligentUiState,
} from '@socrates/core/intelligentUi';

/**
 * Render-time helpers for intelligent UI surfaces, ported from the legacy
 * renderer (`frontend/src/react/intelligent-ui/renderRuntime.ts`). The node
 * parsers, state defaults and value resolution live in `@socrates/core`, so
 * both clients agree on what a node means; this module only adds the React
 * side: child grouping, bound state and the action vocabulary.
 */

export interface RenderContext {
  state: IntelligentUiState;
  setState: (updater: (previous: IntelligentUiState) => IntelligentUiState) => void;
  /* Local view navigation (for example an unbound selected tab) is not a
     document value, but the renderer still tracks it so model context can
     describe what the user is looking at. */
  viewState: IntelligentUiState;
  setViewState: (key: string, value: unknown) => void;
  children: Map<string, IntelligentUiNode[]>;
  nodesById: ReadonlyMap<string, IntelligentUiNode>;
  tools: ReadonlyArray<unknown>;
  readOnly: boolean;
  preview?: boolean;
  expanded?: boolean;
}

export type UiAction = {
  type?: string;
  key?: string;
  value?: unknown;
  amount?: unknown;
  prompt?: unknown;
  text?: unknown;
  url?: unknown;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function asNumber(value: unknown, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function asText(value: unknown): string {
  return displayIntelligentUiValue(value);
}

export function childMap(
  nodes: ReadonlyArray<IntelligentUiNode>,
): Map<string, IntelligentUiNode[]> {
  const map = new Map<string, IntelligentUiNode[]>();
  for (const node of nodes) {
    if (!node.parent) continue;
    const list = map.get(node.parent) || [];
    list.push(node);
    map.set(node.parent, list);
  }
  return map;
}

export function mergeDefaults(
  previous: IntelligentUiState,
  defaults: IntelligentUiState,
): IntelligentUiState {
  let changed = false;
  const next = { ...previous };
  for (const [key, value] of Object.entries(defaults)) {
    if (!(key in previous)) {
      next[key] = value;
      changed = true;
    }
  }
  return changed ? next : previous;
}

export function resolve(value: unknown, context: RenderContext): unknown {
  return resolveIntelligentUiValue(value, { state: context.state, tools: context.tools });
}

/** `when` is part of the node contract: hidden nodes are absent from the
 *  rendered tree, but their state bindings remain available to siblings. */
export function resolveVisible(node: IntelligentUiNode, context: RenderContext): boolean {
  if (!('when' in node)) return true;
  return Boolean(resolve(node.when, context));
}

export function setBoundValue(context: RenderContext, key: string, value: unknown): void {
  if (!isSafeIntelligentUiStateKey(key)) return;
  context.setState((previous) =>
    previous[key] === value ? previous : { ...previous, [key]: value },
  );
}

/** A `prompt` action hands the text to the composer the same way dictation
 *  does, so the reader can edit before sending. */
export function dispatchPrompt(prompt: string): void {
  const text = prompt.trim();
  if (!text) return;
  document.dispatchEvent(
    new CustomEvent('socrates:compose-prompt', { detail: { prompt: text } }),
  );
}

/** A `follow_up` action sends immediately — the button label already states
 *  the intent, so the click itself is the confirmation, like a suggestion
 *  chip. The chat page owns the composer hand-off and draft preservation. */
export function dispatchFollowUp(text: string): void {
  const prompt = text.trim();
  if (!prompt) return;
  document.dispatchEvent(
    new CustomEvent('socrates:send-prompt', { detail: { prompt } }),
  );
}

export function openSafeUrl(rawUrl: string): void {
  try {
    const url = new URL(rawUrl, window.location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    window.open(url.href, '_blank', 'noopener,noreferrer');
  } catch {
    /* empty-catch: intentional — a model-provided URL that fails to parse is inert by design */
  }
}

export function executeAction(action: UiAction, context: RenderContext): void {
  const type = typeof action.type === 'string' ? action.type : '';
  if (type === 'set' && typeof action.key === 'string') {
    setBoundValue(context, action.key, resolve(action.value, context));
    return;
  }
  if (
    type === 'increment' &&
    typeof action.key === 'string' &&
    isSafeIntelligentUiStateKey(action.key)
  ) {
    const current = asNumber(context.state[action.key], 0);
    setBoundValue(context, action.key, current + asNumber(resolve(action.amount, context), 1));
    return;
  }
  if (type === 'prompt' && !context.readOnly) {
    const prompt = asText(resolve(action.prompt, context));
    if (prompt) dispatchPrompt(prompt);
    return;
  }
  if (type === 'follow_up' && !context.readOnly) {
    const text = asText(resolve(action.text, context));
    if (text) dispatchFollowUp(text);
    return;
  }
  if (type === 'open_url') {
    const url = asText(resolve(action.url, context));
    if (url) openSafeUrl(url);
  }
}
