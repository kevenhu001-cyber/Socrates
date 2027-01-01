import { asArray } from './intelligentUiNormalize.js';
import { normalizeIntelligentUiControl } from './intelligentUiControls.js';
import { normalizeLearningUiNode } from './learningUi.js';
import { validateIntelligentUi } from './intelligentUiValidation.js';
import { serializedDocumentBlocks, serializedUiBlocks } from './serializedUi';

export const INTELLIGENT_UI_FENCE = 'socrates-ui';

const MAX_NODES = 80;
const MAX_ID_LENGTH = 80;
const MAX_EXTERNAL_URL_LENGTH = 2048;
const SAFE_ID = /^[A-Za-z0-9._:-]+$/;
const BLOCK_START = /^```(socrates-ui|sui)[ \t]*\r?$/gm;
const BLOCK_END = /^```[ \t]*\r?$/gm;
const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export type IntelligentUiNodeType =
  | 'panel'
  | 'stack'
  | 'grid'
  | 'text'
  | 'metric'
  | 'progress'
  | 'divider'
  | 'callout'
  | 'slider'
  | 'choice'
  | 'toggle'
  | 'button'
  | 'table'
  | 'chart'
  | 'tabs'
  | 'entity'
  | 'image'
  | 'image-gallery'
  | 'accordion'
  | 'steps'
  | 'badge'
  | 'demonstration'
  | 'physics'
  | 'learning'
  | 'visualization'
  | 'ui-program';

const NODE_TYPES = new Set<IntelligentUiNodeType>([
  'panel',
  'stack',
  'grid',
  'text',
  'metric',
  'progress',
  'divider',
  'callout',
  'slider',
  'choice',
  'toggle',
  'button',
  'table',
  'chart',
  'tabs',
  'entity',
  'image',
  'image-gallery',
  'accordion',
  'steps',
  'badge',
  'demonstration',
  'physics',
  'learning',
  'visualization',
  'ui-program',
]);

export type IntelligentUiState = Record<string, unknown>;

export type IntelligentUiTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
export type IntelligentUiTrend = 'up' | 'down' | 'flat';

const NODE_TONES: ReadonlySet<string> = new Set([
  'neutral',
  'info',
  'success',
  'warning',
  'danger',
]);
const NODE_TRENDS: ReadonlySet<string> = new Set(['up', 'down', 'flat']);

/**
 * Semantic emphasis for callouts and progress bars. Model output is untrusted,
 * so unknown tones fall back to neutral instead of leaking a raw attribute.
 */
export function normalizeIntelligentUiTone(value: unknown): IntelligentUiTone {
  const tone = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return NODE_TONES.has(tone) ? (tone as IntelligentUiTone) : 'neutral';
}

/** Metric direction; omitted trends are inferred from the rendered delta. */
export function normalizeIntelligentUiTrend(value: unknown): IntelligentUiTrend | null {
  const trend = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return NODE_TRENDS.has(trend) ? (trend as IntelligentUiTrend) : null;
}

/**
 * Field names are documented so the renderer and tool schema agree, while
 * values stay `unknown`: every one is model-provided and resolved through the
 * declarative expression layer before use.
 */
export interface IntelligentUiNode {
  id: string;
  type: IntelligentUiNodeType;
  parent?: string;
  state?: IntelligentUiState;
  source?: unknown;
  title?: unknown;
  subtitle?: unknown;
  description?: unknown;
  text?: unknown;
  label?: unknown;
  value?: unknown;
  prefix?: unknown;
  suffix?: unknown;
  displayValue?: unknown;
  bind?: unknown;
  min?: unknown;
  max?: unknown;
  step?: unknown;
  when?: unknown;
  columns?: unknown;
  rows?: unknown;
  kind?: unknown;
  points?: unknown;
  template?: unknown;
  payload?: unknown;
  accessibilitySummary?: unknown;
  options?: unknown;
  tabs?: unknown;
  tab?: unknown;
  fields?: unknown;
  image?: unknown;
  imageAlt?: unknown;
  images?: unknown;
  actionLabel?: unknown;
  primary?: unknown;
  action?: unknown;
  tone?: unknown;
  trend?: unknown;
  delta?: unknown;
  highlight?: unknown;
  checked?: unknown;
  caption?: unknown;
  src?: unknown;
  url?: unknown;
  query?: unknown;
  items?: unknown;
  current?: unknown;
  badge?: unknown;
  fit?: unknown;
  aspectRatio?: unknown;
  [key: string]: unknown;
}

export interface IntelligentUiBlockSegment {
  kind: 'ui';
  source: string;
  start: number;
  end: number;
  open: boolean;
}

