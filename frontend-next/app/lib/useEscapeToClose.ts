import { useEffect, useEffectEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Close an overlay on Escape from the window capture phase.
 *
 * React Aria's Tooltip dismisses on Escape with a document capture listener
 * that stops propagation, which would otherwise keep a focused tooltip
 * trigger inside a dialog from reaching the dialog's own Escape handling.
 * Capture at the window and only act when the focused element is inside this
 * overlay so a nested portalled menu or popover still owns its own Escape.
 * Modal callers can also handle the brief entry gap before focus transfers.
 */
export function useEscapeToClose(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onClose: () => void,
  allowDialogFocusGap = false,
) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!active) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Node) || !ref.current) return;
      const dialog = allowDialogFocusGap ? ref.current.closest('[role="dialog"]') : null;
      const inside = ref.current.contains(target) || target === dialog;
      // Modal entry can make the trigger inert before React Aria focuses the
      // dialog. Escape still belongs to the topmost non-inert dialog in that gap.
      const topDialog = target === document.body && dialog
        ? Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))
            .filter((node) => !node.closest('[inert], [aria-hidden="true"]'))
            .at(-1)
        : null;
      if (!inside && (!dialog || dialog !== topDialog)) return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => close());
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [active, ref, allowDialogFocusGap]);
}
