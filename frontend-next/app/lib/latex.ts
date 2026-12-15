/**
 * The label-side half of the legacy LaTeX heuristics: enough to recognise a
 * math label in chart text without pulling in the whole KaTeX pipeline. The
 * renderer typesets the label itself (axis labels stay literal strings, so a
 * label that already carries `$…$` is passed through untouched).
 */
export const LATEX_COMMANDS_RE =
  /\\(frac|int|sum|prod|partial|nabla|sqrt|mathcal|mathrm|mathbf|mathit|boldsymbol|text|textbf|textit|varepsilon|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|phi|omega|tau|to|infty|cdotp|cdot|times|div|pm|leq|geq|neq|approx|equiv|sim|propto|leftarrow|rightarrow|Leftarrow|Rightarrow|leftrightarrow|Leftrightarrow|in|notin|subset|supset|cup|cap|emptyset|mathbb|binom|over|underline|hat|bar|vec|tilde|dot|ddot|acute|grave|breve|check|mathring|widehat|widetilde|overrightarrow|overleftarrow|Overrightarrow|overleftrightarrow|widecheck|overbrace|underbrace|overline|fbox|boxed|textcolor|color|cancelto|xrightarrow|xleftarrow|stackrel|overset|underset|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|cases|begin|end|small|large|left|right|big|Big|bigg|Bigg|displaystyle|textstyle|scriptstyle|scriptscriptstyle)/;

const LABEL_DELIMITERS = /\$[^$]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/;
const BARE_LABEL_TEX = new RegExp(
  `(?:${LATEX_COMMANDS_RE.source}|\\\\(?:sin|cos|tan|log|ln|Delta|Gamma|Omega|mp|quad|qquad))\\b`,
);
// Single-letter textbook notation only. Identifiers like request_id and
// filenames must not be reinterpreted as equations.
const SYMBOL =
  /(?<![a-zA-Z0-9_\\])([a-zA-Z])([_^])(\{[a-zA-Z0-9+-]{1,12}\}|[A-Z]{1,3}|\d{1,4}|[a-z])(?![a-zA-Z0-9_])/;
const EMPHASIS = /\*[^*\n]+\*|__[^_\n]+__|~~[^~\n]+~~|\x60[^\x60]+\x60|(?:^|\s)_[^_\n]+_(?:\s|$)/;
export const MATH_LABEL_TRIGGER = new RegExp(
  [LABEL_DELIMITERS, BARE_LABEL_TEX, SYMBOL, EMPHASIS].map((pattern) => pattern.source).join('|'),
);

/** Prepare a reader-facing label only. Never rewrite expressions or raw data. */
export function mathLabelSource(text: string): string | null {
  if (LABEL_DELIMITERS.test(text)) return text;
  if (/[$\x60]/.test(text)) return null;
  if (BARE_LABEL_TEX.test(text) && !/[\p{Script=Han}]/u.test(text) && !EMPHASIS.test(text)) {
    return '\\(' + text.trim() + '\\)';
  }
  if (!SYMBOL.test(text)) return null;
  return text.replace(
    new RegExp(SYMBOL.source, 'g'),
    (_, symbol: string, op: string, index: string) =>
      '$' + symbol + op + (index.startsWith('{') ? index : '{' + index + '}') + '$',
  );
}
