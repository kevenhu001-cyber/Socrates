import { escapeCurrencyDollars, normalizeMathDelimiters } from '@assistant-ui/react-markdown';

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

/** Map prose around fenced code without touching the code itself. */
function outsideCodeFences(source: string, transform: (text: string, tail: boolean) => string) {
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
    // Fences may sit inside list items or block quotes, so their markers can
    // carry container prefixes. A backtick fence rejects backticks in its
    // info string, which keeps ```code``` spans out of fence mode. CRLF input
    // leaves a trailing \r that `.*` cannot reach but `[^\n]` can.
    const marker =
      /^(?:(?: {0,3}(?:(?:[-+*]|\d{1,9}[.)]) {1,4}|> ?)))* {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(
        line,
      );
    if (marker && !(marker[1]![0] === '`' && marker[2]!.includes('`'))) {
      if (!fence) {
        flush();
        fence = marker[1]![0]!;
        fenceLength = marker[1]!.length;
        output.push(line);
      } else if (
        marker[1]![0] === fence &&
        marker[1]!.length >= fenceLength &&
        !marker[2]!.trim()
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

function streamingTail(line: string) {
  const dollars = [...line.matchAll(/(?<!\\)\$/g)];
  const last = dollars.at(-1)?.index;
  if (last != null && dollars.length % 2 && !/^\d/.test(line.slice(last + 1))) {
    return line.slice(0, last) + '⋯';
  }
  return line.replace(/(?<!\\)\\(?:\(|\[)(?:(?!\\[)\]]).)*$/, '⋯');
}

/** GFM delimiter rows look like `| --- | :-: |`; anything else is prose. */
function isTableDelimiter(line: string) {
  if (/^(?: {4}|\t)/.test(line)) return false;
  const text = line.trim();
  return text.includes('|') && text.includes('-') && /^[|:\s-]+$/.test(text);
}

/** Lines covered by a multiline backtick code span keep literal `$$` text.
 * Spans cannot cross a blank line, and an unclosed opener is literal prose,
 * so only spans that actually close protect their lines. */
function codeSpanLines(lines: string[]) {
  const inside = new Uint8Array(lines.length);
  const spans: Array<readonly [number, number]> = [];
  let open = 0;
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.trim() === '') {
      open = 0;
      start = -1;
      continue;
    }
    // Indented code keeps its backticks literal, but an open span still
    // counts them: continuation lines are paragraph content.
    if (open === 0 && /^(?: {4}|\t)/.test(line)) continue;
    for (const match of line.matchAll(/`+/g)) {
      const length = match[0].length;
      if (open === 0) {
        open = length;
        start = index;
      } else if (length === open) {
        if (index > start) spans.push([start, index]);
        open = 0;
        start = -1;
      }
    }
  }
  for (const [from, to] of spans) inside.fill(1, from, to + 1);
  return inside;
}

/** Only wrap genuinely bare AMS environments. Bracket displays have already
 * been normalized; remark-math needs both fences on their own lines. */
function prepareDisplayBlocks(prose: string, streaming: boolean) {
  const lines = prose.split('\n');
  const codeLines = codeSpanLines(lines);
  const output: string[] = [];
  let display: { start: number; indent: string } | undefined;
  let table = false;
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index]!;
    const spanStart = codeLines[index] === 1;
    // GFM rows keep compact math inline: a display fence would end the table.
    let tableRow = false;
    if (!display) {
      if (spanStart || /^(?: {4}|\t)/.test(line)) {
        table = false;
      } else {
        const hasPipe = line.includes('|');
        tableRow = table ? hasPipe : hasPipe && isTableDelimiter(lines[index + 1] ?? '');
        table = tableRow;
      }
    }
    // Preserve list indentation added by normalizeMathDelimiters. The marker
    // allows only 1-4 spaces so deeper indents stay literal code, and the
    // negated class keeps a CRLF carriage return inside the match.
    const opening =
      !display &&
      !spanStart &&
      !tableRow &&
      /^( {0,3}(?:(?:[-+*]|\d{1,9}[.)]) {1,4})?)\$\$(?!\$)([^\n]*)$/.exec(line);
    if (opening) {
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
    if (spanStart) {
      output.push(line);
      continue;
    }
    // Until a matching \] arrives, the delimiter normalizer leaves \[
    // untouched. Hide only the unfinished display, never the previous text.
    const pending = streaming && !line.includes('\x60');
    if (pending) {
      const bracket = line.search(/(?<!\\)\\\[\s*$/);
      if (bracket >= 0) {
        output.push(line.slice(0, bracket) + '⋯');
        break;
      }
    }
    const opener = /^\\begin\{([A-Za-z*]+)\}/.exec(line)?.[1];
    if (opener && bareMathEnvironments.has(opener)) {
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
    }
    const tail = pending && index === lines.length - 1;
    output.push(tail ? streamingTail(line) : line);
  }
  if (streaming && display) output.splice(display.start, output.length, display.indent + '⋯');
  return output.join('\n');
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

/** Normalize common model-authored LaTeX before KaTeX sees it. */
export function repairMathEnvironments(source: string, streaming = false) {
  return outsideCodeFences(source, (prose, tail) =>
    prepareDisplayBlocks(prose, streaming && tail).replace(
      /(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$|(?<!\\)\$(?!\$)([^\n$]*?)(?<!\\)\$/g,
      (_match, display: string | undefined, inline: string | undefined) =>
        display != null
          ? '$$' + repairMathCommands(display) + '$$'
          : '$' + repairMathCommands(inline ?? '') + '$',
    ),
  );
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
  return repairMathEnvironments(prose, streaming);
}
