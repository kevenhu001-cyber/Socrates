/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const __wbg_chunkingpolicy_free: (a: number, b: number) => void;
export const __wbg_liveoutputbuffer_free: (a: number, b: number) => void;
export const __wbg_streamcontroller_free: (a: number, b: number) => void;
export const categorize_tool_js: (a: number, b: number) => [number, number];
export const chunkingpolicy_decide: (
  a: number,
  b: number,
  c: number,
  d: bigint,
  e: bigint,
) => [number, number, number];
export const chunkingpolicy_new: () => number;
export const chunkingpolicy_reset: (a: number) => void;
export const group_tool_entries: (a: any) => [number, number, number];
export const is_terminal_phase: (a: number, b: number) => number;
export const liveoutputbuffer_new: (a: number, b: number) => number;
export const liveoutputbuffer_preview: (a: number) => [number, number, number];
export const liveoutputbuffer_push: (a: number, b: number, c: number) => void;
export const parse_tool_result: (a: any) => [number, number, number];
export const phase_from_progress_js: (a: number, b: number) => [number, number];
export const streamcontroller_drain_n: (a: number, b: number) => [number, number, number];
export const streamcontroller_emitted_stable_len: (a: number) => number;
export const streamcontroller_finalize: (a: number, b: bigint) => [number, number, number];
export const streamcontroller_is_idle: (a: number) => number;
export const streamcontroller_new: () => number;
export const streamcontroller_oldest_queued_age_ms: (a: number, b: bigint) => [number, bigint];
export const streamcontroller_pending: (a: number) => [number, number];
export const streamcontroller_push_delta: (
  a: number,
  b: number,
  c: number,
  d: bigint,
) => [number, number, number];
export const streamcontroller_queued_len: (a: number) => number;
export const streamcontroller_reset: (a: number) => void;
export const streamcontroller_step: (a: number) => [number, number, number];
export const summarize_runs: (a: any) => [number, number, number];
export const transition_run: (a: number, b: number, c: number, d: number) => [number, number];
export const truncate_tool_output: (
  a: number,
  b: number,
  c: number,
  d: number,
) => [number, number, number];
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __wbindgen_exn_store: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_start: () => void;
