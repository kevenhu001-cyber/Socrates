/* Streaming-render helpers shared by the regular chat and agent paths.
 *
 * The renderer intentionally updates at a perceptual cadence instead of once
 * per network chunk. Fast models can deliver dozens of tiny deltas in a frame;
 * coalescing them keeps input, scrolling, and code-block painting responsive.
 */
import {
  markdownCodeRanges,
  SCAFFOLD_TAGS as LEARNING_SCAFFOLD_TAGS,
} from '@socrates/ui/learn-split';

/* Streaming-render cadence. Tuned against a measured paint-interval harness:
 * a continuous ~3.7k chars/s supply revealed settled blocks (cached) but the
 * old length-keyed tiers painted 270-char chunks at 8-12 fps for long answers
 * while the main thread stayed idle (zero long tasks). Coalescing still
 * protects input/scroll on a real burst, but the light tail — which is all
 * that is reparsed per commit — can paint at ~30 fps. Only very long answers
 * keep a guard band, so the floor is ~20 fps rather than a hard 8 fps. */
export function getStreamRenderInterval(textLength: number | null | undefined): number {
  const len = Math.max(0, Number(textLength) || 0);
  if (len < 32000) return 33; /* ~30 fps */
  return 50; /* very long answer: ~20 fps guard */
}

/* PERF: counts non-overlapping occurrences without allocating. The previous
   form, `s.split(tok).length - 1`, allocated an array of every piece purely
   to read its length — and this runs over the WHOLE accumulated response on
   every render frame, so the garbage scaled with the answer. */
function countOccurrences(s: string, needle: string): number {
  let n = 0;
  let i = s.indexOf(needle);
  while (i !== -1) {
    n += 1;
    i = s.indexOf(needle, i + needle.length);
  }
  return n;
}

/* Tutor scaffold bodies commonly contain blank lines. Do not promote a
   prefix containing an open <example>/<quiz>/... tag into the settled DOM,
   otherwise the remaining fields render outside the card and the next
   frame appears to duplicate or relocate the scaffold. A small stack is
   enough here because these tags are XML-like and the live renderer can
   safely keep the whole open block in its tail. Hoisted to module scope:
   this set was previously rebuilt on every streaming frame. */
const STREAM_GUARDED_TAGS = new Set<string>([
  ...LEARNING_SCAFFOLD_TAGS,
  'think',
  'q',
  'o',
  'title',
  'problem',
  'solution',
  'hint',
  'front',
  'back',
  'statement',
  'body',
  'term',
  'correct',
]);

function hasUnmatchedGuardedTags(source: string): boolean {
  const codeRanges = markdownCodeRanges(source);
  let codeIndex = 0;
  const stack: string[] = [];
  const tagRe = /<\/?([a-z][\w-]*)(?:\s[^>]*)?\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(source)) !== null) {
    while (codeIndex < codeRanges.length && codeRanges[codeIndex].end <= match.index)
      codeIndex += 1;
    const codeRange = codeRanges[codeIndex];
    if (codeRange && codeRange.start < tagRe.lastIndex && codeRange.end > match.index) continue;
    const tag = match[1].toLowerCase();
    if (!STREAM_GUARDED_TAGS.has(tag)) continue;
    const raw = match[0];
    if (raw.charAt(1) === '/') {
      if (stack.pop() !== tag) return true;
    } else if (!/\/\s*>$/.test(raw)) {
      stack.push(tag);
    }
  }
  return stack.length > 0;
}

export function isStableMarkdownPrefix(text: string): boolean {
  const s = String(text || '');
  if (countOccurrences(s, '```') % 2 !== 0) return false;
  if (countOccurrences(s, '~~~') % 2 !== 0) return false;
  if (countOccurrences(s, '$$') % 2 !== 0) return false;
  if (countOccurrences(s, '\\[') !== countOccurrences(s, '\\]')) return false;
  if (countOccurrences(s, '\\(') !== countOccurrences(s, '\\)')) return false;
  /* No '<' means no <think> and no scaffold tags, so the remaining checks
     cannot fail. Skips the tag scan for ordinary prose, the common case. */
  if (s.indexOf('<') === -1) return true;
  return !hasUnmatchedGuardedTags(s);
}

