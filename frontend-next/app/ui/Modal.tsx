import {
  Modal as MantineModal,
  ModalRoot as MantineModalRoot,
  type ModalProps,
  type ModalRootProps,
} from '@mantine/core';
import { useFocusReturn } from '@mantine/hooks';
import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type JSX } from 'react';

/* Mantine portals every overlay into one shared body node. Verbatim
 * `z-index` therefore resolves by DOM insertion order, so a dialog mounted
 * after another can paint underneath it (notably the mobile plugin detail
 * sheet, which mounts after the disconnected/delete confirms it opens over,
 * and nested confirms such as Archived conversations → Delete forever).
 * Track open dialogs in open order and give each a slightly higher layer,
 * while keeping the top one as the only focus/escape owner. */

interface DialogLayer {
  id: string;
  base: number;
  close: () => void;
  closeOnEscape: boolean;
}

let layers: readonly DialogLayer[] = [];
const listeners = new Set<() => void>();
const EMPTY: readonly DialogLayer[] = [];
let escapeListening = false;

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return layers;
}

function serverSnapshot() {
  return EMPTY;
}

/* Mantine's own Escape listeners are per-modal and cannot be made reliably
 * top-only here, so the layer stack owns the key. Popovers/menus inside a
 * dialog keep their Escape first via Mantine's escape-layer marker. */
function handleEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing) return;
  const top = layers[layers.length - 1];
  if (!top || !top.closeOnEscape) return;
  const target = event.target;
  if (
    target instanceof Element &&
    (target.getAttribute('data-mantine-stop-propagation') === 'true' ||
      Boolean(target.closest('[data-mantine-stop-propagation="true"]')))
  )
    return;
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  const escapeLayer = path.find(
    (node): node is Element =>
      node instanceof Element &&
      (node.hasAttribute('data-mantine-escape-popover') ||
        node.getAttribute('aria-modal') === 'true'),
  );
  if (escapeLayer?.hasAttribute('data-mantine-escape-popover')) return;
  event.stopPropagation();
  top.close();
}

function addLayer(entry: DialogLayer) {
  if (layers.some((layer) => layer.id === entry.id)) return;
  layers = [...layers, entry];
  if (!escapeListening && typeof window !== 'undefined') {
    window.addEventListener('keydown', handleEscape, true);
    escapeListening = true;
  }
  emit();
}

function removeLayer(id: string) {
  if (!layers.some((layer) => layer.id === id)) return;
  layers = layers.filter((layer) => layer.id !== id);
  if (!layers.length && escapeListening && typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleEscape, true);
    escapeListening = false;
  }
  emit();
}

function baseZIndex(value: number | string | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    if (value.includes('--sc-z-lightbox')) return 320;
    if (value.includes('--sc-z-tooltip')) return 500;
    if (value.includes('--sc-z-toast')) return 400;
    if (value.includes('--sc-z-overlays')) return 300;
  }
  return 200;
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function useDialogLayer(
  opened: boolean,
  explicitZIndex: number | string | undefined,
  close: () => void,
  closeOnEscape: boolean,
) {
  const id = useId();
  const base = baseZIndex(explicitZIndex);
  const entry = useRef<DialogLayer | null>(null);
  useIsomorphicLayoutEffect(() => {
    if (!opened) return undefined;
    const current: DialogLayer = { id, base, close, closeOnEscape };
    entry.current = current;
    addLayer(current);
    return () => {
      entry.current = null;
      removeLayer(id);
    };
    // `close` and `closeOnEscape` are refreshed in the effect below without
    // re-registering the layer (which would change its stacking order).
  }, [opened, id, base]);
  useIsomorphicLayoutEffect(() => {
    if (!entry.current) return;
    entry.current.close = close;
    entry.current.closeOnEscape = closeOnEscape;
  });
  const stack = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const index = stack.findIndex((layer) => layer.id === id);
  const active = index >= 0;
  const top = active && index === stack.length - 1;
  let zIndex: number | string | undefined = explicitZIndex;
  if (active) {
    const maxBase = stack.reduce((highest, layer) => Math.max(highest, layer.base), 200);
    zIndex = maxBase + index + 1;
  }
  return { zIndex, top, active };
}

function Modal(props: ModalProps) {
  const {
    opened,
    closeOnEscape = true,
    trapFocus = true,
    returnFocus = true,
    zIndex,
    onClose,
    ...rest
  } = props;
  const layer = useDialogLayer(Boolean(opened), zIndex, onClose, closeOnEscape);
  /* Mantine ties focus return to `trapFocus`; layered dialogs toggle trapFocus
     as layers open and close, which clears the pending return timer. Own the
     return here so the opener regains focus regardless of the layer stack. */
  useFocusReturn({ opened: Boolean(opened), shouldReturnFocus: returnFocus });
  return (
    <MantineModal
      {...rest}
      opened={opened}
      onClose={onClose}
      zIndex={layer.zIndex}
      closeOnEscape={false}
      trapFocus={trapFocus && layer.top}
      returnFocus={false}
    />
  );
}

function ModalRoot(props: ModalRootProps) {
  const {
    opened,
    closeOnEscape = true,
    trapFocus = true,
    returnFocus = true,
    zIndex,
    onClose,
    ...rest
  } = props;
  const layer = useDialogLayer(Boolean(opened), zIndex, onClose, closeOnEscape);
  useFocusReturn({ opened: Boolean(opened), shouldReturnFocus: returnFocus });
  return (
    <MantineModalRoot
      {...rest}
      opened={opened}
      onClose={onClose}
      zIndex={layer.zIndex}
      closeOnEscape={false}
      trapFocus={trapFocus && layer.top}
      returnFocus={false}
    />
  );
}

type ModalComponent = ((props: ModalProps) => JSX.Element) & {
  Root: typeof ModalRoot;
  Overlay: typeof MantineModal.Overlay;
  Content: typeof MantineModal.Content;
  Body: typeof MantineModal.Body;
  Header: typeof MantineModal.Header;
  Title: typeof MantineModal.Title;
  CloseButton: typeof MantineModal.CloseButton;
};

const AppModal = Object.assign(Modal, {
  Root: ModalRoot,
  Overlay: MantineModal.Overlay,
  Content: MantineModal.Content,
  Body: MantineModal.Body,
  Header: MantineModal.Header,
  Title: MantineModal.Title,
  CloseButton: MantineModal.CloseButton,
}) as ModalComponent;

export { AppModal as Modal };
export type { ModalProps, ModalRootProps };
