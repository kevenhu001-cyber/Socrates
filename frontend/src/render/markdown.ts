/* ── Markdown + math + viz message renderers ──
   formatMsgProgressive — streaming markdown renderer (called per
     animation frame during streaming).
   formatMsg — final one-shot renderer (called when the message is
     complete or during typeTick animation).
   formatTickSlice — convenience wrapper for the type-tick slider.
   All three exported for use by app entry / doRender / streaming. */

import { stripNextQuestions } from '@socrates/core/learningBlocks';
import { esc, escAttr, escHTML } from './text.ts';
import { KATEX_MACROS } from './latex.ts';
import { safeHljsLang } from './code.ts';
import { renderMermaid, renderViz, renderVizLoading, renderPlot } from './vizStubs.ts';
import {
  preprocessMarkdown,
  preprocessMarkdownForStreaming,
  type StreamingPreprocessOptions,
} from './preprocess.ts';
import { stripChatArtifacts } from '../util/stripChatArtifacts.ts';
import { sanitizeUrls } from '../util/safe.ts';
import { sanitizeHtml } from './sanitizeHtml.ts';
import { installCodeBlockCopy } from './markdownCodeCopy.ts';
import { installMarkedExtensions } from './markdownExtensions.ts';
import {
  stripTags,
  markdownCodeRanges,
  scaffoldMarkupMatches,
  SCAFFOLD_TAGS,
  type ScaffoldMarkupMatch,
  type ScaffoldTag,
} from '@socrates/core/learn';
import {
  findStreamScaffold,
  pendingScaffoldOpener,
  renderStreamScaffoldPreview,
  streamScaffoldFallbackLabel,
  streamScaffoldFallbackText,
} from './markdownScaffolds.ts';
export { clearStreamScaffolds, registerStreamScaffold } from './markdownScaffolds.ts';
import {
  _looksLikeInlineMathTail,
  _looksLikeNumericMath,
  _stashInlineCode,
  getKatex,
  hasMathDelimiters,
  renderStreamMath,
  replaceInlineDollarMath,
} from './markdownMath.ts';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';

export function formatTickSlice(full: string, len: number): string {
  return formatMsgProgressive(full.slice(0, len));
}

