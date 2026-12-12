import { escapeCurrencyDollars, normalizeMathDelimiters } from '@assistant-ui/react-markdown';

// Keep textbook shorthand compatible with the original tutor, without
// redefining native commands such as \div. Never share mutable KaTeX macros.
export function mathOptions() {
  return {
    trust: false, maxExpand: 800, maxSize: 40,
    macros: {
      '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\C': '\\mathbb{C}',
      '\\dd': '\\mathrm{d}', '\\pd': '\\partial', '\\eps': '\\varepsilon', '\\grad': '\\nabla',
      '\\curl': '\\operatorname{curl}', '\\laplacian': '\\nabla^2', '\\E': '\\mathbb{E}',
      '\\Var': '\\operatorname{Var}', '\\Cov': '\\operatorname{Cov}', '\\rank': '\\operatorname{rank}',
      '\\tr': '\\operatorname{tr}', '\\argmin': '\\operatorname{argmin}', '\\argmax': '\\operatorname{argmax}',
      '\\norm': '\\lVert #1 \\rVert', '\\abs': '\\lvert #1 \\rvert', '\\inner': '\\langle #1,#2 \\rangle',
    },
  };
}

export function mathText(raw: string, streaming = false) {
  if (!/[$\\]|\[math\]/.test(raw)) return raw;
  const text = escapeCurrencyDollars(normalizeMathDelimiters(raw));
  let fence = '';
  let display = false;
  let opening = -1;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker && !display) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = '';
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
