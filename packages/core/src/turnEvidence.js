const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(value);
const offset = (value) => Number.isSafeInteger(value) && value >= 0;

export function normalizeTurnSource(value) {
  if (!value || typeof value !== 'object' || !safeId(value.id)) return null;
  if (value.kind === 'pdf-page') {
    const { id, title, page, reference } = value;
    if (
      typeof title !== 'string' || !title.trim() ||
      !Number.isSafeInteger(page) || page < 1 || page > 300 ||
      typeof reference !== 'string' || !reference || reference.length > 578
    ) return null;
    return { kind: 'pdf-page', id, title: title.trim().slice(0, 240), page, reference };
  }
  if (typeof value.url !== 'string' || value.url.length > 2048) return null;
  try {
    const url = new URL(value.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return {
      id: value.id,
      url: url.href,
      title: String(value.title || url.hostname).slice(0, 240),
      snippet: String(value.snippet || '').slice(0, 600),
    };
  } catch {
    return null;
  }
}

export function normalizeTurnCitation(value) {
  return value && safeId(value.id) && safeId(value.sourceId)
    ? { id: value.id, sourceId: value.sourceId }
    : null;
}

export function normalizeTurnClaim(value) {
  if (
    !value ||
    !safeId(value.id) ||
    !offset(value.start) ||
    !offset(value.end) ||
    value.end <= value.start ||
    typeof value.quote !== 'string' ||
    value.quote.length > 2000 ||
    value.quote.length !== value.end - value.start ||
    !Array.isArray(value.citationIds) ||
    !value.citationIds.length ||
    value.citationIds.length > 8 ||
    !value.citationIds.every(safeId) ||
    new Set(value.citationIds).size !== value.citationIds.length
  )
    return null;
  return {
    id: value.id,
    start: value.start,
    end: value.end,
    quote: value.quote,
    citationIds: [...value.citationIds],
  };
}

/** Reject annotations inside non-prose, including incomplete private/code blocks. */
function protectedTurnRanges(text) {
  const ranges = [];
  const protectedRanges =
    /<think\b[^>]*>[\s\S]*?(?:<\/think>|$(?![\s\S]))|^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1\2[^\n]*(?:\n|$)|$(?![\s\S]))|(`+)[^`]*?\3|\$\$[\s\S]*?(?:\$\$|$(?![\s\S]))|\$[^\n$]+(?:\$|$(?![\s\S]))|\\\[[\s\S]*?(?:\\\]|$(?![\s\S]))|\\\([\s\S]*?(?:\\\)|$(?![\s\S]))/gim;
  for (const match of text.matchAll(protectedRanges)) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  // Avoid injecting a link inside a markdown link destination or HTML tag.
  for (const match of text.matchAll(/\[[^\]\n]*\]\([^\n)]*\)|<[^>\n]*(?:>|$)/g)) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

export function isCitableTurnRange(text, start, end) {
  return (
    offset(start) &&
    offset(end) &&
    end > start &&
    end <= text.length &&
    !protectedTurnRanges(text).some(([from, to]) => start < to && end > from)
  );
}

/* A model cannot reproduce its own streamed prose character-for-character:
     it remembers what it wrote semantically, not verbatim. Strictly exact
     matching therefore failed citations the model had genuinely anchored in
     its answer — whitespace differences, full/half-width punctuation, a
     retyped comma. The match ladder below stays strict where strictness is
     free (exact bytes first) and relaxes only along dimensions that carry no
     meaning: case, width, whitespace and punctuation. Anchoring integrity is
     preserved because the relaxed form still pins the quote's token sequence
     inside the answer — a page excerpt pasted into a citation call differs in
     wording, not just typography, so it still cannot match. */

const CJK =
  '\u2e80-\u2eff\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef';
const CJK_RE = new RegExp(`[${CJK}]`);
/* Full-width ASCII forms live inside the CJK typography block but fold back
   to plain letters/digits through NFKC. They must never classify as CJK:
   classifying before folding would turn a full-width digit into a single-char
   token and break the word it belongs to. */
const FULLWIDTH_FOLDABLE_RE = /[\uff01-\uff5e]/;

function foldingClass(char) {
  if (/\s/.test(char)) return 'ws';
  if (CJK_RE.test(char) && !FULLWIDTH_FOLDABLE_RE.test(char)) return 'cjk';
  if (/[\p{L}\p{N}]/u.test(char)) return 'alnum';
  return 'punct';
}

