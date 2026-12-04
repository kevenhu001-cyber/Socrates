import { toolCategory } from '../../render/toolCategory.ts';
import {
  isParagraphStart,
  restoredToolRowAnchorOffset,
  snapToolOffsetOutOfBlock,
  toolRowAnchorOffset,
} from '../../render/streaming.ts';
import { summarizeToolRuns, type ToolRun } from '../../chat/toolRunState.ts';
import { toolRunStateOf } from '../../chat/toolPresentation/toolPresentationState';
import type {
  ToolCallRecord,
  ToolRunState,
  ThinkRange,
  TurnSegment,
} from './toolRunModel.types.ts';

/* ── turn layout ───────────────────────────────────────────────────────── */

/** All think-tag spans in rawText, in order. An unterminated opener runs to EOF. */
export function findThinkRanges(rawText: string): ThinkRange[] {
  const text = String(rawText || '');
  const out: ThinkRange[] = [];
  if (!text.includes('<')) return out;
  const OPEN = '<think>';
  const re = new RegExp(OPEN + '([\\s\\S]*?)(?:<\\/think>|$)', 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ start: m.index, end: m.index + m[0].length, text: m[1] || '' });
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return out;
}

/**
 * A tool call is only splicable when it carries an id, a name, and an offset
 * inside the text. Sessions written before textOffset existed (and truncated
 * saves) legitimately fail this filter, and the caller then renders prose
 * only — the same graceful-degradation contract the stored-html path gives.
 */
export function sortableToolCalls(
  rawText: string,
  toolCalls: ReadonlyArray<ToolCallRecord> | null | undefined,
): ToolCallRecord[] {
  const raw = String(rawText || '');
  const list = Array.isArray(toolCalls) ? (toolCalls as ToolCallRecord[]) : [];
  return list
    .filter(
      (tc) =>
        !!(
          tc &&
          tc.id &&
          tc.name &&
          typeof tc.textOffset === 'number' &&
          tc.textOffset >= 0 &&
          tc.textOffset <= raw.length
        ),
    )
    .slice()
    .sort((a, b) => (a.textOffset as number) - (b.textOffset as number));
}

/**
 * The restored-turn variant of {@link sortableToolCalls}.
 *
 * A live call always carries the offset of the sentence that introduced it.
 * A call persisted before split points were written — or one whose offset
 * no longer fits the saved prose — has none, so the live filter drops it and
 * the tool output disappears from the transcript after a reload. Those calls
 * are anchored at the end of the prose instead: the row is drawn by the
 * declarative renderer, next to the prose it belongs to, instead of being
 * lost and re-created by an imperative card outside React's tree.
 */
export function restoredToolCalls(
  rawText: string,
  toolCalls: ReadonlyArray<ToolCallRecord> | null | undefined,
): ToolCallRecord[] {
  const raw = String(rawText || '');
  const list = Array.isArray(toolCalls) ? (toolCalls as ToolCallRecord[]) : [];
  const out: ToolCallRecord[] = [];
  for (const tc of list) {
    if (!tc || !tc.id || !tc.name) continue;
    const usable =
      typeof tc.textOffset === 'number' && tc.textOffset >= 0 && tc.textOffset <= raw.length;
    const textOffset = usable ? tc.textOffset : raw.length;
    out.push(usable ? tc : { ...tc, textOffset });
  }
  return out.sort((a, b) => (a.textOffset as number) - (b.textOffset as number));
}

/**
 * may a row mount at `offset` right now? A paragraph
 * start is always safe (the block before it is finished — this also covers
 * headings and other unterminated blocks that no sentence test accepts).
 * Otherwise the row must sit behind a real sentence ending (CJK/Latin
 * terminators, or a newline); colons/semicolons do NOT count. The EOF
 * branch mirrors the same lookahead: a trailing '.' counts, "3.14" can't.
 */
export function isRowMountableAt(rawText: string, offset: number): boolean {
  if (isParagraphStart(rawText, offset)) return true;
  return isSentenceCompleteAt(rawText, offset);
}

/**
 * is the prose at `offset` a finished sentence?
 * A tool row may only mount behind a REAL ending (CJK/Latin terminator
 * or newline). Colons/semicolons do not count: "原因有三：" promises a
 * continuation, and a row parked there reads as an interruption.
 */
