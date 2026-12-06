/**
 * Cross-turn health memory for tool calls.
 *
 * The per-turn policy already withdraws a tool after a few consecutive
 * failures, but that memory dies with the turn: the next question from the same
 * user starts at zero and re-runs every failing call, three rounds at a time. A
 * connector whose OAuth grant expired therefore costs the same wasted rounds on
 * every turn for as long as the user keeps asking.
 *
 * This store keeps the one fact the next turn needs — this user's calls to this
 * tool failed recently and often enough that retrying is unlikely to work — and
 * the caller hides those tools from the registry. The entry expires on its own,
 * so a recovered upstream becomes callable again without an operator action.
 *
 * Scope is per user and per tool. It is deliberately NOT per session: a broken
 * connection is broken for every conversation the user opens. It is in-process
 * memory, so a restart forgets it and a multi-process deployment keeps one view
 * per process; both are acceptable for a window measured in minutes, and neither
 * is worth a table.
 *
 * Operator knobs: `CHAT_TOOL_CIRCUIT=0` disables the breaker,
 * `CHAT_TOOL_CIRCUIT_THRESHOLD` sets the failure count (1-10, default 3) and
 * `CHAT_TOOL_CIRCUIT_TTL_MS` the window (1 min - 1 h, default 10 min).
 */

const DEFAULT_THRESHOLD = 3;
const DEFAULT_TTL_MS = 10 * 60_000;
const DEFAULT_MAX_ENTRIES = 2048;

/**
 * Codes that describe the model's call rather than the tool behind it.
 *
 * Only a broken tool may be withdrawn across turns. A model that keeps
 * mis-shaping arguments, naming a tool that does not exist, or asking for a
 * deferred tool before reading its spec is a prompt problem, and hiding a
 * healthy tool would turn one bad call into a missing capability. The list is a
 * denylist on purpose: an unrecognised code counts as a real failure, because
 * the entry expires on its own and a needless retry is cheaper than a tool that
 * silently disappears.
 */
const CALLER_FAULT_CODES: ReadonlySet<string> = new Set([
  'invalid_tool_arguments',
  'invalid_query',
  'ui_contract_invalid',
  /* A page offset that does not exist, or an illustration request the code
     interpreter refuses to draw: both describe what was asked for. */
  'result_page_unavailable',
  'illustration_not_supported',
  'unknown_tool',
  'tool_not_available',
  'tool_not_declared',
  'duplicate_tool_call',
  'tool_budget_exhausted',
  'tool_time_budget_exhausted',
  'tool_cancelled',
  'daily_execution_limit_reached',
]);

/** True when the code says the tool failed, not the call that reached it. */
export function isToolHealthFailure(code: string): boolean {
  const normalized = String(code || '')
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  /* Every `arguments_*` code describes the text the model emitted: unparseable,
     over the size cap, off-schema, or cut off by the output limit. Matching the
     family rather than listing members keeps a new argument code from turning a
     model mistake into a missing capability. */
  if (normalized.startsWith('arguments_')) return false;
  return !CALLER_FAULT_CODES.has(normalized);
}

export interface ToolHealthStore {
  /** Record one executed or rejected call. `ok` clears the entry. */
  note(userId: string | undefined, tool: string, ok: boolean, reason: string): void;
  /** Tools this user should not be offered right now, sorted for stable prompts. */
  unavailable(userId: string | undefined): string[];
}

export interface ToolHealthOptions {
  threshold?: number;
  ttlMs?: number;
  maxEntries?: number;
  /** Injectable clock for tests. */
  now?: () => number;
  /** Set by `CHAT_TOOL_CIRCUIT=0`; a disabled store records nothing. */
  disabled?: boolean;
}

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

interface FailureEntry {
  failures: number;
  lastFailureAt: number;
}

export function createToolHealthStore(options: ToolHealthOptions = {}): ToolHealthStore {
  const disabled = options.disabled ?? process.env.CHAT_TOOL_CIRCUIT === '0';
  const threshold =
    options.threshold ?? envInt('CHAT_TOOL_CIRCUIT_THRESHOLD', DEFAULT_THRESHOLD, 1, 10);
  const ttlMs =
    options.ttlMs ?? envInt('CHAT_TOOL_CIRCUIT_TTL_MS', DEFAULT_TTL_MS, 60_000, 3_600_000);
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, FailureEntry>();

  /* Tool names may contain a colon, so the key separator must not. */
  const keyFor = (userId: string, tool: string) => `${userId}\u0000${tool}`;

  return {
    note(userId, tool, ok, reason) {
      if (disabled || !userId || !tool) return;
      const key = keyFor(userId, tool);
      if (ok) {
        entries.delete(key);
        return;
      }
      if (!isToolHealthFailure(reason)) return;
      const at = now();
      const previous = entries.get(key);
      /* A failure outside the window starts a new count rather than continuing
         a streak nobody would act on. */
      const failures = previous && at - previous.lastFailureAt <= ttlMs ? previous.failures + 1 : 1;
      /* Re-insert so Map order stays "least recently failed first" and the
         eviction below drops the stalest entry rather than an active one. */
      entries.delete(key);
      entries.set(key, { failures, lastFailureAt: at });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
    },

    unavailable(userId) {
      if (disabled || !userId) return [];
      const prefix = keyFor(userId, '');
      const cutoff = now() - ttlMs;
      const names: string[] = [];
      for (const [key, entry] of entries) {
        if (!key.startsWith(prefix)) continue;
        if (entry.failures < threshold || entry.lastFailureAt < cutoff) continue;
        names.push(key.slice(prefix.length));
      }
      return names.sort();
    },
  };
}

const store = createToolHealthStore();

/** Note one tool outcome for the current user; a success clears its history. */
export function noteToolOutcome(
  userId: string | undefined,
  tool: string,
  ok: boolean,
  reason: string,
): void {
  store.note(userId, tool, ok, reason);
}

/** Tools this user should not be offered this turn after recent failures. */
export function recentlyUnavailableTools(userId: string | undefined): string[] {
  return store.unavailable(userId);
}
