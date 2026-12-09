import { useCallback } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Language = 'en' | 'zh';
export type Localized = Record<Language, string>;

export const usePreferences = create<{
  language: Language;
  setLanguage: (language: Language) => void;
}>()(
  persist(
    (set) => ({
      /* First visit follows the browser language; a persisted choice (or the
         account-synced preference) overrides this via rehydration. */
      language: typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en',
      setLanguage: (language) => set({ language }),
    }),
    { name: 'socrates-web-preferences', skipHydration: true },
  ),
);

export function useLanguage() {
  const language = usePreferences((state) => state.language);
  return useCallback((text: Localized) => text[language], [language]);
}