export interface IntelligentUiTextSegment {
  kind: 'text';
  text: string;
  start: number;
  end: number;
}

export type IntelligentUiSegment = IntelligentUiBlockSegment | IntelligentUiTextSegment;

export interface IntelligentUiValueContext {
  state: IntelligentUiState;
  tools?: ReadonlyArray<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isSafeIntelligentUiStateKey(value: string): boolean {
  return (
    Boolean(value) &&
    value.length <= MAX_ID_LENGTH &&
    SAFE_ID.test(value) &&
    !FORBIDDEN_PATH_KEYS.has(value)
  );
}

/**
 * Accept only absolute HTTP(S) image URLs or local media proxy endpoints.
 * Credentials, data/blob/javascript schemes, and overlong model-provided
 * URLs are rejected before reaching DOM.
 */
export function normalizeIntelligentUiImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw || raw.length > MAX_EXTERNAL_URL_LENGTH) return null;
  if (raw.startsWith('/api/v2/intelligent-ui/') || raw.startsWith('/api/intelligent-ui/')) {
    return raw;
  }
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password)
      return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Stable numeric domain for native charts, always including a zero baseline. */
export function intelligentUiChartDomain(values: ReadonlyArray<unknown>): [number, number] {
  let min = 0;
  let max = 0;
  let hasFinite = false;
  for (const value of values) {
    const number = finiteNumber(value);
    if (number == null) continue;
    hasFinite = true;
    min = Math.min(min, number);
    max = Math.max(max, number);
  }
  if (!hasFinite || min === max) return [0, 1];
  return [min, max];
}

function normalizeNode(input: unknown): IntelligentUiNode | null {
  const value = normalizeLearningUiNode(normalizeIntelligentUiControl(input));
  if (!isRecord(value)) return null;
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  const type = typeof value.type === 'string' ? (value.type.trim() as IntelligentUiNodeType) : null;
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID.test(id) || !type || !NODE_TYPES.has(type))
    return null;
  const parent = typeof value.parent === 'string' ? value.parent.trim() : '';
  const state = isRecord(value.state) ? value.state : undefined;
  const node: IntelligentUiNode = {
    ...value,
    id,
    type,
    parent: parent && SAFE_ID.test(parent) ? parent.slice(0, MAX_ID_LENGTH) : undefined,
    state,
  };
  if (type === 'visualization') {
    if (typeof value.template !== 'string') {
      if (typeof value.kind === 'string') node.template = value.kind.trim();
      else if (typeof value.chartType === 'string') node.template = value.chartType.trim();
    }
    if (value.payload === undefined && isRecord(value.data)) {
      node.payload = value.data;
    }
    if (typeof value.accessibilitySummary !== 'string') {
      if (typeof value.accessibility_summary === 'string')
        node.accessibilitySummary = value.accessibility_summary;
      else if (typeof value.summary === 'string') node.accessibilitySummary = value.summary;
    }
  }
  return node;
}

/**
 * Parse the JSONL payload used by Socrates Intelligent UI.
 *
 * Each complete non-empty line is one independent node. This is deliberate:
 * while the model is streaming, already-complete lines can render immediately
 * and the trailing half-written JSON object is simply deferred until the next
 * token batch. Program source is opaque here and only runs in a client isolate.
 */
export function parseIntelligentUiRecords(source: string): IntelligentUiNode[] {
  // Canonical JSONL remains incremental. Complete JSON nodes/documents also
  // support pretty printing and recovered versioned tool output.
  try {
    const value: unknown = JSON.parse(source);
    if (isRecord(value) && value.version === 1 && Array.isArray(value.nodes)) {
      const validation = validateIntelligentUi(value);
      // A broken learning card from history keeps its own fallback and healthy siblings.
      // Unsafe/oversized documents still fail closed before any node is recovered.
      if (validation.ok || validation.kind === 'learning' || validation.kind === 'control') {
        return value.nodes
          .map(normalizeNode)
          .filter((node): node is IntelligentUiNode => node !== null);
      }
    }
    const node = normalizeNode(value);
    if (node) return [node];
  } catch {
    /* empty-catch: intentional — JSONL or an incomplete streaming tail; complete lines parse below */
  }
  const nodes: IntelligentUiNode[] = [];
  const seen = new Set<string>();
  const lines = String(source || '').split(/\r?\n/);

  for (const line of lines) {
    if (nodes.length >= MAX_NODES) break;
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const node = normalizeNode(JSON.parse(trimmed));
      if (!node || seen.has(node.id)) continue;
      seen.add(node.id);
      nodes.push(node);
    } catch {
      /* empty-catch: intentional — a malformed or incomplete stream line is retried on the next render */
    }
  }
  return nodes;
}