export function isSentenceCompleteAt(rawText: string, offset: number): boolean {
  const raw = String(rawText || '');
  const off = Math.max(0, Math.min(raw.length, Math.floor(Number(offset) || 0)));
  if (off <= 0) return true;
  if (off >= raw.length) {
    const tail = raw.trimEnd();
    if (!tail) return true;
    const last = tail.charAt(tail.length - 1);
    if (last === '\n' || last === '\r') return true;
    /* Trailing '.' counts (mirrors the write path's (?=\s|$) lookahead);
       a decimal like "3.14" never ends with '.', so this cannot misfire. */
    return /[。！？!?.]/.test(last);
  }
  const before = raw.slice(0, off).trimEnd();
  const next = raw[off] || '';
  if (/\n|\r/u.test(next)) return true;
  return /(?:[。！？!?]|\.)(?:["'”’」』）)\]}]*)$/u.test(before);
}

/**
 * Build the ordered segment list for one assistant turn.
 *
 * Grouping is a *run* rule, not a category rule: consecutive tool calls with
 * nothing but whitespace between them share one activity sequence, and the
 * first piece of real prose breaks the run. That matches how the model
 * actually works — a burst of reads/writes before it has anything to say —
 * while keeping a tool row behind the paragraph that introduced it.
 *
 * `inlineThink` keeps `<think>…</think>` inside the text segments instead of
 * cutting them out. A live turn wants that: the streaming renderer turns an
 * open think tag into the same collapsible "思考中" block the legacy pipeline
 * painted, and only the finalized pass strips scratch work for good.
 *
 * with `deferOpenParagraph` (live turns only), a tool
 * whose paragraph has not finished yet is LEFT OUT of the layout entirely:
 * its data stays in toolCalls[] and the turn status line keeps showing
 * "running", but no row mounts until the paragraph completes. The row then
 * mounts exactly once, at its final position — it never visibly jumps and
 * never lands before the paragraph that triggered it.
 * Finalized turns pass no defer flag, so nothing can starve.
 */
/* ── live layout reuse ──────────────────────────────────────────────────
   During a stream this function runs once per published text frame. The
   full scan is cheap for a short answer and expensive for a long one, and
   the overwhelmingly common case is append-only plain prose with no think
   block and no tool row. Keep the last result so:

   - an identical render (parent re-render, unrelated store commit) returns
     the cached segment list instead of re-scanning the answer;
   - an append to that one text segment only constructs the new segment
     list; it does not re-run `findThinkRanges`, sort empty calls, or slice
     the whole answer again.

   Anything with a tool call, a think tag, or a non-append edit falls back
   to the full builder. The cache is one entry, so it cannot grow with the
   session history. */
interface LiveLayoutCache {
  raw: string;
  calls: ReadonlyArray<ToolCallRecord> | null | undefined;
  inlineThink: boolean;
  defer: boolean;
  restored: boolean;
  textOnly: boolean;
  segments: TurnSegment[];
}

let liveLayoutCache: LiveLayoutCache | null = null;

function isEmptyCalls(calls: ReadonlyArray<ToolCallRecord> | null | undefined): boolean {
  return !calls || calls.length === 0;
}

function sameCalls(
  a: ReadonlyArray<ToolCallRecord> | null | undefined,
  b: ReadonlyArray<ToolCallRecord> | null | undefined,
): boolean {
  return a === b || (isEmptyCalls(a) && isEmptyCalls(b));
}

function layoutOptionsKey(opts?: {
  inlineThink?: boolean;
  deferOpenParagraph?: boolean;
  restoredFromHistory?: boolean;
}) {
  return {
    inlineThink: opts?.inlineThink === true,
    defer: opts?.deferOpenParagraph === true,
    restored: opts?.restoredFromHistory === true,
  };
}

function tryGetCachedLayout(
  raw: string,
  callsInput: ReadonlyArray<ToolCallRecord> | null,
  options: { inlineThink: boolean; defer: boolean; restored: boolean },
): TurnSegment[] | null {
  const cached = liveLayoutCache;
  if (!cached) return null;
  if (
    cached.raw === raw &&
    sameCalls(cached.calls, callsInput) &&
    cached.inlineThink === options.inlineThink &&
    cached.defer === options.defer &&
    cached.restored === options.restored
  ) {
    return cached.segments;
  }
  if (
    cached.textOnly &&
    (!callsInput || callsInput.length === 0) &&
    raw.length > cached.raw.length &&
    raw.startsWith(cached.raw) &&
    raw.indexOf('<', cached.raw.length) === -1
  ) {
    const segments: TurnSegment[] = [{ kind: 'text', start: 0, end: raw.length, text: raw }];
    liveLayoutCache = {
      raw,
      calls: callsInput,
      ...options,
      textOnly: true,
      segments,
    };
    return segments;
  }
  return null;
}

function imageAnchor(
  raw: string,
  start: number,
  think: ThinkRange[],
  live: boolean,
): number | null {
  let cursor = start;
  for (const range of think) {
    if (range.end <= cursor) continue;
    if (raw.slice(cursor, range.start).trim()) break;
    cursor = range.end;
  }
  // Calls that begin before the model writes usually illustrate its first paragraph.
  // Wait for that block rather than mounting a collage which will then jump down.
  if (
    raw
      .slice(0, start)
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim()
  )
    return start;
  const blocks = raw.slice(cursor).matchAll(/([^]*?)(?:\r?\n[ \t]*\r?\n|$)/g);
  for (const block of blocks) {
    const body = block[1].trim();
    if (!body || /^#{1,6}[^\n]*$/.test(body)) continue;
    if (
      body === block[0].trim() &&
      (block.index ?? 0) + block[0].length === raw.length &&
      live &&
      !/\r?\n[ \t]*\r?\n$/.test(block[0])
    )
      return null;
    return cursor + (block.index ?? 0) + block[0].length;
  }
  return live ? null : raw.length;
}

function filterMountableCalls(
  raw: string,
  toolCalls: ReadonlyArray<ToolCallRecord> | null | undefined,
  defer: boolean,
  restored: boolean,
  rowAnchor: (r: string, o: number) => number,
): ToolCallRecord[] {
  const baseCalls = restored
    ? restoredToolCalls(raw, toolCalls)
    : sortableToolCalls(raw, toolCalls);
  return baseCalls.filter((call) => {
    if (!defer) return true;
    // Inline visuals provide progress while the model is paused mid-paragraph.
    // The layout still places the card after the whole prose block.
    if (call.name === 'render_intelligent_ui') return true;
    const persistedOffset = Math.min(call.textOffset as number, raw.length);
    const visual = snapToolOffsetOutOfBlock(raw, rowAnchor(raw, persistedOffset));
    return isRowMountableAt(raw, visual);
  });
}

export function buildTurnLayout(
  rawText: string,
  toolCalls: ReadonlyArray<ToolCallRecord> | null | undefined,
  opts?: { inlineThink?: boolean; deferOpenParagraph?: boolean; restoredFromHistory?: boolean },
): TurnSegment[] {
  const raw = String(rawText || '');
  const callsInput = toolCalls ?? null;
  const options = layoutOptionsKey(opts);
  const cached = tryGetCachedLayout(raw, callsInput, options);
  if (cached) return cached;

  const think = opts?.inlineThink ? [] : findThinkRanges(raw);
  const defer = opts?.deferOpenParagraph === true;
  const restored = opts?.restoredFromHistory === true;
  const rowAnchor = restored && !defer ? restoredToolRowAnchorOffset : toolRowAnchorOffset;
  const calls = filterMountableCalls(raw, toolCalls, defer, restored, rowAnchor);
  const segments: TurnSegment[] = [];

  const pushProse = (start: number, end: number): void => {
    let cursor = start;
    for (const range of think) {
      if (range.end <= cursor || range.start >= end) continue;
      if (range.start > cursor) {
        appendText(segments, raw.slice(cursor, range.start), cursor, range.start);
      }
      if (range.text.trim()) {
        segments.push({ kind: 'think', start: range.start, end: range.end, text: range.text });
      }
      cursor = range.end;
    }
    if (cursor < end) appendText(segments, raw.slice(cursor, end), cursor, end);
  };

  let prev = 0;
  for (const call of calls) {
    const persistedOffset = Math.min(call.textOffset as number, raw.length);
    const imageOffset =
      call.name === 'image_search'
        ? imageAnchor(raw, persistedOffset, think, defer)
        : persistedOffset;
    if (imageOffset == null) continue;
    /* Live/default turns keep paragraph-atomic placement; restored turns use
       the next sentence boundary so one long paragraph cannot strand every
       tool row at EOF. Both paths keep code/table spans atomic, and `prev`
       preserves order when several calls share a sentence. */
    const offset = Math.max(prev, snapToolOffsetOutOfBlock(raw, rowAnchor(raw, imageOffset)));
    pushProse(prev, offset);
    segments.push({ kind: 'tool', call });
    prev = offset;
  }
  pushProse(prev, raw.length);

  const result = foldConsecutiveRuns(segments);
  liveLayoutCache = {
    raw,
    calls: callsInput,
    ...options,
    textOnly: result.length === 1 && result[0].kind === 'text',
    segments: result,
  };
  return result;
}

function appendText(out: TurnSegment[], text: string, start: number, end: number): void {
  if (!text.trim()) return;
  out.push({ kind: 'text', start, end, text });
}

/** Merge adjacent `tool` segments into `group` segments. */
function foldConsecutiveRuns(segments: TurnSegment[]): TurnSegment[] {
  const out: TurnSegment[] = [];
  let run: ToolCallRecord[] = [];

  const flush = (): void => {
    if (!run.length) return;
    const members: ToolCallRecord[] = [];
    const running: ToolCallRecord[] = [];
    for (const call of run) {
      if (toolRunStateOf(call) === 'running') running.push(call);
      else members.push(call);
    }
    const settled = new Set(members.map((m) => toolCategory(m.name)));
    out.push({
      kind: 'group',
      category: settled.size === 1 ? Array.from(settled)[0] : 'mixed',
      calls: run.slice(),
      members,
      running,
      state: groupState(members, running),
    });
    run = [];
  };

  for (const segment of segments) {
    if (segment.kind === 'tool') run.push(segment.call);
    else {
      flush();
      out.push(segment);
    }
  }
  flush();
  return out;
}

/** Legacy aggregate threshold; the React transcript shows each action. */
export function groupShowsHeader(segment: Extract<TurnSegment, { kind: 'group' }>): boolean {
  return segment.members.length >= 2;
}

/**
 * Every call in a group whose non-text outputs (charts, saved files) must stay
 * visible independently of per-call details. Row order and output order come
 * from this one list so the two can never disagree.
 */
export function groupOutputCalls(
  segment: Extract<TurnSegment, { kind: 'group' }>,
): ToolCallRecord[] {
  return segment.calls || segment.members.concat(segment.running);
}

/* Sorted-key serialization: the same spec can arrive as two distinct objects
 * (the streamed arguments and the normalized result), and key order is not
 * guaranteed to match, so JSON.stringify alone would report a change. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + stableStringify(record[key]))
        .join(',') +
      '}'
    );
  }
  const encoded = JSON.stringify(value);
  return encoded === undefined ? 'null' : encoded;
}

/**
 * A content-stable identity for a visualization spec.
 *
 * `ToolRunAttachments` keys its mount effect on this instead of the spec
 * object: the live runtime replaces `call.input` with the normalized result
 * spec when the tool finishes, so an identity-based dependency remounted a
 * byte-identical chart on every settle. Content equality keeps one mount per
 * output while still remounting when the spec really changes.
 */
export function visualizationSpecKey(spec: unknown): string {
  if (!spec || typeof spec !== 'object') return '';
  try {
    return stableStringify(spec);
  } catch (_) {
    return '';
  }
}

function groupState(members: ToolCallRecord[], running: ToolCallRecord[]): ToolRunState {
  if (running.length) return 'running';
  const runs: ToolRun[] = members.map((m) => ({
    id: m.id,
    tool: m.name,
    phase: memberPhase(m),
    startedAt: 0,
  }));
  const summary = summarizeToolRuns(runs);
  if (summary.failed > 0 || summary.timed_out > 0) return 'error';
  if (summary.cancelled > 0 && summary.succeeded === 0) return 'stopped';
  return 'done';
}

function memberPhase(call: ToolCallRecord): string {
  const state = toolRunStateOf(call);
  if (state === 'error') return 'failed';
  if (state === 'stopped') return 'cancelled';
  if (state === 'running') return 'running';
  return 'succeeded';
}
