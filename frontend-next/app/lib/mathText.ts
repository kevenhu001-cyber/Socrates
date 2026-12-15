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
function outsideCodeFences(source: string, transform: (text: string) => string) {
  const lines = source.split('\n');
  const output: string[] = [];
  let pending: string[] = [];
  let fence = '';
  let fenceLength = 0;
  const flush = () => {
    if (pending.length) output.push(transform(pending.join('\n')));
    pending = [];
  };
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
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
  flush();
  return output.join('\n');
}

/** Some model providers omit display delimiters around a complete AMS block. */
function wrapBareMathEnvironments(source: string) {
  const lines = source.split('\n');
  const output: string[] = [];
  let fence = '';
  let fenceLength = 0;
  let display = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) {
        fence = marker[1]![0]!;
        fenceLength = marker[1]!.length;
      } else if (
        marker[1]![0] === fence &&
        marker[1]!.length >= fenceLength &&
        !marker[2]!.trim()
      ) {
        fence = '';
        fenceLength = 0;
      }
      output.push(line);
      continue;
    }
    if (fence) {
      output.push(line);
      continue;
    }
    if (/^ {0,3}\$\$\s*$/.test(line)) {
      display = !display;
      output.push(line);
      continue;
    }
    const opener = !display ? /^\\begin\{([A-Za-z*]+)\}/.exec(line)?.[1] : undefined;
    if (opener && bareMathEnvironments.has(opener)) {
      let closing = index;
      while (closing < lines.length && closing - index <= 80) {
        const candidate = lines[closing]!;
        if (closing > index && /^ {0,3}(`{3,}|~{3,})/.test(candidate)) break;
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
    output.push(line);
  }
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
export function repairMathEnvironments(source: string) {
  return outsideCodeFences(source, (prose) =>
    prose.replace(
      /(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$|(?<!\\)\$(?!\$)([^\n$]*?)(?<!\\)\$/g,
      (_match, display: string | undefined, inline: string | undefined) =>
        display != null
          ? '$$' + repairMathCommands(display) + '$$'
          : '$' + repairMathCommands(inline ?? '') + '$',
    ),
  );
}

export function mathText(raw: string, streaming = false) {
  if (!/[$\\]|\[math\]/.test(raw)) return raw;
  const text = repairMathEnvironments(
    escapeCurrencyDollars(normalizeMathDelimiters(wrapBareMathEnvironments(raw))),
  );
  let fence = '';
  let display = false;
  let opening = -1;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker && !display) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = '';
      continue;
    }
    if (fence) continue;
    if (/^ {0,3}\$\$\s*$/.test(line)) {
      display = !display;
      opening = display ? i : -1;
      continue;
    }
    if (display) continue;
    const single = /^ {0,3}\$\$([^$]+)\$\$\s*$/.exec(line);
    if (single) lines[i] = '$$\n' + single[1] + '\n$$';
    else if (streaming && i === lines.length - 1 && !line.includes('\x60')) {
      const dollars = [...line.matchAll(/(?<!\\)\$/g)];
      const last = dollars.at(-1)?.index;
      if (last != null && dollars.length % 2 && !/^\d/.test(line.slice(last + 1))) {
        lines[i] = line.slice(0, last) + '⋯';
      } else if (line.startsWith('$$') && dollars.length === 2) lines[i] = '⋯';
      else lines[i] = line.replace(/\\(?:\(|\[)(?:(?!\\[)\]]).)*$/, '⋯');
    }
  }
  if (streaming && opening >= 0) lines.splice(opening, lines.length, '⋯');
  return lines.join('\n');
}