function nextFenceEnd(text: string, from: number): RegExpExecArray | null {
  BLOCK_END.lastIndex = from;
  return BLOCK_END.exec(text);
}

/** Split public prose from native Intelligent UI fences without touching tool offsets. */
function splitFencedUiText(text: string): IntelligentUiSegment[] {
  const source = String(text || '');
  const segments: IntelligentUiSegment[] = [];
  let cursor = 0;
  BLOCK_START.lastIndex = 0;

  for (;;) {
    const startMatch = BLOCK_START.exec(source);
    if (!startMatch) break;
    const fenceStart = startMatch.index;
    if (fenceStart > cursor) {
      segments.push({
        kind: 'text',
        text: source.slice(cursor, fenceStart),
        start: cursor,
        end: fenceStart,
      });
    }

    let bodyStart = BLOCK_START.lastIndex;
    if (source[bodyStart] === '\n') bodyStart += 1;
    const endMatch = nextFenceEnd(source, bodyStart);
    if (!endMatch) {
      segments.push({
        kind: 'ui',
          source: source.slice(bodyStart),
        start: fenceStart,
        end: source.length,
        open: true,
      });
      cursor = source.length;
      BLOCK_START.lastIndex = source.length;
      break;
    }

    const bodyEnd = endMatch.index;
    segments.push({
      kind: 'ui',
      source: source.slice(bodyStart, bodyEnd),
      start: fenceStart,
      end: BLOCK_END.lastIndex,
      open: false,
    });
    cursor = BLOCK_END.lastIndex;
    if (source[cursor] === '\n') cursor += 1;
    BLOCK_START.lastIndex = cursor;
  }

  if (cursor < source.length) {
    segments.push({ kind: 'text', text: source.slice(cursor), start: cursor, end: source.length });
  }
  if (!segments.length && source) {
    segments.push({ kind: 'text', text: source, start: 0, end: source.length });
  }
  return segments;
}

/** Recover serialized display calls alongside canonical fences. Keep raw offsets
 * for citations and interleaved tools, including prose following a recovered UI. */
export function splitIntelligentUiText(text: string): IntelligentUiSegment[] {
  const source = String(text || '');
  const serialized = serializedUiBlocks(source);
  const blocks = [
    ...serialized,
    ...serializedDocumentBlocks(source).filter(
      (block) => !serialized.some((call) => block.start < call.end && block.end > call.start),
    ),
  ].sort((a, b) => a.start - b.start);
  if (!blocks.length) return splitFencedUiText(source);
  const segments: IntelligentUiSegment[] = [];
  let cursor = 0;
  const appendProse = (end: number) => {
    if (end <= cursor) return;
    for (const segment of splitFencedUiText(source.slice(cursor, end))) {
      segments.push({ ...segment, start: cursor + segment.start, end: cursor + segment.end });
    }
  };
  for (const block of blocks) {
    appendProse(block.start);
    segments.push({ kind: 'ui', ...block });
    cursor = block.end;
  }
  appendProse(source.length);
  return segments;
}

