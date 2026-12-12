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
/* The typesetting fallback in typesetMath's labelMathHtml also formats
 * markdown emphasis (`**bold**`, `` `code` ``), so the trigger must admit it:
 * a label the formatter supports but the trigger rejects is never typeset at
 * all (e.g. `**Voltage**` in a sandboxed circuit diagram). Keep the two in
 * sync — this is the trigger half of that contract. */
const MARKDOWN_EMPHASIS = /\*\*[^*]+\*\*|`[^`]+`/;
export const MATH_LABEL_TRIGGER = new RegExp(
  `${LABEL_DELIMITERS.source}|${BARE_LABEL_TEX.source}|${MARKDOWN_EMPHASIS.source}`,
);

/** Recover bare TeX in display labels while leaving currency and code literal. */
export function mathLabelSource(text: string): string | null {
  if (LABEL_DELIMITERS.test(text)) return text;
  if (!BARE_LABEL_TEX.test(text) || /[$`\p{Script=Han}]/u.test(text)) return null;
  return '\\(' + text.trim() + '\\)';
}
