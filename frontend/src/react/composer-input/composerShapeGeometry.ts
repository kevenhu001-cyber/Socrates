type DraftShape = 'empty' | 'multiline' | 'measure';

function draftShape(editor: HTMLElement, wrap: HTMLElement): DraftShape {
  const hasText = Boolean((editor.textContent || '').replace(/\u200b/g, '').trim());
  if (!hasText && wrap.querySelector('.composer-plugin-chips')) return 'empty';
  if (editor.querySelector('br:not(.ProseMirror-trailingBreak), p + p, li + li'))
    return 'multiline';
  return hasText ? 'measure' : 'empty';
}

function wrapsAtCurrentWidth(editor: HTMLElement): boolean {
  const style = getComputedStyle(editor);
  const lineHeight = Number.parseFloat(style.lineHeight) || 26;
  const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  return editor.scrollHeight >= padding + lineHeight * 1.5;
}

/** Explicit line breaks need no layout read. On desktop, soft wrapping must
 * be measured at the inline width, not the expanded width. The temporary
 * probe changes geometry only; the public shape class changes at most once.
 * On phones the editor always occupies the full first row. */
export function syncComposerMultiline(
  editor: HTMLElement,
  wrap: HTMLElement,
  desktop: boolean,
): void {
  const hint = draftShape(editor, wrap);
  const expanded = wrap.classList.contains('composer-multiline');
  let multiline = hint === 'multiline';
  if (hint === 'measure') {
    if (desktop && expanded) {
      wrap.setAttribute('data-composer-probe', '');
      try {
        multiline = wrapsAtCurrentWidth(editor);
      } finally {
        wrap.removeAttribute('data-composer-probe');
      }
    } else {
      multiline = wrapsAtCurrentWidth(editor);
    }
  }
  if (expanded !== multiline) wrap.classList.toggle('composer-multiline', multiline);
}