export function stripIntelligentUiBlocks(text: string): string {
  return splitIntelligentUiText(text)
    .filter((segment): segment is IntelligentUiTextSegment => segment.kind === 'text')
    .map((segment) => segment.text)
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export { initialStateForNodes } from './intelligentUiNormalize.js';

function readPath(root: unknown, path: string): unknown {
  if (!path) return root;
  let current = root;
  for (const rawPart of path.split('.')) {
    if (FORBIDDEN_PATH_KEYS.has(rawPart)) return undefined;
    if (Array.isArray(current)) {
      const index = Number(rawPart);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!isRecord(current) || !(rawPart in current)) return undefined;
    current = current[rawPart];
  }
  return current;
}

function finiteNumber(value: unknown): number | null {
  // Missing measurements are not numeric operands. Retain nonblank numeric
  // strings, but never coerce null, booleans or objects into a measurement.
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function toolValue(ref: Record<string, unknown>, tools: ReadonlyArray<unknown>): unknown {
  const records = tools.filter(isRecord);
  const selector = ref.tool;
  let tool: Record<string, unknown> | undefined;
  if (typeof selector === 'number' && Number.isInteger(selector) && selector >= 0)
    tool = records[selector];
  if (typeof selector === 'string') tool = records.find((entry) => entry.id === selector);
  if (!tool) return undefined;
  return readPath(tool, typeof ref.path === 'string' ? ref.path : '');
}

function resolveArgs(
  value: Record<string, unknown>,
  context: IntelligentUiValueContext,
): unknown[] {
  /* Models emit expression arguments as either a plain array or the
     `{ item: [...] }` wrapper the normalizer already unwraps for nodes.
     Accepting only the array form silently blanked every computed value
     (`round(div(add(warmth, …), 3))` rendered as an empty cell). */
  const args = asArray(value.args);
  return Array.isArray(args) ? args.map((arg) => resolveIntelligentUiValue(arg, context)) : [];
}

function finiteResult(value: number): number | undefined {
  return Number.isFinite(value) ? value : undefined;
}

function numericPair(args: unknown[]): [number, number] | null {
  const left = finiteNumber(args[0]);
  const right = finiteNumber(args[1]);
  return left == null || right == null ? null : [left, right];
}

/** Evaluate the small declarative expression language. Never executes model code. */
export function resolveIntelligentUiValue(
  value: unknown,
  context: IntelligentUiValueContext,
): unknown {
  if (!isRecord(value)) {
    if (Array.isArray(value)) return value.map((item) => resolveIntelligentUiValue(item, context));
    /* A whole-string "{key}" / "{state:key}" placeholder is the string form
       of a state reference — the model writes it in metric and badge values
       because the contract shorthands the object form the same way. Only an
       exact match resolves: prose and LaTeX (\\frac{a}{b}) never match the
       whole string, and unknown keys keep their literal braces. */
    if (typeof value === 'string') {
      const placeholder = /^\{(state:)?([A-Za-z0-9._]+)\}$/.exec(value);
      if (placeholder && Object.hasOwn(context.state, placeholder[2]))
        return context.state[placeholder[2]];
    }
    return value;
  }

  if (typeof value.state === 'string' && Object.keys(value).length <= 2) {
    return isSafeIntelligentUiStateKey(value.state) ? context.state[value.state] : undefined;
  }
  if ('tool' in value && context.tools) return toolValue(value, context.tools);
  if (typeof value.op !== 'string') return value;

  const args = resolveArgs(value, context);
  const pair = numericPair(args);
  switch (value.op) {
    case 'add':
    case 'mul':
    case 'min':
    case 'max': {
      const numbers = args.map(finiteNumber);
      if (!numbers.every((number): number is number => number !== null)) return undefined;
      if (value.op === 'add') return finiteResult(numbers.reduce((sum, number) => sum + number, 0));
      if (value.op === 'mul')
        return finiteResult(numbers.reduce((product, number) => product * number, 1));
      return finiteResult(value.op === 'min' ? Math.min(...numbers) : Math.max(...numbers));
    }
    case 'sub':
      return pair ? finiteResult(pair[0] - pair[1]) : undefined;
    case 'div':
      return pair && pair[1] !== 0 ? finiteResult(pair[0] / pair[1]) : undefined;
    case 'round': {
      const number = finiteNumber(args[0]);
      return number == null ? undefined : Math.round(number);
    }
    case 'sqrt': {
      const number = finiteNumber(args[0]);
      return number == null || number < 0 ? undefined : Math.sqrt(number);
    }
    case 'pow': {
      const base = finiteNumber(args[0]);
      const exponent = finiteNumber(args[1]);
      return base == null || exponent == null ? undefined : finiteResult(Math.pow(base, exponent));
    }
    case 'abs': {
      const number = finiteNumber(args[0]);
      return number == null ? undefined : Math.abs(number);
    }
    case 'floor': {
      const number = finiteNumber(args[0]);
      return number == null ? undefined : Math.floor(number);
    }
    case 'ceil': {
      const number = finiteNumber(args[0]);
      return number == null ? undefined : Math.ceil(number);
    }
    case 'eq':
      return args[0] === args[1];
    case 'neq':
      return args[0] !== args[1];
    case 'gt':
      return pair ? pair[0] > pair[1] : false;
    case 'gte':
      return pair ? pair[0] >= pair[1] : false;
    case 'lt':
      return pair ? pair[0] < pair[1] : false;
    case 'lte':
      return pair ? pair[0] <= pair[1] : false;
    case 'and':
      return args.every(Boolean);
    case 'or':
      return args.some(Boolean);
    case 'not':
      return !args[0];
    case 'if':
      return args[0] ? args[1] : args[2];
    case 'concat':
      return args.map((item) => (item == null ? '' : String(item))).join('');
    default:
      return undefined;
  }
}

export function displayIntelligentUiValue(value: unknown, numericFormat: 'compact' | 'exact' = 'compact'): string {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (numericFormat === 'exact' || Number.isInteger(value)) return String(value);
    const rounded = Math.round(value * 100) / 100;
    // A compact readout must never turn a real nonzero measurement into zero.
    return String(rounded === 0 && value !== 0 ? value : rounded);
  }
  if (typeof value === 'string') return value;
  return '';
}
