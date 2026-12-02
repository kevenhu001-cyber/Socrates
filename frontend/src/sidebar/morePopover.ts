import { useMorePopoverStore } from './morePopover.store.ts';

/** Programmatic navigation opens the menu; the menu primitive owns toggling. */
export function openMorePopover(): void {
  useMorePopoverStore.getState().setOpen(true);
}

/** Legacy toggle retained for callers that explicitly request a toggle. */
export function toggleMorePopover(): void {
  useMorePopoverStore.getState().toggle();
}

export function closeMorePopover(): void {
  useMorePopoverStore.getState().setOpen(false);
}