const _streamingVizIds = new Map<string, string>();
const MAX_STREAMING_VIZ_IDS = 200;
function _hashContent(content: string): string {
  let h = 5381;
  for (let i = 0; i < content.length; i += 1) {
    h = ((h << 5) + h + content.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}
function _streamingFingerprint(lang: string, content: string): string {
  const c = String(content || '');
  return (lang || '') + '\x00' + c.length + '\x00' + _hashContent(c);
}
function _getStreamingVizId(lang: string, content: string): string {
  const key = _streamingFingerprint(lang, content);
  let id = _streamingVizIds.get(key);
  if (!id) {
    id = 'viz-card-stream-' + key.replace(/[^\w]/g, '_');
    // Bound the map: long sessions with many unique code prefixes
    // must not grow it without limit. Map preserves insertion order.
    if (_streamingVizIds.size >= MAX_STREAMING_VIZ_IDS) {
      const oldest = _streamingVizIds.keys().next().value;
      if (oldest !== undefined) _streamingVizIds.delete(oldest);
    }
    _streamingVizIds.set(key, id);
  }
  return id;
}

interface MarkedLike {
  parse: (md: string, opts: { breaks: boolean; gfm: boolean }) => string;
}

function getMarked(): MarkedLike | undefined {
  const m = (globalThis as { marked?: MarkedLike }).marked;
  if (m) installMarkedExtensions(m);
  return m;
}

interface PlaceholderBank {
  blocks: string[];
  vizBlocks: string[];
  save(html: string): string;
  saveViz(html: string): string;
  containsBlockPlaceholder(value: string): boolean;
  restoreBlocks(html: string): string;
  restoreViz(html: string): string;
}

function createPlaceholderBank(): PlaceholderBank {
  /* Random tokens prevent user text from impersonating a trusted HTML slot. */
  const nonce = Math.random().toString(36).slice(2, 10);
  const blockPrefix = '§SCRTB' + nonce;
  const vizPrefix = '§SCRTV' + nonce;
  const blockRe = new RegExp(blockPrefix + '(\\d+)§', 'g');
  const blockTokenRe = new RegExp(blockPrefix + '\\d+§');
  const vizRe = new RegExp(vizPrefix + '(\\d+)§', 'g');
  const blocks: string[] = [];
  const vizBlocks: string[] = [];
  return {
    blocks,
    vizBlocks,
    save(html) {
      const id = blocks.push(html) - 1;
      return blockPrefix + id + '§';
    },
    saveViz(html) {
      const id = vizBlocks.push(html) - 1;
      return vizPrefix + id + '§';
    },
    containsBlockPlaceholder(value) {
      return blockTokenRe.test(value);
    },
    restoreBlocks(html) {
      return html.replace(blockRe, (_match, id: string) => blocks[parseInt(id)]);
    },
    restoreViz(html) {
      return html.replace(vizRe, (_match, id: string) => vizBlocks[parseInt(id)]);
    },
  };
}

function replaceDanglingScaffoldOutsideMarkdownCode(
  source: string,
  pattern: RegExp,
  replace: (match: RegExpExecArray) => string,
): string {
  const codeRanges = markdownCodeRanges(source);
  let codeIndex = 0;
  let cursor = 0;
  let output = '';
  let replaced = false;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    while (codeIndex < codeRanges.length && codeRanges[codeIndex].end <= match.index)
      codeIndex += 1;
    const codeRange = codeRanges[codeIndex];
    if (codeRange && codeRange.start <= match.index && codeRange.end > match.index) continue;
    if (codeRange && codeRange.start < pattern.lastIndex && codeRange.end > match.index) {
      /* An unclosed tag must not capture a later Markdown code block as its
         preview. Escape only the dangling opener, then let Markdown render
         the rest of the answer normally. */
      const openingTagEnd = source.indexOf('>', match.index);
      if (openingTagEnd !== -1 && openingTagEnd < codeRange.start) {
        output +=
          source.slice(cursor, match.index) + escHTML(source.slice(match.index, openingTagEnd + 1));
        cursor = openingTagEnd + 1;
        replaced = true;
      }
      continue;
    }
    output += source.slice(cursor, match.index) + replace(match);
    cursor = pattern.lastIndex;
    replaced = true;
  }
  return replaced ? output + source.slice(cursor) : source;
}

function stripThinkingBlocks(source: string): string {
  const pattern = /<(\/?)think\b[^>]*>/gi;
  const codeRanges = markdownCodeRanges(source);
  const stack: number[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  let codeIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    while (codeIndex < codeRanges.length && codeRanges[codeIndex].end <= match.index)
      codeIndex += 1;
    const codeRange = codeRanges[codeIndex];
    if (codeRange && codeRange.start <= match.index && codeRange.end > match.index) continue;
    if (!match[1]) {
      stack.push(match.index);
      continue;
    }
    const start = stack.pop();
    if (start !== undefined) ranges.push({ start, end: pattern.lastIndex });
  }

  for (const start of stack) ranges.push({ start, end: source.length });
  ranges.sort((left, right) => left.start - right.start);

  let cursor = 0;
  let output = '';
  for (const range of ranges) {
    if (range.start < cursor) continue;
    output += source.slice(cursor, range.start);
    cursor = range.end;
  }
  return cursor ? output + source.slice(cursor) : source;
}

function replaceScaffoldMarkup(
  source: string,
  replace: (match: ScaffoldMarkupMatch) => string,
): string {
  const matches = scaffoldMarkupMatches(source);
  if (!matches.length) return source;
  let cursor = 0;
  let output = '';
  for (const match of matches) {
    output += source.slice(cursor, match.start) + replace(match);
    cursor = match.end;
  }
  return output + source.slice(cursor);
}

function renderProgressiveScaffold(
  tag: string,
  content: string,
  attrs: string,
  bank: PlaceholderBank,
  open = false,
): string {
  const plugin = findStreamScaffold(tag);
  if (plugin) {
    try {
      const parsed = plugin.parse(content);
      if (parsed) {
        const html = plugin.render(parsed);
        if (html) return bank.save(html);
      }
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: render/markdown.ts');
      /* Plugin threw — fall through to preview and plain text. */
    }
  }
  const preview = renderStreamScaffoldPreview(tag, content, attrs, formatMsgProgressive, open);
  if (preview) return bank.save(preview);

  const label = streamScaffoldFallbackLabel(tag);
  let text = streamScaffoldFallbackText(content);
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (match, math: string) => {
    const html = renderStreamMath(math, true, false);
    return html === null ? match : bank.save(html);
  });
  text = text.replace(/\$(.+?)\$/g, (match, math: string) => {
    const html = renderStreamMath(math, false, false);
    return html === null ? match : bank.save(html);
  });
  return bank.save(
    '<div class="scaffold-stream"><span class="scaffold-stream-label">' +
      label +
      '</span> ' +
      escHTML(text) +
      '</div>',
  );
}

