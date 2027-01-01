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
  duringModalEntry = false,
) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!active) return undefined;
    const modal = () => duringModalEntry ? ref.current?.closest('[role="dialog"]') : null;
    let receivedFocus = Boolean(modal()?.contains(document.activeElement));
    const handleFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && modal()?.contains(event.target)) receivedFocus = true;
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      // React Aria may defer initial dialog focus until the entrance animation
      // finishes. Handle Escape during that short interval, but not when
      // focus later leaves the modal for a nested portalled control.
      const dialog = modal();
      const enteringWithBodyFocus = target === document.body &&
        !receivedFocus && dialog && !dialog.closest('[aria-hidden="true"], [inert], [data-exiting]');
      if (!ref.current?.contains(target) && !enteringWithBodyFocus) return;
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => close());
    };
    window.addEventListener('keydown', handleKeyDown, true);
    if (duringModalEntry) window.addEventListener('focusin', handleFocusIn, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (duringModalEntry) window.removeEventListener('focusin', handleFocusIn, true);
    };
  }, [active, ref, duringModalEntry]);
}
