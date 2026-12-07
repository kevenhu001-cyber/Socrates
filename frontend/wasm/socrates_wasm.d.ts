/* tslint:disable */
/* eslint-disable */

export class ChunkingPolicy {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Returns `{ mode, enteredCatchUp, drainPlan }` where `drainPlan` is
   * `"single"` or `{ batch: n }`.
   */
  decide(queued_lines: number, oldest_age_ms: bigint | null | undefined, now_ms: bigint): any;
  constructor();
  reset(): void;
}

export class LiveOutputBuffer {
  free(): void;
  [Symbol.dispose](): void;
  constructor(max_lines: number, max_bytes: number);
  /**
   * Returns the bounded preview `{ head, tail, pending, omittedLines,
   * omittedBytes, totalBytes, totalLines }`.
   */
  preview(): any;
  /**
   * Appends a chunk (chunk boundaries may split lines).
   */
  push(chunk: string): void;
}

export class StreamController {
  free(): void;
  [Symbol.dispose](): void;
  /**
   * Drains up to `max_lines` stable lines (JS array of strings).
   */
  drain_n(max_lines: number): any;
  emitted_stable_len(): number;
  /**
   * Commits the pending tail as a final line.
   */
  finalize(now_ms: bigint): any;
  is_idle(): boolean;
  constructor();
  /**
   * Age (ms) of the oldest queued line, or `null` when the queue is empty.
   */
  oldest_queued_age_ms(now_ms: bigint): bigint | undefined;
  /**
   * The current mutable tail (partial line).
   */
  pending(): string;
  /**
   * Appends a delta; returns `{ committedLines, pending, hasSeenDelta }`.
   * `now_ms` stamps enqueued lines for age-based pacing decisions.
   */
  push_delta(delta: string, now_ms: bigint): any;
  queued_len(): number;
  reset(): void;
  /**
   * Drains exactly one stable line.
   */
  step(): any;
}

/**
 * Classifies a tool name into a display category ('search', 'code', …).
 * Used by the frontend to decide whether consecutive live tool rows
 * belong to the same display group.
 */
export function categorize_tool_js(name: string): string;

/**
 * Collapses consecutive same-category tool entries into display groups.
 * Returns `[{ category, entries: [{ id, name }] }]`.
 */
export function group_tool_entries(entries: any): any;

export function is_terminal_phase(phase: string): boolean;

/**
 * Validates/normalizes a `tool_result` frame object against the wire
 * contract and returns the normalized object (unknown keys are dropped).
 */
export function parse_tool_result(obj: any): any;

export function phase_from_progress_js(progress_phase?: string | null): string;

/**
 * `runs` is a JS array of run objects or nulls (null entries are skipped,
 * matching the frontend). Returns a `ToolRunSummary` object.
 */
export function summarize_runs(runs: any): any;

/**
 * First-terminal-wins transition; unknown phases pass through untouched.
 */
export function transition_run(current_phase: string, next_phase: string): string;

/**
 * Line-aware head/tail truncation. Returns `{ lines, omittedLines }`.
 */
export function truncate_tool_output(text: string, head: number, tail: number): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_chunkingpolicy_free: (a: number, b: number) => void;
  readonly __wbg_liveoutputbuffer_free: (a: number, b: number) => void;
  readonly __wbg_streamcontroller_free: (a: number, b: number) => void;
  readonly categorize_tool_js: (a: number, b: number) => [number, number];
  readonly chunkingpolicy_decide: (
    a: number,
    b: number,
    c: number,
    d: bigint,
    e: bigint,
  ) => [number, number, number];
  readonly chunkingpolicy_new: () => number;
  readonly chunkingpolicy_reset: (a: number) => void;
  readonly group_tool_entries: (a: any) => [number, number, number];
  readonly is_terminal_phase: (a: number, b: number) => number;
  readonly liveoutputbuffer_new: (a: number, b: number) => number;
  readonly liveoutputbuffer_preview: (a: number) => [number, number, number];
  readonly liveoutputbuffer_push: (a: number, b: number, c: number) => void;
  readonly parse_tool_result: (a: any) => [number, number, number];
  readonly phase_from_progress_js: (a: number, b: number) => [number, number];
  readonly streamcontroller_drain_n: (a: number, b: number) => [number, number, number];
  readonly streamcontroller_emitted_stable_len: (a: number) => number;
  readonly streamcontroller_finalize: (a: number, b: bigint) => [number, number, number];
  readonly streamcontroller_is_idle: (a: number) => number;
  readonly streamcontroller_new: () => number;
  readonly streamcontroller_oldest_queued_age_ms: (a: number, b: bigint) => [number, bigint];
  readonly streamcontroller_pending: (a: number) => [number, number];
  readonly streamcontroller_push_delta: (
    a: number,
    b: number,
    c: number,
    d: bigint,
  ) => [number, number, number];
  readonly streamcontroller_queued_len: (a: number) => number;
  readonly streamcontroller_reset: (a: number) => void;
  readonly streamcontroller_step: (a: number) => [number, number, number];
  readonly summarize_runs: (a: any) => [number, number, number];
  readonly transition_run: (a: number, b: number, c: number, d: number) => [number, number];
  readonly truncate_tool_output: (
    a: number,
    b: number,
    c: number,
    d: number,
  ) => [number, number, number];
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_externrefs: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init(
  module_or_path?:
    { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>,
): Promise<InitOutput>;
