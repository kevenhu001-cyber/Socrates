import { normalizeTurnRuntime } from './turnRuntime.js';

/** Locate a canonical inline UI fence at its already-verified source offset.
 * The caller, not this scanner, establishes that the fence belongs to a surface. */
export function inlineUiFenceSpan(text, start) {
  if (
    typeof start !== 'number' ||
    !Number.isInteger(start) ||
    start < 0 ||
    (start > 0 && text[start - 1] !== '\n')
  )
    return;
  const opening = /```(?:sui|socrates-ui)[ \t]*\r?(?:\n|$)/y;
  opening.lastIndex = start;
  if (!opening.test(text)) return;
  const closing = /^ {0,3}`{3,}[ \t]*\r?(?:\n|$)/gm;
  closing.lastIndex = opening.lastIndex;
  const bodyStart = opening.lastIndex;
  const match = closing.exec(text);
  return {
    start,
    end: match ? closing.lastIndex : text.length,
    bodyStart,
    bodyEnd: match ? match.index : text.length,
    closed: Boolean(match),
  };
}

/** A rejected canonical program can only be recovered by the legacy JSON
 * node/document/JSONL renderer. Keep possible JSON fallback, and during
 * streaming leave an open draft available for a later valid commit. */
export function unrenderableAbortedInlineSpan(text, surface, includeOpen = true) {
  if (surface?.origin !== 'inline' || surface.phase !== 'aborted') return;
  const span = inlineUiFenceSpan(text, surface.textOffset);
  if (
    span &&
    (span.closed
      ? /^```[ \t]*\r?\n?$/.test(text.slice(span.bodyEnd, span.end))
      : includeOpen) &&
    !/^\s*\{/m.test(text.slice(span.bodyStart, span.bodyEnd))
  )
    return span;
}

/** Count reader-facing prose, not source swallowed by a committed inline
 * surface or a rejected program with no possible legacy
 * JSON fallback. Keep the original UTF-16 offsets. */
export function hasVisibleAnswerText(text, runtime, from = 0) {
  const readable = (value) => Boolean(value.replace(/[\u200B\u2060\uFEFF]/g, '').trim());
  const surfaces = Array.isArray(runtime?.uiSurfaces) ? runtime.uiSurfaces : [];
  const spans = surfaces
    .flatMap((surface) => {
      if (surface?.origin !== 'inline') return [];
      const span = inlineUiFenceSpan(text, surface.textOffset);
      if (!span) return [];
      if (surface.phase === 'committed' && Array.isArray(surface.nodes) && surface.nodes.length)
        return [span];
      const aborted = unrenderableAbortedInlineSpan(text, surface);
      return aborted ? [aborted] : [];
    })
    .sort((a, b) => a.start - b.start);
  let cursor = from;
  for (const span of spans) {
    if (span.end <= cursor) continue;
    if (span.start > cursor && readable(text.slice(cursor, span.start))) return true;
    cursor = span.end;
  }
  return readable(text.slice(cursor));
}

// Some gateways deliver function envelopes as ordinary text. Never interpret
// them as calls. Keep only a possible tag prefix, even for an unclosed payload.
const dsmlNames = ['calls', 'function_calls', 'tool_calls', 'invoke', 'parameter'];
const dsmlTags = dsmlNames.flatMap((name) => [`<dsml${name}`, `</dsml${name}`]);

/* Some models wrap a native tool payload in a literal XML-like tag
   (`<render_intelligent_ui>{...}</render_intelligent_ui>`) instead of using
   the provider's function-calling channel. Left untouched, the raw JSON is
   streamed to the reader as prose. Treat a known native-tool tag like DSML
   markup: hide its body and raise `detected` so the turn can ask the model
   for a proper native call. */
const nativeToolTags = [
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'get_ui_contract',
  'render_visualization',
  'web_search',
  'web_fetch',
  'image_search',
  'generate_image',
  'code_interpreter',
  'read_attachment',
  'save_memory',
  'update_knowledge_map',
  'resolve_mistake',
  'cite_sources',
  'create_document',
  'create_site',
  'schedule_task',
  'start_deep_research',
  'search_connectors',
  'get_connector_spec',
  'read_tool_result',
];
const nativeToolTagSet = new Set(nativeToolTags);

function toolTagPrefix(pending) {
  if (!pending.startsWith('<')) return false;
  const match = /^<\s*\/?\s*([a-zA-Z0-9_]+)(?:\s[^>]*)?$/.exec(pending);
  if (!match) return false;
  const name = match[1].toLowerCase();
  return nativeToolTagSet.has(name) || nativeToolTags.some((tag) => tag.startsWith(name));
}

export function createToolMarkupFilter() {
  let pending = '';
  let hidden = '';
  let xmlHidden = '';
  let detected = false;
  let delimiter = '';
  let run = '';

  function settleRun() {
    if (!run) return;
    if (!delimiter && (run[0] === '`' || run.length >= 3)) delimiter = run;
    else if (delimiter === run || (delimiter.length >= 3 && run.startsWith(delimiter)))
      delimiter = '';
    run = '';
  }

  return {
    get detected() {
      return detected;
    },
    push(chunk) {
      if (!hidden && !xmlHidden && !pending && !run && !/[<`~]/.test(chunk)) return chunk;
      let out = '';
      for (const char of chunk) {
        if (xmlHidden) {
          if (!pending) {
            if (char === '<') pending = '<';
            continue;
          }
          pending += char;
          if (char === '>') {
            const close = /^<\s*\/\s*([a-zA-Z0-9_]+)\s*>$/.exec(pending);
            if (close && close[1].toLowerCase() === xmlHidden) {
              detected = true;
              xmlHidden = '';
            }
            pending = '';
          } else if (pending.length > 96) pending = '';
          continue;
        }
        if (!hidden && !pending) {
          if (char === '`' || char === '~') {
            if (run && run[0] !== char) settleRun();
            run += char;
            out += char;
            continue;
          }
          settleRun();
          if (delimiter || char !== '<') {
            out += char;
            continue;
          }
        }
        if (char === '<') {
          if (!hidden) out += pending;
          pending = '<';
          continue;
        }
        if (!pending) continue;
        pending += char;
        if (!hidden) {
          const tag = /^<\s*(\/?)\s*([a-zA-Z0-9_]+)\b[^>]*>$/.exec(pending);
          if (tag && nativeToolTagSet.has(tag[2].toLowerCase())) {
            detected = true;
            if (!tag[1]) xmlHidden = tag[2].toLowerCase();
            pending = '';
            continue;
          }
          if (toolTagPrefix(pending)) continue;
        }
        const key = pending.replace(/[|｜\s]/g, '').toLowerCase();
        const attributes = /\s/.test(char) && (key === '<dsmlinvoke' || key === '<dsmlparameter');
        if (!attributes && pending.length <= 96 && dsmlTags.some((tag) => tag.startsWith(key)))
          continue;
        const tag = /^<(\/?)dsml(\w+)>$/.exec(attributes ? key + '>' : key);
        const name = tag?.[2];
        if (tag && dsmlNames.includes(name) && /[|｜]/.test(pending)) {
          detected = true;
          if (!hidden && !tag[1]) hidden = name;
          else if (hidden === name && tag[1]) hidden = '';
        } else if (!hidden) out += pending;
        pending = '';
      }
      return out;
    },
    finish() {
      const truncated = /^<\s*\/?\s*[|｜\s]+dsml/i.test(pending);
      if (truncated) detected = true;
      if (pending && toolTagPrefix(pending)) detected = true;
      const tail = hidden || xmlHidden || truncated || (pending && toolTagPrefix(pending)) ? '' : pending;
      pending = '';
      return tail;
    },
  };
}

