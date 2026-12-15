import { useCallback } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Language = 'en' | 'zh';
export type Localized = Record<Language, string>;

/* A returning visitor's language used to flip one paint after mount because
   persist rehydrates in an effect. Reading the same key synchronously for
   the initial state makes the first render correct; rehydration then writes
   the value it already had. The account-synced language still overrides
   later when it differs — that flip is inherent to server sync. */
function readPersistedLanguage(): Language | null {
  try {
    const raw = localStorage.getItem('socrates-web-preferences');
    if (!raw) return null;
    const state = (JSON.parse(raw) as { state?: { language?: unknown } })?.state;
    return state?.language === 'zh' || state?.language === 'en' ? state.language : null;
  } catch {
    return null;
  }
}

export const usePreferences = create<{
  language: Language;
  pinnedTabs: string[];
  setLanguage: (language: Language) => void;
  togglePinnedTab: (path: string) => void;
}>()(
  persist(
    (set) => ({
      /* First visit follows the browser language; a persisted choice (or the
         account-synced preference) overrides this via rehydration. */
      language:
        readPersistedLanguage() ??
        (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')
          ? 'zh'
          : 'en'),
      setLanguage: (language) => set({ language }),
      /* Phone tab-bar pins, chosen by long-pressing a card on the More page.
         Capped so the bar never outgrows the screen. */
      pinnedTabs: [],
      togglePinnedTab: (path) =>
        set((state) => ({
          pinnedTabs: state.pinnedTabs.includes(path)
            ? state.pinnedTabs.filter((item) => item !== path)
            : [...state.pinnedTabs, path].slice(-3),
        })),
    }),
    { name: 'socrates-web-preferences', skipHydration: true },
  ),
);

export function useLanguage() {
  const language = usePreferences((state) => state.language);
  return useCallback((text: Localized) => text[language], [language]);
}