/* Fold one character into its comparison form. Width-fold FIRST through
   NFKC so a full-width letter or digit rejoins its ASCII class, and only
   then classify: the CJK ranges above cover full-width forms because those
   codepoints are typography for CJK text, but once folded they are plain
   ASCII again. Folding happens before classification everywhere, so this
   helper is the single width-canonicalization point. */
function foldChar(char) {
  return char.normalize('NFKC').toLowerCase();
}

function foldedClass(char) {
  const folded = char.normalize('NFKC');
  if (folded.length === 1 && folded !== char) return foldingClass(folded);
  return foldingClass(char);
}

/** Tokenize into the comparison stream: alnum tokens, single CJK chars, whitespace. */
function foldTokens(input) {
  const tokens = [];
  let current = '';
  const flush = () => {
    if (current) tokens.push(current);
    current = '';
  };
  for (const char of input) {
    const cls = foldedClass(char);
    if (cls === 'alnum') {
      current += foldChar(char);
    } else if (cls === 'cjk') {
      flush();
      tokens.push(char);
    } else if (cls === 'ws') {
      flush();
      // Consecutive whitespace folds into ONE boundary token: the stream is
      // a word sequence, and the number of spaces between two words is a
      // typographical accident, not meaning.
      if (tokens.at(-1) !== ' ') tokens.push(' ');
    }
    // punctuation: dropped entirely
  }
  flush();
  return tokens;
}

function buildFoldedText(text) {
  const tokens = [];
  const spans = [];
  let current = '';
  let currentStart = 0;
  let currentEnd = 0;
  const flush = () => {
    if (!current) return;
    tokens.push(current);
    spans.push([currentStart, currentEnd]);
    current = '';
  };
  let pendingWs = -1;
  for (let i = 0; i < text.length; i++) {
    const cls = foldedClass(text[i]);
    if (cls === 'ws') {
      flush();
      if (pendingWs < 0 && tokens.at(-1) !== ' ') pendingWs = i;
      continue;
    }
    if (pendingWs >= 0) {
      tokens.push(' ');
      spans.push([pendingWs, i]);
      pendingWs = -1;
    }
    if (cls === 'alnum') {
      if (!current) currentStart = i;
      current += foldChar(text[i]);
      currentEnd = i + 1;
    } else if (cls === 'cjk') {
      flush();
      tokens.push(text[i]);
      spans.push([i, i + 1]);
    }
    // punctuation: skipped without flushing and WITHOUT extending the token
    // span — a comma inside a word ("1,024") must not split the token, but
    // the raw anchor ends at the last character the stream actually counted.
    // Interior punctuation still rides along because the span is contiguous
    // from the token's first to its last counted character.
  }
  flush();
  return { tokens, spans, joined: tokens.join('') };
}

/* Advance over exactly `count` stream characters (alnum/cjk/ws) starting at
   raw position `from`, skipping punctuation without counting it. Returns the
   raw position just past the last consumed character. Used to resolve a
   partial-token match edge back to raw prose. */
function advanceRaw(text, from, count) {
  let scan = from;
  let remaining = count;
  while (scan < text.length && remaining > 0) {
    const cls = foldingClass(text[scan]);
    if (cls !== 'punct') remaining -= 1;
    scan += 1;
  }
  return scan;
}

/** Exact byte-level matches come back as {start,end,exact:true}; fold
 *  matches as exact:false with the canonical prose span already resolved.
 *  The end is the authoritative anchor: it was computed from the token span
 *  that produced the match, never re-derived, so a claim written against it
 *  is always consistent with what the matcher saw. */