/** Keep persisted raw-text ranges aligned when storage strips controls/whitespace.
 * The clean text must be a subsequence of the original (no edits/reordering).
 * Live/reconnect snapshots continue using the original text and offsets. */
export function rebaseTurnRuntimeText(value, original, clean) {
  const runtime = normalizeTurnRuntime(value);
  if (!runtime || original === clean) return runtime;
  const points = new Set(runtime.uiSurfaces.map((surface) => surface.textOffset));
  for (const claim of runtime.claims || []) {
    points.add(claim.start);
    points.add(claim.end);
  }
  const mapped = new Map();
  let written = 0;
  for (let read = 0; read <= original.length; read++) {
    if (points.has(read)) mapped.set(read, written);
    if (written < clean.length && original[read] === clean[written]) written++;
  }
  if (written !== clean.length) return null;
  const claims = (runtime.claims || []).flatMap((claim) => {
    const start = mapped.get(claim.start),
      end = mapped.get(claim.end);
    if (start === undefined || end === undefined || end <= start) return [];
    return [{ ...claim, start, end, quote: clean.slice(start, end) }];
  });
  return {
    ...runtime,
    uiSurfaces: runtime.uiSurfaces.map((surface) => ({
      ...surface,
      textOffset: mapped.get(surface.textOffset) ?? clean.length,
    })),
    ...(runtime.claims ? { claims } : {}),
  };
}