export interface StreamingSplit {
  prefix: string;
  tail: string;
}

/**
 * a tool row must never land in the middle of a
 * fenced code block, a math block, or a Markdown table row. Those spans
 * are atomic to the reader: splitting them breaks highlighting AND reads
 * as "the tool interrupted the AI mid-sentence". Offsets inside such a
 * span snap FORWARD to the end of the enclosing block (never backward —
 * already-painted text must not move).
 *
 * Shared by the write path (the raw fire position, already paragraph-
 * aware via toolRowAnchorOffset) and the read path (react/tool-run
 * buildTurnLayout) so both agree on the final position.
 */
/* PERF — buildTurnLayout runs snapToolOffsetOutOfBlock once per tool call
   on every committed frame, and every call used to rebuild the line table
   for the entire accumulated text. Within one layout pass all callers read
   the same `rawText` reference, so the last-computed table is reused; on a
   miss the string compare short-circuits on length for append-only growth. */
let _lineTableCache: { text: string; starts: number[]; ends: number[] } | null = null;

function _lineTableFor(full: string): { starts: number[]; ends: number[] } {
  const c = _lineTableCache;
  if (c && c.text === full) return { starts: c.starts, ends: c.ends };
  const starts: number[] = [0];
  for (let i = 0; i < full.length; i += 1) {
    if (full.charCodeAt(i) === 10) starts.push(i + 1);
  }
  const ends: number[] = starts.map((s, i) =>
    i + 1 < starts.length ? starts[i + 1] - 1 : full.length,
  );
  _lineTableCache = { text: full, starts, ends };
  return { starts, ends };
}

export function snapToolOffsetOutOfBlock(text: string, offset: number): number {
  const full = String(text || '');
  const off = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
  if (off >= full.length) return off;

  const { starts, ends } = _lineTableFor(full);
  let li = 0;
  for (let i = 0; i < starts.length; i += 1) {
    if (starts[i] <= off) li = i;
    else break;
  }
  const isFenceLine = (idx: number): boolean => {
    const t = full.slice(starts[idx], ends[idx]).trimStart();
    return t.startsWith('```') || t.startsWith('~~~');
  };

  /* Fenced code / math blocks: a fence line toggles membership. */
  let inFence = false;
  for (let i = 0; i < li; i += 1) {
    if (isFenceLine(i)) inFence = !inFence;
  }
  if (inFence && !isFenceLine(li)) {
    for (let i = li; i < starts.length; i += 1) {
      if (isFenceLine(i)) return Math.min(full.length, ends[i] + 1);
    }
    /* Fence never closed (yet): hold at the end of streamed text. The
       live deferred-mount keeps the row hidden until the fence closes. */
    return full.length;
  }

  /* Table rows: a |…| line next to another table-ish line is atomic —
     hold the row until the line ends. */
  const lineText = full.slice(starts[li], ends[li]);
  if (lineText.trim().startsWith('|')) {
    const looksTable = (idx: number): boolean => {
      if (idx < 0 || idx >= starts.length) return false;
      const t = full.slice(starts[idx], ends[idx]).trim();
      return t.indexOf('|') !== -1 || /^[\s:|-]*[-:|][\s:|-]*$/.test(t);
    };
    if (looksTable(li - 1) || looksTable(li + 1)) {
      return Math.min(full.length, ends[li] + 1);
    }
  }
  return off;
}

/**
 * a tool row belongs to the paragraph during
 * which it fired, never in the middle of it and never before it. The
 * model routinely calls the tool mid-paragraph and only writes the
 * framing sentence ("我来搜索一下…") afterwards; parking the row at the
 * last COMPLETED paragraph (the old sentence-level rule) stranded it
 * BEFORE its own paragraph, which reads as obviously misplaced.
 *
 * Pure helpers over (text, offset), shared by the write path (the raw
 * fire position recorded by streamingTurn) and the read path
 * (react/tool-run buildTurnLayout) so both agree on the final position:
 *
 * - isParagraphStart: offset 0 or right after a blank line. A tool that
 *   fired exactly here already follows a finished block — stay.
 * - paragraphEndAfter: the end of the blank-line run terminating the
 *   enclosing paragraph, or EOF for the trailing paragraph.
 * - toolRowAnchorOffset: stay at a clean start, otherwise advance to the
 *   paragraph end. Callers still run the result through
 *   snapToolOffsetOutOfBlock (code/table atomicity) afterwards.
 */
