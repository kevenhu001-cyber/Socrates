/**
 * Shared math detection and the one-shot KaTeX chunk loader.
 *
 * Kept in a tiny dependency-free module on purpose: both the lazy Markdown
 * chunk and the transcript's verbatim fallback import it, so the 500K KaTeX
 * fetch can already be in flight while the Markdown chunk itself is still
 * loading — math then typesets with the very first formatted pass instead of
 * upgrading visibly a beat later.
 */
import type { RehypePlugins } from './katexPlugins';

/* Any of these hints can introduce a math node: `$…$`/`$$…$$`, `\(`/`\[` and
   the legacy `[/math]` tags the preprocess pass rewrites. A false positive
   (a `$` in code or prose) only costs one background chunk fetch; a false
   negative would leave real math untypeset, so the test stays liberal. */
export const MATH_HINT = /\$|\\\(|\\\[|\\begin\{|\[\/(?:math|inline)\]/;

export let loadedKatex: RehypePlugins | undefined;
export let loadedFormulaRenderer: typeof import('./katexPlugins').renderFormula | undefined;
let katexRequest: Promise<RehypePlugins> | undefined;

export function preloadKatexPlugins() {
  katexRequest ??= import('./katexPlugins')
    .then((mod) => {
      loadedFormulaRenderer = mod.renderFormula;
      loadedKatex = mod.katexRehypePlugins;
      return loadedKatex;
    })
    .catch((error: unknown) => {
      katexRequest = undefined;
      throw error;
    });
  return katexRequest;
}
