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

/* Delimiters, bare environments, legacy tags, or fenced math. A false
   positive (e.g. a price) only costs one background chunk fetch. */
export const MATH_HINT = /\$|\\\(|\\\[|\\begin\{|\[\/(?:math|inline)\]|(?:`{3,}|~{3,})[ \t]*math(?=\s|$)/;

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
