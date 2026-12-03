import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react';
import type { FoundationMenuProps } from '../menu/FoundationMenu';

export interface MessageContextMenu {
  open: boolean;
  setOpen: (open: boolean) => void;
  anchor: FoundationMenuProps['anchor'];
  source: React.RefObject<HTMLDivElement | null>;
}

/** Long presses yield to scrolling and controls embedded in the message. */
export function useMessageContextMenu(enabled: boolean) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<MessageContextMenu['anchor']>(null);
  const source = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  const eligible = (target: EventTarget) =>
    enabled &&
    target instanceof Element &&
    !target.closest(
      'button,a,input,textarea,select,[contenteditable="true"],[role="button"],[role="menu"]',
    );
  const show = (row: HTMLDivElement, point?: { x: number; y: number }) => {
    source.current = row;
    setAnchor(
      point
        ? { contextElement: row, getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }
        : row,
    );
    setOpen(true);
  };
  return {
    open: enabled && open,
    setOpen,
    anchor,
    source,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        cancel();
        if (event.pointerType === 'mouse' || !eligible(event.target)) return;
        const row = event.currentTarget;
        const point = { x: event.clientX, y: event.clientY };
        origin.current = point;
        timer.current = setTimeout(() => {
          timer.current = null;
          show(row, point);
        }, 550);
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 10)
          cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onContextMenu(event: MouseEvent<HTMLDivElement>) {
        if (!eligible(event.target)) return;
        event.preventDefault();
        cancel();
        const point = { x: event.clientX, y: event.clientY };
        show(event.currentTarget, point.x || point.y ? point : undefined);
      },
      onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        if (!enabled || event.target !== event.currentTarget) return;
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          show(event.currentTarget);
        }
      },
    },
  };
}
