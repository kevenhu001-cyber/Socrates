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
 */
export function useEscapeToClose(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!active) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Node) || !ref.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => close());
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [active, ref]);
}
