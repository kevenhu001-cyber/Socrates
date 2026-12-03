export function hasMultilineDraft(editor: HTMLElement, wrap: HTMLElement): boolean {
  const hasText = Boolean((editor.textContent || '').replace(/\u200b/g, '').trim());
  if (!hasText && wrap.querySelector('.composer-plugin-chips')) return false;
  if (editor.querySelector('br:not(.ProseMirror-trailingBreak), p + p, li + li')) return true;
  if (!hasText) return false;

  // The caller measures with the multiline class removed, so this reads the
  // live editor at the inline (single-tier) width. Measuring at the expanded
  // width instead makes a soft-wrapped draft flip the shape class every frame.
  // No hidden clone of the draft is needed.
  const style = getComputedStyle(editor);
  const lineHeight = Number.parseFloat(style.lineHeight) || 26;
  const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  return editor.scrollHeight >= padding + lineHeight * 1.5;
}