export function isParagraphStart(text: string, offset: number): boolean {
  const full = String(text || '');
  const off = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
  if (off <= 0) return true;
  return /(?:\r?\n){2}$/.test(full.slice(0, off));
}

export function paragraphEndAfter(text: string, offset: number): number {
  const full = String(text || '');
  const off = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
  const rest = full.slice(off);
  const m = /(\r?\n){2,}/.exec(rest);
  if (m && typeof m.index === 'number') return off + m.index + m[0].length;
  return full.length;
}

export function toolRowAnchorOffset(text: string, offset: number): number {
  const full = String(text || '');
  const off = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
  if (isParagraphStart(full, off)) return off;
  return paragraphEndAfter(full, off);
}

const TOOL_SENTENCE_CLOSERS = new Set(['"', "'", '”', '’', '」', '』', '）', ')', ']', '}']);

function skipSentenceClosers(text: string, start: number, limit: number): number {
  let index = start;
  while (index < limit && TOOL_SENTENCE_CLOSERS.has(text[index])) index += 1;
  return index;
}

function sentenceAlreadyEndedBeforeOffset(text: string, offset: number, boundary: number): boolean {
  const before = text.slice(0, offset).trimEnd();
  const last = before[before.length - 1] || '';
  const next = text[boundary] || '';
  return /[。！？!?]/u.test(last) || (last === '.' && (!next || /\s/u.test(next)));
}

function nextSentenceEnd(text: string, start: number, limit: number): number | null {
  for (let index = start; index < limit; index += 1) {
    const char = text[index];
    if (!/[。！？!?]/u.test(char) && char !== '.') continue;
    if (char === '.' && index + 1 < limit && !/\s/u.test(text[index + 1])) continue;

    const end = skipSentenceClosers(text, index + 1, limit);
    if (/[。！？!?]/u.test(char) || end >= limit || /\s/u.test(text[end] || '')) return end;
  }
  return null;
}

/**
 * Historical turns already have their complete prose, so keep a tool row
 * close to the sentence where its persisted fire offset points. Live turns
 * still use `toolRowAnchorOffset`: their framing paragraph may continue after
 * the call and should remain together while it streams.
 */
export function restoredToolRowAnchorOffset(text: string, offset: number): number {
  const full = String(text || '');
  const off = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
  if (isParagraphStart(full, off)) return off;

  const paragraphEnd = paragraphEndAfter(full, off);
  if (full[off] === '\n' || full[off] === '\r') return off;
  const boundary = skipSentenceClosers(full, off, paragraphEnd);
  if (sentenceAlreadyEndedBeforeOffset(full, off, boundary)) return boundary;
  return nextSentenceEnd(full, off, paragraphEnd) ?? paragraphEnd;
}

/* Keep completed Markdown blocks in a stable DOM region and return only the
 * unfinished tail for frequent updates. The final renderer still reparses the
 * complete response once, so a conservative fallback here is always safe. */
export function splitStreamingMarkdown(text: string): StreamingSplit {
  const full = String(text || '');
  const cut = full.lastIndexOf('\n\n');
  if (cut <= 0) return { prefix: '', tail: full };
  const prefix = full.slice(0, cut);
  if (!isStableMarkdownPrefix(prefix)) return { prefix: '', tail: full };
  return { prefix, tail: full.slice(cut + 2) };
}

/* Markdown list item opener, e.g. "- item", "1. item", "+ item". */
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\S/;

/* A blank line between two list-item lines (or between an item and its
   indented continuation) makes a LOOSE list. Cutting there renders each
   half as its own <ul>/<p> instead of one list — not what the one-shot
   final render produces — so the boundary stays pending until the list
   truly ends. */
