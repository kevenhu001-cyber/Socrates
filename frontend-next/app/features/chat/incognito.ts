import { create } from 'zustand';

/* Incognito is ephemeral by design: never persisted, so a reload always
   starts outside it. While on, conversations stream without a session or
   durable-turn binding, drafts stay unpersisted, and attachment/project/
   deep-research features that would create durable rows are disabled. */
export const useIncognito = create<{
  on: boolean;
  setIncognito: (on: boolean) => void;
}>()((set) => ({
  on: false,
  setIncognito: (on) => set({ on }),
}));
