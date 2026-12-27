import { useFocusTrap } from '@mantine/hooks';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { useEscapeToClose } from './useEscapeToClose';

/** Focus containment for solid full-screen reading surfaces. Mantine traps
 * key events in the parent document, but iframe key events never reach it;
 * inerting the portal's body siblings keeps sequential navigation inside even
 * after it leaves a nested browsing context. */
export function useFullscreenDialog<T extends HTMLElement>(
  active = true,
  focusReturn?: { current: HTMLElement | null },
  onClose?: () => void,
) {
  const trapFocus = useFocusTrap(active);
  const dialog = useRef<T | null>(null);
  const ref = useCallback(
    (node: T | null) => {
      dialog.current = node;
      trapFocus(node);
    },
    [trapFocus],
  );
  useEscapeToClose(dialog, active && Boolean(onClose), () => onClose?.());

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!active || !element || element.parentElement !== document.body) return;
    const explicitFocus = focusReturn?.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement && !element.contains(document.activeElement)
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const siblings = Array.from(document.body.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child !== element,
    );
    const previousInert = siblings.map((child) => child.inert);
    for (const child of siblings) child.inert = true;
    return () => {
      document.body.style.overflow = previousOverflow;
      siblings.forEach((child, index) => {
        child.inert = previousInert[index];
      });
      const target = explicitFocus ?? previousFocus;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [active, focusReturn]);

  return ref;
}
