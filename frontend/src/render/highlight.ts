import { ensureHighlight } from '../vendor/lazy.ts';

interface Highlighter {
  getLanguage(name: string): unknown;
  highlightElement(code: HTMLElement): void;
}

const pending = new WeakMap<HTMLElement, string>();
const painted = new WeakMap<HTMLElement, string>();

/** Highlight stable, labelled code without blocking prose or streaming. */
export function highlightCodeElement(code: HTMLElement): void {
  const language = [...code.classList].find((name) => name.startsWith('language-'));
  if (!language || !code.isConnected) return;
  const source = code.textContent || '';
  const key = language + '\0' + source;
  if (pending.get(code) === key || (painted.get(code) === key && code.dataset.hljsDone === '1'))
    return;
  pending.set(code, key);
  void ensureHighlight()
    .then((runtime: Highlighter) => {
      if (pending.get(code) === key) pending.delete(code);
      // A session swap or streamed update can replace the host during loading.
      if (!code.isConnected || code.textContent !== source || !code.classList.contains(language))
        return;
      if (!runtime.getLanguage(language.slice('language-'.length))) {
        code.classList.remove(language);
        code.classList.add('language-plaintext');
      }
      delete code.dataset.highlighted;
      runtime.highlightElement(code);
      code.dataset.hljsDone = '1';
      painted.set(code, key);
    })
    .catch(() => {
      if (pending.get(code) === key) pending.delete(code);
      // Copy/expand and plain source remain usable; the next pass may retry.
    });
}
