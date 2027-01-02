import { escapeCurrencyDollars, normalizeMathDelimiters } from '@assistant-ui/react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

// Keep textbook shorthand compatible with the original tutor, without
// redefining native commands such as \div. Never share mutable KaTeX macros.
export function mathOptions() {
  return {
    trust: false,
    throwOnError: false,
    maxExpand: 800,
    maxSize: 40,
    macros: {
      '\\R': '\\mathbb{R}',
      '\\N': '\\mathbb{N}',
      '\\Z': '\\mathbb{Z}',
      '\\Q': '\\mathbb{Q}',
      '\\C': '\\mathbb{C}',
      '\\dd': '\\mathrm{d}',
      '\\pd': '\\partial',
      '\\eps': '\\varepsilon',
      '\\grad': '\\nabla',
      '\\curl': '\\operatorname{curl}',
      '\\laplacian': '\\nabla^2',
      '\\E': '\\mathbb{E}',
      '\\Var': '\\operatorname{Var}',
      '\\Cov': '\\operatorname{Cov}',
      '\\rank': '\\operatorname{rank}',
      '\\tr': '\\operatorname{tr}',
      '\\argmin': '\\operatorname{argmin}',
      '\\argmax': '\\operatorname{argmax}',
      '\\norm': '\\lVert #1 \\rVert',
      '\\abs': '\\lvert #1 \\rvert',
      '\\inner': '\\langle #1,#2 \\rangle',
    },
  };
}

const mathEnvironmentNames = new Map([
  ['align', 'aligned'],
  ['align*', 'aligned'],
  ['eqnarray', 'aligned'],
  ['eqnarray*', 'aligned'],
  ['equation', 'aligned'],
  ['equation*', 'aligned'],
  ['gather', 'gathered'],
  ['gather*', 'gathered'],
  ['multline', 'gathered'],
  ['multline*', 'gathered'],
]);

const bareMathEnvironments = new Set([
  'align',
  'align*',
  'aligned',
  'eqnarray',
  'eqnarray*',
  'equation',
  'equation*',
  'gather',
  'gather*',
  'gathered',
  'multline',
  'multline*',
  'cases',
]);

/** Match a fenced-code marker behind optional list/blockquote containers.
 * Prefixes are scanned once per line so spaced divider rows cannot trigger
 * regex backtracking. A backtick fence rejects backticks in its info string,
 * which keeps ```code``` spans out of fence mode. CRLF input leaves a
 * trailing \r that `.*` cannot reach but `[^\n]` can. */
function fenceMarker(line: string) {
  let rest = line;
  for (;;) {
    const container = /^ {0,3}(?:(?:[-+*]|\d{1,9}[.)])( +)|> ?)/.exec(rest);
    if (!container) break;
    const spaces = container[1] ?? '';
    // Past four spaces a list marker pads with a single space and the rest
    // is indented code, so only one space belongs to the container.
    const keep = spaces.length > 4 ? spaces.length - 1 : 0;
    rest = rest.slice(container[0].length - keep);
  }
  const marker = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(rest);
  return marker && !(marker[1]![0] === '`' && marker[2]!.includes('`'))
    ? { fence: marker[1]!, info: marker[2]! }
    : undefined;
}

/** Map prose around fenced code without touching the code itself. */
export function outsideCodeFences(source: string, transform: (text: string, tail: boolean) => string) {
  const lines = source.split('\n');
  const output: string[] = [];
  let pending: string[] = [];
  let fence = '';
  let fenceLength = 0;
  const flush = (tail = false) => {
    if (pending.length) output.push(transform(pending.join('\n'), tail));
    pending = [];
  };
  for (const line of lines) {
    const marker = fenceMarker(line);
    if (marker) {
      if (!fence) {
        flush();
        fence = marker.fence[0]!;
        fenceLength = marker.fence.length;
        output.push(line);
      } else if (
        marker.fence[0] === fence &&
        marker.fence.length >= fenceLength &&
        !marker.info.trim()
      ) {
        fence = '';
        fenceLength = 0;
        output.push(line);
      } else {
        output.push(line);
      }
    } else if (fence) {
      output.push(line);
    } else {
      pending.push(line);
    }
  }
  flush(true);
  return output.join('\n');
}

function streamingTail(line: string, ranges: Array<readonly [number, number]> | undefined) {
  let open = -1;
  let width = 0;
  for (const match of line.matchAll(/\$+/g)) {
    if (isEscaped(line, match.index) || inCodeSpan(ranges, match.index)) continue;
    if (open < 0) {
      open = match.index;
      width = match[0].length;
    } else if (match[0].length === width) open = -1;
  }
  if (open >= 0 && (width > 1 || !/^\d/.test(line.slice(open + 1)))) {
    return line.slice(0, open) + '⋯';
  }
  return line;
}

