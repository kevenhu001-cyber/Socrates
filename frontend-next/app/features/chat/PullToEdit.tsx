import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../lib/language';
import { shouldReduceMotion } from '../../lib/motionPreference';
import styles from './pullToEdit.module.css';

const DRAG_START = 8;
const DROP_DISTANCE = 64;
const DOCK_MARGIN = 24;
const RETURN_MS = 260;

type Point = { x: number; y: number };
type Gesture = {
  id: number;
  origin: Point;
  bubble: DOMRect;
  handle: HTMLButtonElement;
  composer: HTMLElement;
  moved: boolean;
};
type Preview = {
  x: number;
  y: number;
  width: number;
  dock: DOMRect;
  ready: boolean;
  returning?: boolean;
};

function dropReady(gesture: Gesture, point: Point, dock: DOMRect) {
  return (
    point.y - gesture.origin.y >= DROP_DISTANCE &&
    point.x >= dock.left &&
    point.x <= dock.right &&
    point.y >= dock.top - DOCK_MARGIN &&
    point.y <= dock.bottom
  );
}

function editHandle(target: EventTarget): HTMLButtonElement | null {
  const element = target instanceof Element ? target.closest('[data-edit-trigger]') : null;
  return element instanceof HTMLButtonElement &&
    !element.disabled &&
    element.getAttribute('aria-disabled') !== 'true'
    ? element
    : null;
}

/** A reversible shortcut to the existing edit command. Only the established
 * pencil action captures a pointer; scrolling, links and selecting message
 * text keep their usual browser behavior. A drag is never a send or deletion. */
export function usePullToEdit({
  enabled,
  text,
  onEdit,
}: Readonly<{
  enabled: boolean;
  text: string;
  onEdit: () => void;
}>) {
  const t = useLanguage();
  const gesture = useRef<Gesture | null>(null);
  const cancelTimer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  const detach = useRef<(() => void) | undefined>(undefined);
  const [preview, setPreview] = useState<Preview | null>(null);

  const clearTimer = () => {
    window.clearTimeout(cancelTimer.current);
    cancelTimer.current = undefined;
  };

  function cancel(immediate = false) {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    detach.current?.();
    suppressClick.current = current.moved;
    clearTimer();
    if (!current.moved || immediate || shouldReduceMotion()) {
      setPreview(null);
      return;
    }
    setPreview((last) =>
      last
        ? { ...last, x: current.bubble.left, y: current.bubble.top, ready: false, returning: true }
        : null,
    );
    cancelTimer.current = window.setTimeout(() => setPreview(null), RETURN_MS);
  }

  useEffect(() => {
    if (!enabled) {
      cancel(true);
      clearTimer();
      setPreview(null);
      return;
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current?.moved) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    const blur = () => cancel(true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', blur);
      cancel(true);
      clearTimer();
    };
    // Functions above only read gesture/timer refs and the current browser
    // motion preference. Keep listeners for this one eligible message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  function onPointerDownCapture(event: ReactPointerEvent<HTMLElement>) {
    if (!enabled || event.button !== 0 || !event.isPrimary) return;
    const handle = editHandle(event.target);
    if (!handle) return;
    const message = handle.closest('[data-message-id]');
    const bubble = message?.querySelector<HTMLElement>('[data-slot="message-content"]');
    const viewport = handle.closest('[data-chat-viewport]');
    const composer = viewport?.querySelector<HTMLElement>('[data-composer-root]');
    if (!bubble || !composer) return;
    const dock = composer.getBoundingClientRect();
    if (dock.height === 0 || dock.bottom <= 0 || dock.top >= window.innerHeight) return;
    suppressClick.current = false;
    clearTimer();
    setPreview(null);
    gesture.current = {
      id: event.pointerId,
      origin: { x: event.clientX, y: event.clientY },
      bubble: bubble.getBoundingClientRect(),
      handle,
      composer,
      moved: false,
    };
    // React Aria's press behavior can release implicit pointer capture while
    // tracking a click. Observe this one pointer at window capture so a drag
    // released outside the action row is still finished correctly.
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    detach.current = () => {
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
      detach.current = undefined;
    };
  }

  function onPointerMove(event: PointerEvent) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    if (!enabled || !current.composer.isConnected) {
      cancel(true);
      return;
    }
    const dx = event.clientX - current.origin.x;
    const dy = event.clientY - current.origin.y;
    if (!current.moved && Math.hypot(dx, dy) < DRAG_START) return;
    current.moved = true;
    suppressClick.current = true;
    event.preventDefault();
    const dock = current.composer.getBoundingClientRect();
    const ready = dropReady(current, { x: event.clientX, y: event.clientY }, dock);
    const width = Math.min(current.bubble.width, window.innerWidth - 24);
    const x = Math.min(Math.max(12, current.bubble.left + dx), window.innerWidth - width - 12);
    setPreview({
      x: ready ? Math.max(dock.left + 8, Math.min(x, dock.right - width - 8)) : x,
      y: ready ? dock.top - Math.min(current.bubble.height, 96) + 6 : current.bubble.top + dy,
      width,
      dock,
      ready,
    });
  }

  function onPointerUp(event: PointerEvent) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.moved) {
      gesture.current = null;
      detach.current?.();
      return; // Ordinary click still runs the existing edit command.
    }
    event.preventDefault();
    const dock = current.composer.getBoundingClientRect();
    if (
      enabled &&
      current.composer.isConnected &&
      editHandle(current.handle) &&
      dropReady(current, { x: event.clientX, y: event.clientY }, dock)
    ) {
      gesture.current = null;
      detach.current?.();
      suppressClick.current = true;
      setPreview(null);
      onEdit();
      return;
    }
    cancel();
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    // Pointer capture may dispatch a click after a cancelled drag. Never
    // reinterpret that release as an ordinary click on the pencil.
    if (!suppressClick.current || !editHandle(event.target)) return;
    suppressClick.current = false;
    if (event.detail === 0) return; // Keyboard activation remains available.
    event.preventDefault();
    event.stopPropagation();
  }

  function onPointerCancel(event: PointerEvent) {
    if (gesture.current?.id === event.pointerId) cancel();
  }

  const overlay =
    preview &&
    createPortal(
      <div className={styles.layer} data-pull-edit-preview aria-hidden="true">
        <div
          className={styles.preview}
          data-ready={preview.ready || undefined}
          data-returning={preview.returning || undefined}
          style={{
            width: preview.width,
            transform: `translate3d(${preview.x}px, ${preview.y}px, 0)`,
          }}
        >
          <span>{text}</span>
        </div>
        {!preview.returning && (
          <div
            className={styles.hint}
            data-pull-edit-ready={preview.ready || undefined}
            style={{
              left: preview.dock.left + preview.dock.width / 2,
              top: Math.min(preview.dock.top - 12, preview.y - 8),
            }}
          >
            {preview.ready
              ? t({ en: 'Release to edit', zh: '松开以编辑' })
              : t({ en: 'Drag to the input to edit', zh: '拖到输入框以编辑' })}
          </div>
        )}
      </div>,
      document.body,
    );

  return {
    handlers: {
      onPointerDownCapture,
      onClickCapture,
    },
    handleClassName: styles.handle,
    overlay,
  };
}