/* `<name` or `<name attrs…` at the very end of the text, with no `>` yet.
   It must start a line or follow whitespace / a tag, so `a<b` in prose or a
   formula is never read as an opener. */
const PENDING_OPENER_RE = /(^|[\s>])<([a-z][a-z-]*)((?:\s[^<>\n]*)?)$/i;

/**
 * Scaffold opener still being typed at the tail of a live stream. A complete
 * tag name paints that card's skeleton right away (so the block never shows
 * as raw `<quiz …` text); a bare prefix of a scaffold tag is held back for a
 * token. Anything inside a Markdown code span or fence is left alone.
 */
function replacePendingScaffoldOpener(source: string, bank: PlaceholderBank): string {
  const match = PENDING_OPENER_RE.exec(source);
  if (!match) return source;
  const start = match.index + match[1].length;
  if (markdownCodeRanges(source).some((range) => range.start <= start && range.end > start))
    return source;
  const kind = pendingScaffoldOpener(match[2], match[3] || '');
  if (!kind) return source;
  if (kind === 'hold') return source.slice(0, start);
  return source.slice(0, start) + renderProgressiveScaffold(kind, '', match[3] || '', bank, true);
}

function replaceProgressiveScaffolds(
  source: string,
  bank: PlaceholderBank,
  complete = false,
): string {
  source = source.replace(/^```(?:viz|html|svg)\s*$/m, '```viz\n');
  /* Thinking text is shown in the live status line, not in the transcript. */
  source = stripThinkingBlocks(source);
  const tags = SCAFFOLD_TAGS.join('|');
  source = replaceScaffoldMarkup(source, (match) =>
    renderProgressiveScaffold(match.tag, match.inner, match.attrs, bank),
  );
  source = replaceDanglingScaffoldOutsideMarkdownCode(
    source,
    new RegExp('<(' + tags + ')\\b([^>]*)>([\\s\\S]*?)$', 'gi'),
    (match) =>
      bank.containsBlockPlaceholder(match[0])
        ? escHTML(match[0])
        : renderProgressiveScaffold(match[1], match[3], match[2], bank, !complete),
  );
  /* Settled text cannot grow, so a trailing `<quiz` there is just text. */
  return complete ? source : replacePendingScaffoldOpener(source, bank);
}

/* Only an explicit ```html / ```viz / ```svg fence, or an UNLABELED fence
   whose body is unmistakably a page, runs in the sandboxed preview. Any other
   language label is source code to read: a ```jsx or ```vue component that
   contains `</div>` used to be executed as HTML and shown as "Interactive". */
export function unlabeledHtml(lang: string, trimmed: string): boolean {
  if (lang) return false;
  const hasSvgTag = /<svg[\s>]/i.test(trimmed);
  const looksLikeHtml =
    hasSvgTag ||
    (trimmed.length > 30 && /<\/(style|script|canvas|svg|div|table)>|<style[\s>]/i.test(trimmed));
  return looksLikeHtml && (trimmed.length > 20 || hasSvgTag);
}

function replaceProgressiveCodeBlocks(
  source: string,
  complete: boolean,
  bank: PlaceholderBank,
): string {
  source = source.replace(/```mermaid\s*\n?([\s\S]*?)```/g, (_match, code: string) => {
    const trimmed = code.trim();
    return trimmed
      ? bank.saveViz(renderMermaid(trimmed, { stableId: _getStreamingVizId('mermaid', trimmed) }))
      : '';
  });
  source = source.replace(/```mermaid\s*\n?([\s\S]*?)$/g, (_match, body: string) => {
    const trimmed = body.trim();
    return bank.saveViz(
      renderVizLoading({ streaming: true, stableId: _getStreamingVizId('mermaid', trimmed) }),
    );
  });
  source = source.replace(/```plot\s*\n?([\s\S]*?)```/g, (_match, spec: string) => {
    const trimmed = spec.trim();
    return trimmed
      ? bank.saveViz(renderPlot(trimmed, { stableId: _getStreamingVizId('plot', trimmed) }))
      : '';
  });
  source = source.replace(/```plot\s*\n?([\s\S]*?)$/g, (_match, body: string) => {
    const trimmed = body.trim();
    return bank.saveViz(
      renderVizLoading({ streaming: true, stableId: _getStreamingVizId('plot', trimmed) }),
    );
  });
  source = source.replace(/```(\w*)\n?([\s\S]*?)```/g, (_match, lang: string, code: string) => {
    const trimmed = code.trim();
    const isHtmlLang = lang === 'html' || lang === 'viz' || lang === 'svg';
    if (isHtmlLang || unlabeledHtml(lang, trimmed)) {
      return bank.saveViz(
        renderViz(trimmed, { stableId: _getStreamingVizId(lang || 'html', trimmed) }),
      );
    }
    const hljsLang = safeHljsLang(lang);
    const langAttr = hljsLang ? ' class="language-' + escAttr(hljsLang) + '"' : '';
    return bank.save('<pre><code' + langAttr + '>' + escHTML(trimmed) + '</code></pre>');
  });
  return source.replace(/```(\w*)\n?([\s\S]*)$/g, (_match, lang: string, body: string) => {
    const trimmed = body.trim();
    if (!trimmed)
      return bank.save(
        '<span style="color:var(--ui-text-tertiary);font-style:italic;font-size:0.9em">…</span>',
      );
    const isHtmlLang = lang === 'html' || lang === 'viz' || lang === 'svg';
    if (isHtmlLang) {
      return bank.saveViz(
        renderVizLoading({
          streaming: true,
          stableId: _getStreamingVizId(lang || 'html', trimmed),
        }),
      );
    }
    if (complete) {
      const hljsLang = safeHljsLang(lang);
      const langAttr = hljsLang ? ' class="language-' + escAttr(hljsLang) + '"' : '';
      return bank.save('<pre><code' + langAttr + '>' + escHTML(trimmed) + '</code></pre>');
    }
    return bank.save(
      '<div class="stream-code-pending"><div class="stream-code-pending-header">' +
        '<span class="stream-code-badge">' +
        escHTML(lang || 'code') +
        '</span>' +
        '<span class="stream-code-dots shimmer-text">…</span></div></div>',
    );
  });
}

/* A formula that cannot be typeset yet (KaTeX still loading, or the formula
   still streaming) holds its place with blank space of the formula's height:
   a display formula gets one quiet shimmer bar, an inline one a blank slot.
   No dots: the project bans dot ornaments. */
const PENDING_DISPLAY_MATH =
  '<div class="katex-display math-stream-placeholder" aria-hidden="true"><span class="math-pending-bar"></span></div>';
const PENDING_INLINE_MATH =
  '<span class="math-stream-placeholder" data-math-pending="inline" aria-hidden="true">\u200b</span>';

function replaceProgressiveDisplayMath(
  source: string,
  complete: boolean,
  bank: PlaceholderBank,
): string {
  const replaceClosed = (match: string, math: string) => {
    const html = renderStreamMath(math, true, false);
    return html === null ? match : bank.save(html);
  };
  const replaceOpen = (match: string, math: string) => {
    const html = renderStreamMath(math, true, true);
    if (html !== null) return bank.save(html);
    return complete ? match : bank.save(PENDING_DISPLAY_MATH);
  };
  source = source.replace(/\$\$([\s\S]+?)\$\$/g, replaceClosed);
  source = source.replace(/\\\[([\s\S]+?)\\\]/g, replaceClosed);
  source = source.replace(/\$\$([\s\S]+)$/g, replaceOpen);
  return source.replace(/\\\[([\s\S]+)$/g, replaceOpen);
}

/* KaTeX loads on demand, when the first formula arrives. For the frames
   until it lands, the live tail holds the formulas' places with the same
   quiet placeholder an unfinished formula uses, instead of painting their
   LaTeX source (with marked eating `\(` and turning `_` into emphasis).
   Only the live tail does this: a settled block keeps its source, so the
   text stays readable if KaTeX never loads; the KaTeX-ready repaint then
   typesets every block. */
function replacePendingMath(source: string, bank: PlaceholderBank): string {
  if (!hasMathDelimiters(source)) return source;
  const display = () => bank.save(PENDING_DISPLAY_MATH);
  const inline = () => bank.save(PENDING_INLINE_MATH);
  source = source.replace(/\$\$([\s\S]+?)\$\$/g, display);
  source = source.replace(/\\\[([\s\S]+?)\\\]/g, display);
  source = source.replace(/\$\$([\s\S]+)$/g, display);
  source = source.replace(/\\\[([\s\S]+)$/g, display);
  source = replaceInlineDollarMath(source, false, inline);
  source = source.replace(/\\\((.+?)\\\)/g, inline);
  source = source.replace(/\$([^\n$]+)$/g, (match, math: string) =>
    _looksLikeInlineMathTail(math.trim()) ? inline() : match,
  );
  return source.replace(/\\\(([^\n]+)$/g, inline);
}

function replaceProgressiveInlineMath(
  source: string,
  complete: boolean,
  bank: PlaceholderBank,
): string {
  source = replaceInlineDollarMath(source, false, (math: string) => {
    const html = renderStreamMath(math, false, false);
    return html === null ? null : bank.save(html);
  });
  source = source.replace(/\\\((.+?)\\\)/g, (match, math: string) => {
    const html = renderStreamMath(math, false, false);
    return html === null ? match : bank.save(html);
  });
  source = source.replace(/\$([^\n$]+)$/g, (match, math: string) => {
    if (complete || !_looksLikeInlineMathTail(math.trim())) return match;
    const html = renderStreamMath(math, false, true);
    if (html !== null) return bank.save(html);
    return bank.save(PENDING_INLINE_MATH);
  });
  /* The open `\(` tail: closed `\(…\)` spans were already converted, so
     everything up to the end of the line is the formula being typed. Its
     body almost always holds backslashes (`\frac{1}{z-`); excluding them
     left the source on screen, with marked eating the `\(`, until the
     closing `\)` arrived. */
  return source.replace(/\\\(((?:(?!\\\))[^\n])+)$/g, (match, math: string) => {
    const html = renderStreamMath(math, false, true);
    if (html !== null) return bank.save(html);
    return complete ? match : bank.save(PENDING_INLINE_MATH);
  });
}

function renderProgressiveMarkdown(source: string, bank: PlaceholderBank): string {
  const marked = getMarked();
  const html = marked
    ? marked.parse(source, { breaks: true, gfm: true })
    : '<p>' + escHTML(source).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
  return bank.restoreViz(sanitizeHtml(bank.restoreBlocks(html), { chineseProse: true }));
}

interface RenderMathInElementOpts {
  delimiters: Array<{ left: string; right: string; display: boolean }>;
  throwOnError: boolean;
  macros?: Record<string, string>;
  ignoredTags?: string[];
}

declare global {
  interface Window {
    renderMathInElement?: (el: Element, opts: RenderMathInElementOpts) => void;
  }
}

/* Recursion guard — scaffolds and <think> blocks re-enter the renderer
   with their inner content, and weak models can nest those arbitrarily.
   Past the cap the payload degrades to escaped text instead of blowing
   the stack. The counter is synchronous and try/finally-balanced, so it
   cannot leak across calls. */
const MAX_RENDER_DEPTH = 8;
let _renderDepth = 0;

/**
 * Streaming-safe renderer. Pass `{ complete: true }` when the text can no
 * longer grow (a settled block, a segment closed off by a tool row): the
 * end-of-input rules that are unsafe on a still-typing tail then run too, so
 * the output matches what formatMsg paints for the same text at finish.
 */
export function formatMsgProgressive(
  t: string | null | undefined,
  opts?: StreamingPreprocessOptions,
): string {
  if (!t) return '';
  if (_renderDepth >= MAX_RENDER_DEPTH) return '<p>' + escHTML(String(t)) + '</p>';
  _renderDepth += 1;
  try {
    /* RN-6: the tutor's <next-questions> block feeds the question chain and
       is never painted in the bubble, not even half-typed while streaming. */
    return _formatMsgProgressive(stripNextQuestions(String(t)), opts);
  } finally {
    _renderDepth -= 1;
  }
}

function _formatMsgProgressive(t: string, opts?: StreamingPreprocessOptions): string {
  let s = preprocessMarkdownForStreaming(t, opts);
  if (s.charCodeAt(s.length - 1) === 10) {
    s = s.slice(0, -1);
  }
  if (!s) return '';

  const bank = createPlaceholderBank();

  s = replaceProgressiveScaffolds(s, bank, !!opts?.complete);

  s = replaceProgressiveCodeBlocks(s, !!opts?.complete, bank);

  const katex = getKatex(s);
  const inlineCodeGuard = _stashInlineCode(s);
  s = inlineCodeGuard.text;

  if (typeof katex !== 'undefined') {
    s = replaceProgressiveDisplayMath(s, !!opts?.complete, bank);
    s = replaceProgressiveInlineMath(s, !!opts?.complete, bank);
  } else if (!opts?.complete) {
    s = replacePendingMath(s, bank);
  }

  s = inlineCodeGuard.restore(s);

  // GFM tables use the same renderer during streaming and at completion.
  // A loading replacement here discarded every visible row on each update.
  return renderProgressiveMarkdown(s, bank);
}

export function formatMsg(t: string | null | undefined): string {
  if (!t) return '';
  if (_renderDepth >= MAX_RENDER_DEPTH) return '<p>' + escHTML(String(t)) + '</p>';
  _renderDepth += 1;
  try {
    return _formatMsg(stripNextQuestions(String(t)));
  } finally {
    _renderDepth -= 1;
  }
}

function formatWithoutMarked(t: string): string {
  const fallbackViz: string[] = [];
  const saveFallbackViz = (html: string): string => {
    const id = fallbackViz.push(html) - 1;
    return 'XVIZFALLBACK' + id + 'X';
  };
  let raw = stripThinkingBlocks(preprocessMarkdown(t));
  raw = raw.replace(
    /```(viz|html|svg)\s*\n?([\s\S]*?)```/gi,
    (_match, lang: string, content: string) => {
      const trimmed = content.trim();
      return trimmed
        ? saveFallbackViz(renderViz(trimmed, { stableId: _getStreamingVizId(lang, trimmed) }))
        : '';
    },
  );
  raw = raw.replace(/```plot\s*\n?([\s\S]*?)```/gi, (_match, content: string) => {
    const trimmed = content.trim();
    return trimmed
      ? saveFallbackViz(renderPlot(trimmed, { stableId: _getStreamingVizId('plot', trimmed) }))
      : '';
  });
  raw = raw.replace(
    /```(viz|html|svg|plot)\s*\n?([\s\S]*?)$/i,
    (_match, lang: string, body: string) =>
      saveFallbackViz(
        renderVizLoading({
          streaming: true,
          stableId: _getStreamingVizId(lang, String(body || '').trim()),
        }),
      ),
  );
  const escaped = esc(raw).replace(
    /```(\w*)\r?\n?([\s\S]*?)```/g,
    (_match, _lang: string, code: string) => '<pre><code>' + esc(code.trim()) + '</code></pre>',
  );
  const fallbackHtml =
    '<p>' +
    escaped
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>') +
    '</p>';
  return sanitizeHtml(fallbackHtml, { chineseProse: true }).replace(
    /XVIZFALLBACK(\d+)X/g,
    (_match, id: string) => fallbackViz[parseInt(id, 10)] || '',
  );
}

function boundedScaffoldText(content: string): string {
  const text = stripTags(content).trim();
  return text.length > 300 ? text.slice(0, 300) + '…' : text;
}

function replaceSettledScaffolds(
  source: string,
  katex: ReturnType<typeof getKatex>,
  bank: PlaceholderBank,
): string {
  const labels: Record<ScaffoldTag, string> = {
    quiz: 'Quiz',
    example: 'Example',
    practice: 'Practice',
    definition: 'Definition',
    step: 'Step',
    flashcard: 'Flashcard',
    proof: 'Proof',
    theorem: 'Theorem',
    derivation: 'Derivation',
    'key-point': 'Key Point',
  };
  const mathScaffolds = new Set<ScaffoldTag>(['proof', 'theorem', 'key-point', 'derivation']);
  const tags = SCAFFOLD_TAGS.join('|');
  source = stripThinkingBlocks(source);
  source = replaceScaffoldMarkup(source, (match) => {
    const tag = match.tag;
    let text = boundedScaffoldText(match.inner);
    if (mathScaffolds.has(tag) && typeof katex !== 'undefined') {
      text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_mathMatch, math: string) => {
        try {
          return bank.save(
            katex.renderToString(math.trim(), {
              displayMode: true,
              throwOnError: false,
              macros: KATEX_MACROS,
            }),
          );
        } catch {
          return bank.save('<pre>' + esc('$$' + math + '$$') + '</pre>');
        }
      });
      text = replaceInlineDollarMath(text, false, (math: string) => {
        try {
          return bank.save(
            katex.renderToString(math.trim(), {
              displayMode: false,
              throwOnError: false,
              macros: KATEX_MACROS,
            }),
          );
        } catch {
          return bank.save('<code>' + esc('$' + math + '$') + '</code>');
        }
      });
    }
    const label = '[' + labels[tag] + ']';
    return bank.save(
      '<div class="scaffold-stream"><span class="scaffold-stream-label">' +
        label +
        '</span>' +
        esc(text) +
        '</div>',
    );
  });
  return replaceDanglingScaffoldOutsideMarkdownCode(
    source,
    new RegExp('<(' + tags + ')\\b[^>]*>([\\s\\S]*?)$', 'gi'),
    (match) =>
      bank.containsBlockPlaceholder(match[0])
        ? escHTML(match[0])
        : bank.save(
            '<span class="scaffold-stream scaffold-stream-unclosed">…' +
              esc(match[1].toLowerCase()) +
              '…</span>',
          ),
  );
}

function replaceSettledCodeBlocks(source: string, bank: PlaceholderBank): string {
  source = source.replace(/^```(?:viz|html|svg)\s*$/m, '```viz\n');
  source = source.replace(/```mermaid\s*\n?([\s\S]*?)```/g, (_match, code: string) => {
    const trimmed = code.trim();
    return trimmed
      ? bank.saveViz(renderMermaid(trimmed, { stableId: _getStreamingVizId('mermaid', trimmed) }))
      : '';
  });
  source = source.replace(/```mermaid\s*\n?([\s\S]*?)$/g, (_match, body: string) =>
    bank.saveViz(
      renderVizLoading({ stableId: _getStreamingVizId('mermaid', String(body || '').trim()) }),
    ),
  );
  source = source.replace(
    /```(viz|html|svg)\s*\n?([\s\S]*?)```/g,
    (_match, lang: string, content: string) => {
      const trimmed = content.trim();
      return trimmed
        ? bank.saveViz(renderViz(trimmed, { stableId: _getStreamingVizId(lang, trimmed) }))
        : '';
    },
  );
  source = source.replace(
    /```(viz|html|svg)\s*\n?([\s\S]*?)$/g,
    (_match, lang: string, body: string) =>
      bank.saveViz(
        renderVizLoading({ stableId: _getStreamingVizId(lang, String(body || '').trim()) }),
      ),
  );
  source = source.replace(/```plot\s*\n?([\s\S]*?)```/g, (_match, spec: string) => {
    const trimmed = spec.trim();
    return trimmed
      ? bank.saveViz(renderPlot(trimmed, { stableId: _getStreamingVizId('plot', trimmed) }))
      : '';
  });
  source = source.replace(/```plot\s*\n?([\s\S]*?)$/g, (_match, body: string) =>
    bank.saveViz(
      renderVizLoading({ stableId: _getStreamingVizId('plot', String(body || '').trim()) }),
    ),
  );
  return source.replace(/```(\w*)\n?([\s\S]*?)```/g, (_match, lang: string, code: string) => {
    const trimmed = code.trim();
    const isHtmlLang = lang === 'html' || lang === 'viz' || lang === 'svg';
    if (isHtmlLang || unlabeledHtml(lang, trimmed)) {
      return bank.saveViz(
        renderViz(trimmed, { stableId: _getStreamingVizId(lang || 'html', trimmed) }),
      );
    }
    const hljsLang = safeHljsLang(lang);
    const langAttr = hljsLang ? ' class="language-' + escAttr(hljsLang) + '"' : '';
    return bank.save('<pre><code' + langAttr + '>' + escHTML(trimmed) + '</code></pre>');
  });
}

function replaceSettledMath(
  source: string,
  katex: ReturnType<typeof getKatex>,
  bank: PlaceholderBank,
): string {
  if (typeof katex === 'undefined') return source;
  source = source.replace(/\$\$([\s\S]+?)\$\$/g, (match, math: string) => {
    const html = renderStreamMath(math, true, false);
    return html === null ? match : bank.save(html);
  });
  source = source.replace(/\\\[([\s\S]+?)\\\]/g, (match, math: string) => {
    const html = renderStreamMath(math, true, false);
    return html === null ? match : bank.save(html);
  });
  source = source.replace(/\$\$([\s\S]+?)$/g, (match, math: string) => {
    const html = renderStreamMath(math, true, true);
    return html === null ? match : bank.save(html);
  });
  source = source.replace(/\\\[([\s\S]+?)$/g, (match, math: string) => {
    const html = renderStreamMath(math, true, true);
    return html === null ? match : bank.save(html);
  });
  source = replaceInlineDollarMath(source, true, (math: string) => {
    const html = renderStreamMath(math, false, false);
    return html === null ? null : bank.save(html);
  });
  return source.replace(/\\\(([\s\S]+?)\\\)/g, (match, math: string) => {
    const html = renderStreamMath(math, false, false);
    return html === null ? match : bank.save(html);
  });
}

function applyAutoRenderedMath(html: string, bank: PlaceholderBank): string {
  if (
    typeof window === 'undefined' ||
    typeof window.renderMathInElement !== 'function' ||
    typeof document === 'undefined'
  )
    return bank.restoreViz(sanitizeHtml(html, { chineseProse: true }));

  /* Sanitize before detached parsing so hostile markup cannot start resource loads. */
  const clean = sanitizeHtml(html, { chineseProse: true });
  if (!/\$|\\\(|\\\[/.test(clean)) return bank.restoreViz(clean);
  try {
    const host = document.createElement('div');
    // dom-html: parse — detached probe host for the math walk
    host.innerHTML = clean;
    window.renderMathInElement(host, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true },
      ],
      throwOnError: false,
      macros: KATEX_MACROS,
      ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'annotation'],
    });
    html = host.innerHTML;
  } catch (error) {
    console.warn('[formatMsg] auto-render pass skipped:', error && (error as Error).message);
  }
  return bank.restoreViz(sanitizeHtml(html, { chineseProse: true }));
}

function finishMarkedMessage(source: string, bank: PlaceholderBank): string {
  const marked = getMarked();
  if (!marked) return '';
  const html = bank.restoreBlocks(sanitizeUrls(marked.parse(source, { breaks: true, gfm: true })));
  return applyAutoRenderedMath(html, bank);
}

function _formatMsg(t: string): string {
  const marked = getMarked();
  const katex = getKatex(t);
  /* Markdown and math are independent capabilities. If KaTeX is missing
     because its optional CDN script failed, we must still run marked so
     structural Markdown such as `---` remains a horizontal rule instead of
     falling back to escaped plain text. Math delimiters can remain literal
     until KaTeX becomes available. */
  if (typeof marked === 'undefined') return formatWithoutMarked(t);
  const bank = createPlaceholderBank();

  let procT = String(t ?? '');
  procT = procT.replace(/&lt;think&gt;/g, '<think>').replace(/&lt;\/think&gt;/g, '</think>');
  procT = stripChatArtifacts(procT);
  procT = preprocessMarkdown(procT);

  procT = replaceSettledScaffolds(procT, katex, bank);

  procT = replaceSettledCodeBlocks(procT, bank);

  const inlineCodeGuard = _stashInlineCode(procT);
  procT = inlineCodeGuard.text;
  procT = replaceSettledMath(procT, katex, bank);

  procT = inlineCodeGuard.restore(procT);
  return finishMarkedMessage(procT, bank);
}

/* Copy controls are wired after Markdown module initialization. */

export { sanitizeHtml };
export { installCodeBlockCopy };
export { _looksLikeNumericMath, replaceInlineDollarMath };
export { findLastUserMessage, stripMarkdown } from './markdownText.ts';

if (typeof window !== 'undefined') {
  installCodeBlockCopy();
}