// A GFM table can be inside one or several blockquotes. Keep the quote
// markers in the original line; only ignore them when recognizing the table.
function tableContainer(line: string) {
  const prefix = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? '';
  return { depth: (prefix.match(/>/g) ?? []).length, content: line.slice(prefix.length) };
}

/** GFM delimiter rows look like `| --- | :-: |`; anything else is prose. */
function isTableDelimiter(line: string) {
  if (/^(?: {4}|\t)/.test(line)) return false;
  const text = line.trim();
  return text.includes('|') && text.includes('-') && /^[|:\s-]+$/.test(text);
}

/** True when `col` sits inside a code span: only an odd run of backslashes
 * escapes the opener. Inside a span backslashes are literal, so closers
 * count every run. */
function isEscaped(line: string, col: number) {
  let slashes = 0;
  for (let index = col - 1; index >= 0 && line[index] === '\\'; index -= 1) slashes += 1;
  return slashes % 2 === 1;
}

/** Column ranges covered by backtick code spans, per line. Only
 * spans that actually close protect anything: an unclosed opener is literal
 * prose, and spans cannot cross a blank line. */
function codeSpanRanges(lines: string[], nestedRows?: ReadonlySet<number>) {
  const ranges: Array<Array<readonly [number, number]> | undefined> = new Array(lines.length);
  const mark = (line: number, from: number, to: number) => {
    (ranges[line] ??= []).push([from, to]);
  };
  let open = 0;
  let startLine = -1;
  let startCol = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.trim() === '') {
      open = 0;
      startLine = -1;
      continue;
    }
    // Indented code keeps its backticks literal, but an open span still
    // counts them: continuation lines are paragraph content.
    if (open === 0 && /^(?: {4}|\t)/.test(line) && !nestedRows?.has(index)) continue;
    for (const match of line.matchAll(/`+/g)) {
      const run = match[0];
      const col = match.index ?? 0;
      if (open === 0) {
        if (isEscaped(line, col)) continue;
        open = run.length;
        startLine = index;
        startCol = col;
      } else if (run.length === open) {
        if (index === startLine) {
          mark(index, startCol, col + run.length);
        } else {
          mark(startLine, startCol, lines[startLine]!.length);
          for (let middle = startLine + 1; middle < index; middle += 1) {
            mark(middle, 0, lines[middle]!.length);
          }
          mark(index, 0, col + run.length);
        }
        open = 0;
        startLine = -1;
      }
    }
  }
  return ranges;
}

function inCodeSpan(ranges: Array<readonly [number, number]> | undefined, col: number) {
  return ranges?.some(([from, to]) => col >= from && col < to) ?? false;
}

/** GFM consumes bare pipes before math parsing. Preserve a single bar in
 * math mode and use KaTeX's text-mode symbol inside text/font groups.
 * Empty braces terminate the text command without swallowing nearby spaces. */
function escapeMathCellBars(body: string, lineOffset: number, ranges: Array<readonly [number, number]> | undefined) {
  const textGroups: boolean[] = [];
  return body.replace(/\\(?:text(?:rm|sf|tt|normal|bf|md|it|up)?|emph)\s*\{|\\[a-zA-Z]+|\\.|[{}|]/g, (token, column: number) => {
    if (inCodeSpan(ranges, lineOffset + column)) return token;
    if (token.startsWith('\\') && token.endsWith('{') && token.length > 2) {
      textGroups.push(true);
    } else if (token === '{') {
      textGroups.push(textGroups.at(-1) ?? false);
    } else if (token === '}') {
      textGroups.pop();
    } else if (token === '|') {
      return textGroups.at(-1) ? '\\textbar{}' : '\\vert ';
    }
    return token;
  });
}

function protectTableMathBars(line: string, ranges: Array<readonly [number, number]> | undefined) {
  let open = -1;
  let width = 0;
  let copied = 0;
  let result = '';
  for (const match of line.matchAll(/\$+/g)) {
    const index = match.index;
    if (isEscaped(line, index) || inCodeSpan(ranges, index)) continue;
    if (open < 0) {
      open = index + match[0].length;
      width = match[0].length;
    } else if (match[0].length === width) {
      const body = line.slice(open, index);
      result += line.slice(copied, open) + escapeMathCellBars(body, open, ranges);
      copied = index;
      open = -1;
    }
  }
  return result + line.slice(copied);
}

// A list's continuation indentation belongs to its container, not to an
// indented code block. Ask the same Markdown parser used by the renderer
// to distinguish the two only when a deeply indented delimiter is present.
const nestedTableParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
type MarkdownBranch = {
  type: string;
  position?: { start: { line: number }; end: { line: number } };
  children?: MarkdownBranch[];
};

function nestedTableRows(lines: string[]) {
  const deepDelimiter = (line: string) => {
    if (!line.includes('|') || !line.includes('-')) return false;
    const { content } = tableContainer(line);
    return /^(?: {4}|\t)/.test(content) && isTableDelimiter(content.trimStart());
  };
  if (!lines.some(deepDelimiter)) return undefined;
  // This is only a probe: a math pipe in the header would otherwise prevent
  // the parser from recognizing a valid table. Never emit this trial text.
  const probe = lines.map(line => line.includes('|') && line.includes('$')
    ? protectTableMathBars(line, undefined) : line).join('\n');
  const found = new Set<number>();
  const pending: MarkdownBranch[] = [nestedTableParser.parse(probe)];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === 'table' && node.position) {
      const start = node.position.start.line - 1;
      const end = node.position.end.line - 1;
      if (lines.slice(start, end + 1).some(deepDelimiter))
        for (let row = start; row <= end; row++) found.add(row);
    } else if (node.children) pending.push(...node.children);
  }
  return found;
}

/** Only wrap genuinely bare AMS environments. Bracket displays have already
 * been normalized; remark-math needs both fences on their own lines. */
function prepareDisplayBlocks(prose: string, streaming: boolean) {
  const lines = prose.split('\n');
  const nestedRows = nestedTableRows(lines);
  const codeRanges = codeSpanRanges(lines, nestedRows);
  const outputNestedRows = new Set<number>();
  const output: string[] = [];
  let display: { start: number; indent: string } | undefined;
  let table = false;
  let tableDepth = 0;
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index]!;
    const spanStart = inCodeSpan(codeRanges[index], 0);
    // GFM rows keep compact math inline: a display fence would end the table.
    let tableRow = false;
    if (!display) {
      const current = tableContainer(line);
      if (nestedRows?.has(index)) {
        tableRow = !spanStart;
        table = false;
      } else if (spanStart || /^(?: {4}|\t)/.test(current.content)) {
        table = false;
      } else {
        const hasPipe = current.content.includes('|');
        const next = tableContainer(lines[index + 1] ?? '');
        tableRow = hasPipe && (
          (table && tableDepth === current.depth) ||
          (next.depth === current.depth && isTableDelimiter(next.content))
        );
        table = tableRow;
        tableDepth = current.depth;
      }
    }
    // Preserve list indentation added by normalizeMathDelimiters. The marker
    // allows only 1-4 spaces so deeper indents stay literal code, and the
    // negated class keeps a CRLF carriage return inside the match.
    const opening =
      !display && !tableRow &&
      /^( {0,3}(?:(?:[-+*]|\d{1,9}[.)]) {1,4})?)\$\$(?!\$)([^\n]*)$/.exec(line);
    // A `$$` opener inside a code span is literal text; one before the span
    // still gets its display formatting.
    const openingInSpan =
      !!opening && inCodeSpan(codeRanges[index], opening[1]!.length);
    if (opening && !openingInSpan) {
      const prefix = opening[1]!;
      const indent = ' '.repeat(prefix.length);
      display = { start: output.length, indent };
      output.push(prefix + '$$');
      line = opening[2]!.trim() ? indent + opening[2] : '';
    }
    if (display) {
      // Compact and multiline displays share the same closer. Move any
      // trailing sentence out of the math node, without dropping its text.
      const end = line.search(/(?<!\\)\$\$(?!\$)/);
      if (end === -1) {
        if (line || !opening) output.push(line);
        continue;
      }
      const body = line.slice(0, end);
      const after = line.slice(end + 2).trimStart();
      if (body.trim()) output.push(body);
      output.push(display.indent + '$$');
      if (after.trim()) output.push(display.indent + after);
      display = undefined;
      continue;
    }
    // Bracketed expressions can start on the same line as prose and span
    // several deltas. Normalization already handled complete pairs.
    if (streaming) {
      const pending = [...line.matchAll(/\\[[(]/g)].find(
        (match) => !isEscaped(line, match.index) && !inCodeSpan(codeRanges[index], match.index),
      );
      if (pending) {
        const prefix = line.slice(0, pending.index);
        const block = pending[0] === '\\[' && /^ {0,3}(?:(?:[-+*]|\d{1,9}[.)]) {1,4})?$/.test(prefix);
        output.push(prefix + (block ? '$$' : '⋯'));
        break;
      }
    }
    const opener = /^\\begin\{([A-Za-z*]+)\}/.exec(line)?.[1];
    if (!spanStart && opener && bareMathEnvironments.has(opener)) {
      let closing = index;
      while (closing < lines.length && closing - index <= 80) {
        const candidate = lines[closing]!;
        if (candidate.includes('$')) break;
        if (candidate.includes('\\end{' + opener + '}')) {
          output.push('$$', ...lines.slice(index, closing + 1), '$$');
          index = closing;
          closing = -1;
          break;
        }
        closing += 1;
      }
      if (closing === -1) continue;
      if (streaming && closing === lines.length) {
        output.push('$$');
        break;
      }
    }
    const tail = streaming && index === lines.length - 1;
    const ready = tail ? streamingTail(line, codeRanges[index]) : line;
    if (nestedRows?.has(index)) outputNestedRows.add(output.length);
    output.push(tableRow ? protectTableMathBars(ready, codeRanges[index]) : ready);
  }
  // Keep the opening fence (including a list marker) for the pending block.
  // The streaming remark plugin reserves its display height without parsing TeX.
  if (streaming && display) output.length = display.start + 1;
  return { prepared: output.join('\n'), nestedRows: outputNestedRows };
}

function repairMathCommands(source: string) {
  return source
    .replace(/\\(begin|end)\{([A-Za-z*]+)\}/g, (match, kind: string, name: string) => {
      const replacement = mathEnvironmentNames.get(name);
      return replacement ? `\\${kind}{${replacement}}` : match;
    })
    .replace(/\\(?:label\s*\{[^{}]*\}|nonumber\b|notag\b)/g, '')
    .replace(/\\tag\*?\s*\{([^{}]*)\}/g, (_match, tag: string) => `\\qquad(${tag})`);
}

function repairProseMath(source: string) {
  return source.replace(
    /(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$|(?<!\\)\$(?!\$)([^\n$]*?)(?<!\\)\$/g,
    (_match, display: string | undefined, inline: string | undefined) =>
      display != null
        ? '$$' + repairMathCommands(display) + '$$'
        : '$' + repairMathCommands(inline ?? '') + '$',
  );
}

/** Normalize common model-authored LaTeX before KaTeX sees it. */
export function repairMathEnvironments(source: string, streaming = false) {
  return outsideCodeFences(source, (prose, tail) => {
    const { prepared, nestedRows } = prepareDisplayBlocks(prose, streaming && tail);
    // Recompute ranges after inserting display fences. A dollar inside a
    // literal code example must not pair with a dollar in the surrounding prose.
    const lines = prepared.split('\n');
    const ranges = codeSpanRanges(lines, nestedRows);
    let offset = 0;
    let copied = 0;
    let result = '';
    for (const [index, line] of lines.entries()) {
      for (const [from, to] of ranges[index] ?? []) {
        result += repairProseMath(prepared.slice(copied, offset + from));
        result += line.slice(from, to);
        copied = offset + to;
      }
      offset += line.length + 1;
    }
    return result + repairProseMath(prepared.slice(copied));
  });
}

export function mathText(raw: string, streaming = false) {
  if (!/[$\\]|\[\/(?:math|inline)\]/.test(raw)) return raw;
  const normalized = normalizeMathDelimiters(raw);
  // The currency classifier understands a space before the next $ but treats
  // "10；" in "$10；\(x\)" as a formula. Give prices a temporary boundary
  // before a neighboring expression. Keep code, punctuation and spacing intact.
  // Limit this to a neighboring TeX pair, not a number like $10，$ followed by prose.
  const priceGap = /(\$\d[\d,.]*[，。；：！？．])( *)(?=\$[A-Za-z\\({+-][^$\n]*\$(?![\dA-Za-z]))/g;
  const spaced = normalized.replace(priceGap, '$1 $2');
  const escaped = escapeCurrencyDollars(spaced);
  const prose =
    spaced === normalized
      ? escaped
      : escaped.replace(priceGap, (_, price: string, gap: string) => price + gap.slice(1));
  // The currency pass escapes an unfinished $2x or $2\pi as a price.
  // Only reconsider its final, newly escaped dollar with evidence of math.
  // Leave actual prices, explicit escapes and code examples untouched.
  if (streaming && escaped !== spaced) {
    const start = normalized.lastIndexOf('$');
    const tail = normalized.slice(start);
    if (
      /^\$\d+(?:\.\d+)?(?:\s*[=^_\\]|[a-zA-Z](?![a-zA-Z]))/.test(tail) &&
      !/[\n`]/.test(tail) &&
      !isEscaped(normalized, start) &&
      prose.endsWith('\\' + tail)
    ) {
      const preview = outsideCodeFences(prose, (text, last) =>
        last && text.endsWith('\\' + tail) ? text.slice(0, -tail.length - 1) + '⋯' : text,
      );
      return repairMathEnvironments(preview, true);
    }
  }
  return repairMathEnvironments(prose, streaming);
}
