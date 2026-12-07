import { useMorePopoverStore } from './morePopover.store.ts';

/** Stable controlled-state callback shared by desktop and phone triggers. */
export function setMorePopoverOpen(open: boolean): void {
  useMorePopoverStore.getState().setOpen(open);
}

/** Programmatic navigation opens the menu; the menu primitive owns toggling. */
export function openMorePopover(): void {
  useMorePopoverStore.getState().setOpen(true);
}

export function closeMorePopover(): void {
  useMorePopoverStore.getState().setOpen(false);
}