function listBoundary(
  text: string,
  blockStart: number,
  boundary: number,
): 'continue' | 'pending' | 'cut' {
  const before = text.slice(blockStart, boundary);
  const lastLine = before.slice(before.lastIndexOf('\n') + 1);
  if (!LIST_ITEM_RE.test(lastLine)) return 'cut';
  const after = text.slice(boundary + 2);
  const nl = after.indexOf('\n');
  const nextLine = nl === -1 ? after : after.slice(0, nl);
  if (LIST_ITEM_RE.test(nextLine)) return 'continue';
  /* "  continued" indented under the item belongs to that list item. */
  if (/^[ \t]{2,}\S/.test(nextLine) && !/^[ \t]*(`{3,}|~{3,})/.test(nextLine)) return 'continue';
  if (nl === -1) {
    /* The next line is still being typed and could yet grow into a list
       item ("-", "1."). Keep the boundary pending so a loose list is not
       split before its continuation is known. */
    if (/^[ \t]*(?:[-*+]|\d{1,9}[.)]?)?[ \t]*$/.test(nextLine)) return 'pending';
  }
  return 'cut';
}

export interface SettledSplit {
  /** Every settled block so far, in source order. */
  blocks: string[];
  /** Blocks settled by this push (equal to `blocks` right after a reset). */
  added: string[];
  /** Text after the last settled boundary — the still-open live region. */
  tail: string;
  /** True when `text` did not extend the previous input (rebuilt split). */
  reset: boolean;
}

/**
 * Incremental settled-region splitter. The previous flow re-split and
 * re-rendered the whole stable prefix on every commit — O(answer length)
 * per paragraph boundary plus a full DOM rebuild of the settled region.
 * This splitter instead keeps the settled region as a list of
 * self-contained blocks that only ever grows: each push() scans just the
 * still-open region for new '\n\n' boundaries and validates each candidate
 * block on its own (a block is promoted only when it is itself a stable
 * prefix, so a cut can never land inside a fence, math block, <think>, or
 * scaffold card). `added` reports exactly the newly settled blocks so the
 * caller can mount them without touching the existing DOM.
 *
 * Inputs are expected append-only (the accumulated response); when a push
 * does not extend the previous input — e.g. the caller rebuilt the text —
 * the split is derived from scratch and `reset` is reported.
 *
 * Reconstruction: blocks.join('\n\n') + (tail ? '\n\n' + tail : '') ===
 * text, except that runs of more than one blank line collapse to a single
 * separator (visually identical markdown).
 */
export function createSettledSplitter(): { push: (text: string) => SettledSplit } {
  let source = '';
  let blocks: string[] = [];
  let emitted = 0;
  let tailStart = 0;
  /* Search resumes here: boundaries entirely behind scanPos were already
     judged, and a '\n\n' can only appear at or after (old length - 1). */
  let scanPos = 0;

  return {
    push(text: string): SettledSplit {
      text = String(text || '');
      if (text === source) {
        return { blocks, added: [], tail: text.slice(tailStart), reset: false };
      }
      let reset = false;
      if (!text.startsWith(source)) {
        blocks = [];
        emitted = 0;
        tailStart = 0;
        scanPos = 0;
        reset = true;
      }
      let search = Math.max(scanPos, tailStart);
      for (;;) {
        const b = text.indexOf('\n\n', search);
        if (b === -1) {
          scanPos = Math.max(tailStart, text.length - 1);
          break;
        }
        const candidate = text.slice(tailStart, b);
        if (candidate.length === 0) {
          /* A bare separator run — consume it without emitting a block. */
          tailStart = b + 2;
          search = tailStart;
        } else {
          const boundary = isStableMarkdownPrefix(candidate)
            ? listBoundary(text, tailStart, b)
            : 'continue';
          if (boundary === 'pending') {
            // Revisit this boundary when the first line after it becomes clear.
            scanPos = b;
            break;
          }
          if (boundary === 'cut') {
            blocks.push(candidate);
            tailStart = b + 2;
            search = tailStart;
            continue;
          }
          /* Inside an unclosed construct or a loose list: leave this
             boundary inside the pending region and look further. */
          search = b + 1;
        }
      }
      source = text;
      const added = blocks.slice(emitted);
      emitted = blocks.length;
      return { blocks, added, tail: text.slice(tailStart), reset };
    },
  };
}
