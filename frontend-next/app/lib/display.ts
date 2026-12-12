import { useSyncExternalStore } from 'react';
import { useMantineColorScheme, type MantineColorScheme } from '@mantine/core';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { shouldReduceMotion } from './motionPreference';

export type ThemeStyle = 'socrates' | 'philosophy';
const themeStyleStorageKey = 'socrates-theme-style';
export const colorSchemeStorageKey = 'mantine-color-scheme-value';
const appearanceEvent = 'socrates:appearance';

// Run before Mantine resolves its color scheme so existing browsers keep their
// palette on the first paint after switching from the original frontend.
export const appearanceBootstrap = `try {
  const style = localStorage.getItem('${themeStyleStorageKey}');
  if (style === 'philosophy') document.documentElement.dataset.themeStyle = style;
  const key = '${colorSchemeStorageKey}';
  const previous = localStorage.getItem('socrates-theme');
  if (!localStorage.getItem(key) && ['light', 'dark', 'system'].includes(previous)) {
    localStorage.setItem(key, previous === 'system' ? 'auto' : previous);
  }
} catch {
  // The default appearance remains available without storage.
}`;

export function hasLocalColorScheme() {
  try {
    const value = localStorage.getItem(colorSchemeStorageKey);
    return value === 'light' || value === 'dark' || value === 'auto';
  } catch {
    return false;
  }
}

function getThemeStyle(): ThemeStyle {
  return document.documentElement.dataset.themeStyle === 'philosophy' ? 'philosophy' : 'socrates';
}

function subscribeThemeStyle(listener: () => void) {
  const storageChanged = (event: StorageEvent) => {
    if (event.key !== themeStyleStorageKey && event.key !== null) return;
    document.documentElement.dataset.themeStyle = event.newValue === 'philosophy' ? 'philosophy' : 'socrates';
    listener();
  };
  window.addEventListener(appearanceEvent, listener);
  window.addEventListener('storage', storageChanged);
  return () => {
    window.removeEventListener(appearanceEvent, listener);
    window.removeEventListener('storage', storageChanged);
  };
}

interface PaletteChange {
  apply: () => void;
  transition?: ViewTransition;
}

let pendingPaletteChange: PaletteChange | undefined;

function transitionPalette(update: () => void) {
  pendingPaletteChange?.apply();
  pendingPaletteChange?.transition?.skipTransition();
  pendingPaletteChange = undefined;
  if (!document.startViewTransition || shouldReduceMotion()) {
    update();
    return;
  }

  let applied = false;
  const change: PaletteChange = {
    apply: () => {
      if (applied) return;
      applied = true;
      update();
    },
  };
  pendingPaletteChange = change;
  change.transition = document.startViewTransition(change.apply);
  const finish = () => {
    if (pendingPaletteChange === change) pendingPaletteChange = undefined;
  };
  void change.transition.ready.catch(() => undefined);
  void change.transition.finished.then(finish, finish);
}

export function useAppearance() {
  const { colorScheme, setColorScheme } = useMantineColorScheme({ keepTransitions: true });
  const themeStyle = useSyncExternalStore(subscribeThemeStyle, getThemeStyle, () => 'socrates' as const);
  const changeColorScheme = (value: MantineColorScheme) => transitionPalette(() => setColorScheme(value));
  const setThemeStyle = (style: ThemeStyle) => transitionPalette(() => {
    document.documentElement.dataset.themeStyle = style;
    try {
      localStorage.setItem(themeStyleStorageKey, style);
    } catch {
      // The current page can still use the chosen palette.
    }
    window.dispatchEvent(new Event(appearanceEvent));
  });
  return { colorScheme, changeColorScheme, themeStyle, setThemeStyle };
}

/* Device-local reading preferences: interface text size (scales the rem
   base every Mantine size derives from) and the conversation column
   width (the --sc-content-width custom property the transcript reads).
   Kept on-device like the tone preset — they describe this screen, not
   the account. */

export type FontScale = 's' | 'm' | 'l';
export type ContentWidth = 'narrow' | 'normal' | 'wide';

/* These tables are duplicated inside the head bootstrap script in
   root.tsx, which applies them before the first paint; keep the two
   in sync. */
const FONT_SIZE: Record<FontScale, string> = {
  s: '87.5%',
  m: '100%',
  l: '112.5%',
};

const COLUMN_WIDTH: Record<ContentWidth, string> = {
  narrow: '40rem',
  normal: '48rem',
  wide: '60rem',
};

export function applyDisplayPrefs(fontScale: FontScale, contentWidth: ContentWidth) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = FONT_SIZE[fontScale];
  root.style.setProperty('--sc-content-width', COLUMN_WIDTH[contentWidth]);
}

/* Persist rehydration happens in an effect — one paint too late for values
   that size the entire interface. Reading the same key synchronously here
   means a returning visitor's first render already uses their font scale,
   column width and math preference; the later rehydration is a no-op
   rewrite of identical values. */
function readPersistedDisplayPrefs(): { fontScale: FontScale; contentWidth: ContentWidth; showMath: boolean } {
  const fallback = { fontScale: 'm' as FontScale, contentWidth: 'normal' as ContentWidth, showMath: true };
  try {
    const raw = localStorage.getItem('socrates-web-display');
    if (!raw) return fallback;
    const state = (JSON.parse(raw) as {
      state?: { fontScale?: unknown; contentWidth?: unknown; showMath?: unknown };
    })?.state;
    if (!state || typeof state !== 'object') return fallback;
    const fontScale: FontScale = state.fontScale === 's' || state.fontScale === 'l' ? state.fontScale : 'm';
    const contentWidth: ContentWidth = state.contentWidth === 'narrow' || state.contentWidth === 'wide' ? state.contentWidth : 'normal';
    return {
      fontScale,
      contentWidth,
      showMath: typeof state.showMath === 'boolean' ? state.showMath : true,
    };
  } catch {
    return fallback;
  }
}

export const useDisplayPrefs = create<{
  fontScale: FontScale;
  contentWidth: ContentWidth;
  showMath: boolean;
  setFontScale: (fontScale: FontScale) => void;
  setContentWidth: (contentWidth: ContentWidth) => void;
  setShowMath: (showMath: boolean) => void;
}>()(
  persist(
    (set) => ({
      ...readPersistedDisplayPrefs(),
      setFontScale: (fontScale) => set({ fontScale }),
      setContentWidth: (contentWidth) => set({ contentWidth }),
      setShowMath: (showMath) => set({ showMath }),
    }),
    { name: 'socrates-web-display', skipHydration: true },
  ),
);
