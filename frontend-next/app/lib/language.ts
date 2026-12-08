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
      language: 'en',
      setLanguage: (language) => set({ language }),
    }),
    { name: 'socrates-web-preferences', skipHydration: true },
  ),
);

export function useLanguage() {
  const language = usePreferences((state) => state.language);
  return useCallback((text: Localized) => text[language], [language]);
}
