import { create } from 'zustand';

interface MorePopoverState {
  isOpen: boolean;
  setOpen(isOpen: boolean): void;
}

export const useMorePopoverStore = create<MorePopoverState>((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
}));
