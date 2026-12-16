/* Markdown overflow (wide tables, display math, code blocks) scrolls
   horizontally inside `.markdown`, but a permanently painted scrollbar reads
   as noise on every block. The CSS keeps thumb and track transparent until
   the element carries `data-scrolling`; this document-level listener sets
   that attribute while scroll events arrive and clears it shortly after they
   stop. Scroll events do not bubble, so the listener must run in the capture
   phase to see them — one delegated listener covers every markdown surface
   (chat transcript, rich text, OpenUI blocks, library file preview).

   The matcher stays structural (element names, global KaTeX classes and the
   markdown-table slot) so this module carries no CSS-module import and the
   app shell can install it without pulling feature CSS into the critical
   path. On elements outside `.markdown` the attribute is inert — only the
   chat markdown stylesheet consumes it. */
const HIDE_DELAY_MS = 900;
const SCROLLABLE = "pre, [data-slot='markdown-table'], .katex-display, .katex-html";

let installed = false;

export function installMarkdownScrollbarAutohide(): void {
  if (installed) return;
  installed = true;
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  document.addEventListener(
    'scroll',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches(SCROLLABLE)) return;
      target.setAttribute('data-scrolling', '');
      const pending = timers.get(target);
      if (pending) clearTimeout(pending);
      timers.set(
        target,
        setTimeout(() => target.removeAttribute('data-scrolling'), HIDE_DELAY_MS),
      );
    },
    { capture: true, passive: true },
  );
}