export function citableTurnMatches(text, quote) {
  if (!quote) return [];
  const protectedRanges = protectedTurnRanges(text);
  const unprotected = (start, end) =>
    !protectedRanges.some(([from, to]) => start < to && end > from);
  const findExact = (needle) => {
    const positions = [];
    for (
      let at = text.indexOf(needle);
      at >= 0 && positions.length <= 1000;
      at = text.indexOf(needle, at + 1)
    ) {
      if (unprotected(at, at + needle.length))
        positions.push({ start: at, end: at + needle.length, exact: true });
    }
    return positions;
  };
  const exactMatches = findExact(quote);
  if (exactMatches.length > 0) return exactMatches;

  const trimmed = quote.replace(/^["'“”‘’.,;:!?()[\]{}]+|["'“”‘’.,;:!?()[\]{}]+$/g, '').trim();
  if (trimmed && trimmed.length >= 4 && trimmed !== quote) {
    const trimmedMatches = findExact(trimmed);
    if (trimmedMatches.length > 0) return trimmedMatches;
  }

  return findFolded(text, quote, trimmed, protectedRanges);
}

function findFolded(text, quote, trimmed, protectedRanges) {
  const unprotected = (start, end) =>
    !protectedRanges.some(([from, to]) => start < to && end > from);
  const quoteTokens = foldTokens(trimmed || quote);
  if (!quoteTokens.length || quoteTokens.join('').length < 8) return [];
  const { tokens, spans, joined } = buildFoldedText(text);
  if (!tokens.length) return [];
  const needle = quoteTokens.join('');
  const foldedStarts = [];
  {
    let acc = 0;
    for (const token of tokens) {
      foldedStarts.push(acc);
      acc += token.length;
    }
  }
  const positions = [];
  for (
    let at = joined.indexOf(needle);
    at >= 0 && positions.length <= 1000;
    at = joined.indexOf(needle, at + 1)
  ) {
    const startOffset = at;
    const endOffset = at + needle.length;
    let startIndex = -1;
    let endIndex = -1;
    for (let t = 0; t < tokens.length; t++) {
      const tokenEnd = foldedStarts[t] + tokens[t].length;
      if (startIndex < 0 && startOffset < tokenEnd) startIndex = t;
      if (startIndex >= 0 && endOffset <= tokenEnd) {
        endIndex = t;
        break;
      }
    }
    if (startIndex < 0 || endIndex < 0) continue;
    const tokenEndAt = (t) => foldedStarts[t] + tokens[t].length;
    const firstFull = startOffset === foldedStarts[startIndex];
    const lastFull = endOffset === tokenEndAt(endIndex);
    // A fully matched token contributes its raw span unchanged ONLY for an
    // alnum token whose span already ends at its last counted character —
    // which it always does, since trailing punctuation never extends the
    // span. advanceRaw is still correct for those, but the span end is
    // cheaper and exact. A whitespace or CJK token is a single stream
    // character, so first/lastFull always covers it.
    const originalStart = firstFull
      ? spans[startIndex][0]
      : advanceRaw(text, spans[startIndex][0], startOffset - foldedStarts[startIndex]);
    const originalEnd = lastFull
      ? spans[endIndex][1]
      : advanceRaw(text, spans[endIndex][0], endOffset - foldedStarts[endIndex]);
    if (
      originalEnd > originalStart &&
      unprotected(originalStart, originalEnd) &&
      originalEnd - originalStart <= 2000 &&
      positions.every((pos) => pos.start !== originalStart)
    ) {
      positions.push({ start: originalStart, end: originalEnd, exact: false });
    }
  }
  return positions;
}

/** Insert only app-authored links; numerical model markers are never a source ID. */
export function annotateTurnProse(text, start, runtime) {
  const sources = runtime?.sources || [];
  const citations = runtime?.citations || [];
  const claims = (runtime?.claims || []).filter(
    (claim) =>
      claim.start >= start &&
      claim.end <= start + text.length &&
      text.slice(claim.start - start, claim.end - start) === claim.quote &&
      isCitableTurnRange(text, claim.start - start, claim.end - start),
  );
  let result = text;
  for (const claim of [...claims].sort((a, b) => b.end - a.end)) {
    const numbers = claim.citationIds
      .map((id) => citations.find((entry) => entry.id === id))
      .map((citation) => sources.findIndex((source) => source.id === citation?.sourceId) + 1)
      .filter((number) => number > 0);
    if (!numbers.length) continue;
    const at = claim.end - start;
    result =
      result.slice(0, at) +
      ` [${numbers.join(', ')}](#socrates-citation-${claim.id})` +
      result.slice(at);
  }
  if (sources.length > 0) {
    const protectedRanges = protectedTurnRanges(result);
    const markerRe = /(?:\[|【)(\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3})*)(?:\]|】)(?!\s*[(（:[])/g;
    const replacements = [];
    for (const match of result.matchAll(markerRe)) {
      const matchStart = match.index;
      const matchEnd = match.index + match[0].length;
      if (protectedRanges.some(([from, to]) => matchStart < to && matchEnd > from)) continue;
      const rawNumbers = match[1]
        .split(/[,，\-–~]/)
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= sources.length);
      if (!rawNumbers.length) continue;
      const links = rawNumbers.map((num) => `[${num}](#socrates-citation-source-${num})`).join(' ');
      replacements.push({ start: matchStart, end: matchEnd, text: links });
    }
    for (const rep of replacements.sort((a, b) => b.start - a.start)) {
      result = result.slice(0, rep.start) + rep.text + result.slice(rep.end);
    }
  }
  return result;
}
