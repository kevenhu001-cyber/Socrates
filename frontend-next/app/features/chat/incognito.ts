import { create } from 'zustand';

/* Incognito is ephemeral by design: never persisted, so a reload always
   starts outside it. While on, new conversations stream without a session
   binding — the server writes no session row and nothing enters Recents,
   matching the legacy client's contract. */
export const useIncognito = create<{
  on: boolean;
  setIncognito: (on: boolean) => void;
}>()((set) => ({
  on: false,
  setIncognito: (on) => set({ on }),
}));
