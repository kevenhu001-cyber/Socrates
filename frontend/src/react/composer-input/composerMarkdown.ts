import type { Editor } from '@tiptap/react';

// ProseMirror documents are immutable. A transaction/selection notification
// can ask for the same Markdown several times; only serialize once per doc.
const cache = new WeakMap<Editor, { doc: Editor['state']['doc']; markdown: string }>();
const pending = new WeakMap<Editor, object>();
export function getCachedComposerMarkdown(editor: Editor): string {
  const doc = editor.state.doc;
  const previous = cache.get(editor);
  if (previous?.doc === doc) return previous.markdown;
  const markdown = editor.getMarkdown();
  cache.set(editor, { doc, markdown });
  return markdown;
}

export function cancelComposerNotification(editor: Editor): void {
  pending.delete(editor);
}

/* Commit the draft on the microtask queue, not the next animation frame. The
   primary button's enabled state reads this draft, and a fast type-then-click
   can land before the next frame; a microtask always runs before the click
   event in the following task. Updates within one task still coalesce. */
export function scheduleComposerNotification(editor: Editor, notify: () => void): void {
  const token = {};
  pending.set(editor, token);
  queueMicrotask(() => {
    if (pending.get(editor) !== token) return;
    pending.delete(editor);
    if (!editor.isDestroyed) notify();
  });
}
