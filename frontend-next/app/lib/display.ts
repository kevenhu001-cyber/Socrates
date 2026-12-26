import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { shouldReduceMotion } from './motionPreference';

export const colorSchemeStorageKey = 'mantine-color-scheme-value';

export type ColorScheme = 'light' | 'dark' | 'auto';

export const appearanceBootstrap = `try {
  localStorage.removeItem('socrates-theme-style');
  delete document.documentElement.dataset.themeStyle;
  const key = '${colorSchemeStorageKey}';
  const previous = localStorage.getItem('socrates-theme');
  if (!localStorage.getItem(key) && ['light', 'dark', 'system'].includes(previous)) {
    localStorage.setItem(key, previous === 'system' ? 'auto' : previous);
  }
  const stored = localStorage.getItem(key);
  document.documentElement.dataset.theme = stored === 'light' ||
    (stored === 'auto' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
} catch {
  /* storage blocked — the default appearance applies */
}`;

const appearanceEvents = new EventTarget();
const appearanceEvent = 'change';
let inMemoryScheme: ColorScheme | undefined;

function selectedScheme(): ColorScheme {
  if (inMemoryScheme) return inMemoryScheme;
  try {
    const value = localStorage.getItem(colorSchemeStorageKey);
    if (value === 'light' || value === 'auto') return value;
  } catch {
    // empty-catch: intentional — the current tab can still use the default scheme.
  }
  return 'dark';
}

function resolveScheme(scheme: ColorScheme): 'light' | 'dark' {
  return scheme === 'auto'
    ? matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark'
    : scheme;
}

function syncScheme() {
  document.documentElement.dataset.theme = resolveScheme(selectedScheme());
  appearanceEvents.dispatchEvent(new Event(appearanceEvent));
}

export function installAppearance() {
  const system = matchMedia('(prefers-color-scheme: light)');
  const storage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== colorSchemeStorageKey) return;
    inMemoryScheme = undefined;
    syncScheme();
  };
  system.addEventListener('change', syncScheme);
  window.addEventListener('storage', storage);
  syncScheme();
  return () => {
    system.removeEventListener('change', syncScheme);
    window.removeEventListener('storage', storage);
  };
}

function subscribeAppearance(listener: () => void) {
  appearanceEvents.addEventListener(appearanceEvent, listener);
  return () => appearanceEvents.removeEventListener(appearanceEvent, listener);
}

function setColorScheme(value: ColorScheme) {
  inMemoryScheme = value;
  try {
    localStorage.setItem(colorSchemeStorageKey, value);
  } catch {
    // empty-catch: intentional — the preference remains active in this tab.
  }
  syncScheme();
}

export function useResolvedAppearance() {
  return useSyncExternalStore(
    subscribeAppearance,
    () => resolveScheme(selectedScheme()),
    () => 'dark',
  );
}

export function hasLocalColorScheme() {
  try {
    const value = localStorage.getItem(colorSchemeStorageKey);
    return value === 'light' || value === 'dark' || value === 'auto';
  } catch {
    return false;
  }
}

interface PaletteChange {
  apply: () => void;
  transition?: ViewTransition;
}

let pendingPaletteChange: PaletteChange | undefined;

function transitionPalette(update: () => void) {
  const root = document.documentElement;
  pendingPaletteChange?.apply();
  pendingPaletteChange?.transition?.skipTransition();
  pendingPaletteChange = undefined;
  delete root.dataset.themeMotion;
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
  /* Theme switches fade the whole page; route transitions only animate the
     main stage. The marker lets the shared view-transition roles tell the two
     apart while the snapshot is being captured. */
  root.dataset.themeMotion = 'true';
  change.transition = document.startViewTransition(change.apply);
  const finish = () => {
    if (pendingPaletteChange !== change) return;
    pendingPaletteChange = undefined;
    delete root.dataset.themeMotion;
  };
  void change.transition.ready.catch(() => undefined);
  void change.transition.finished.then(finish, finish);
}

export function useAppearance() {
  const colorScheme = useSyncExternalStore(
    subscribeAppearance,
    selectedScheme,
    () => 'dark' as const,
  );
  const changeColorScheme = (value: ColorScheme) => transitionPalette(() => setColorScheme(value));
  return { colorScheme, changeColorScheme, setColorScheme };
}

/* Device-local reading preferences: interface text size (scales the rem
   base every rem-based size derives from) and the conversation column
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

/* Custom canvas colors follow the legacy contract: only the *lightness* of
   the pick survives — hue and saturation are forced to 0 so a custom
   background can never tint the UI — and the surface tokens are re-derived
   as neutral grayscale steps around it. An empty string means "theme
   default". The derivation is mirrored by a compact copy inside the head
   bootstrap script in root.tsx; keep the two in sync. */
const CUSTOM_CANVAS_VARS = [
  '--sc-canvas',
  '--sc-panel',
  '--sc-soft',
  '--sc-group',
  '--sc-sidebar',
  '--sc-float',
  '--sc-dialog',
  '--sc-composer-bg',
  '--sc-phone-chat',
  '--sc-phone-sheet',
  '--sc-phone-control',
  '--sc-phone-card',
  '--sc-phone-drawer',
  '--sc-phone-backdrop',
] as const;

function hexLightness(hex: string): number | null {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return ((Math.max(r, g, b) + Math.min(r, g, b)) / 2) * 100;
}

function gray(l: number) {
  return `hsl(0 0% ${Math.round(l)}%)`;
}

export function customCanvasVars(hex: string, dark: boolean): Record<string, string> | null {
  const l = hexLightness(hex);
  if (l == null) return null;
  let page: number, raised: number, surface: number, control: number;
  if (!dark) {
    page = l;
    if (l >= 95) {
      raised = 96;
      surface = 88;
      control = 76;
    } else {
      raised = Math.min(l + 4, 97);
      surface = Math.max(l - 6, 3);
      control = Math.max(l - 14, 0);
    }
  } else {
    page = l;
    if (l <= 5) {
      raised = 8;
      surface = 14;
      control = 22;
    } else {
      raised = Math.min(l + 3.5, 95);
      surface = Math.max(l - 2.7, 0);
      control = Math.max(l - 6.7, 0);
    }
  }
  return {
    '--sc-canvas': gray(page),
    '--sc-panel': gray(raised),
    '--sc-float': gray(raised),
    '--sc-dialog': gray(raised),
    '--sc-composer-bg': gray(control),
    '--sc-soft': gray(surface),
    '--sc-group': gray(surface),
    '--sc-sidebar': gray(surface),
    '--sc-phone-chat': gray(page),
    '--sc-phone-sheet': gray(raised),
    '--sc-phone-control': gray(surface),
    '--sc-phone-card': gray(raised),
    '--sc-phone-drawer': gray(surface),
    '--sc-phone-backdrop': gray(surface),
  };
}

export interface CanvasPrefs {
  backgroundDark: string;
  backgroundLight: string;
  showGrid: boolean;
}

export function applyDisplayPrefs(
  fontScale: FontScale,
  contentWidth: ContentWidth,
  canvas?: CanvasPrefs,
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = FONT_SIZE[fontScale];
  root.style.setProperty('--sc-content-width', COLUMN_WIDTH[contentWidth]);
  const dark = root.dataset.theme === 'dark';
  const vars = canvas
    ? customCanvasVars(dark ? canvas.backgroundDark : canvas.backgroundLight, dark)
    : null;
  for (const name of CUSTOM_CANVAS_VARS) {
    const value = vars?.[name];
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  if (vars) root.dataset.customCanvas = 'true';
  else delete root.dataset.customCanvas;
  root.dataset.showGrid = canvas?.showGrid === true ? 'true' : 'false';
}

/* Persist rehydration happens in an effect — one paint too late for values
   that size the entire interface. Reading the same key synchronously here
   means a returning visitor's first render already uses their font scale,
   column width and math preference; the later rehydration is a no-op
   rewrite of identical values. */
function readPersistedDisplayPrefs(): {
  fontScale: FontScale;
  contentWidth: ContentWidth;
  showMath: boolean;
  backgroundDark: string;
  backgroundLight: string;
  showGrid: boolean;
} {
  const fallback = {
    fontScale: 'm' as FontScale,
    contentWidth: 'normal' as ContentWidth,
    showMath: true,
    backgroundDark: '',
    backgroundLight: '',
    showGrid: false,
  };
  try {
    const raw = localStorage.getItem('socrates-web-display');
    if (!raw) return fallback;
    const state = (
      JSON.parse(raw) as {
        state?: {
          fontScale?: unknown;
          contentWidth?: unknown;
          showMath?: unknown;
          backgroundDark?: unknown;
          backgroundLight?: unknown;
          showGrid?: unknown;
        };
      }
    )?.state;
    if (!state || typeof state !== 'object') return fallback;
    const fontScale: FontScale =
      state.fontScale === 's' || state.fontScale === 'l' ? state.fontScale : 'm';
    const contentWidth: ContentWidth =
      state.contentWidth === 'narrow' || state.contentWidth === 'wide'
        ? state.contentWidth
        : 'normal';
    return {
      fontScale,
      contentWidth,
      showMath: typeof state.showMath === 'boolean' ? state.showMath : true,
      backgroundDark: typeof state.backgroundDark === 'string' ? state.backgroundDark : '',
      backgroundLight: typeof state.backgroundLight === 'string' ? state.backgroundLight : '',
      showGrid: state.showGrid === true,
    };
  } catch {
    return fallback;
  }
}

export const useDisplayPrefs = create<{
  fontScale: FontScale;
  contentWidth: ContentWidth;
  showMath: boolean;
  backgroundDark: string;
  backgroundLight: string;
  showGrid: boolean;
  setFontScale: (fontScale: FontScale) => void;
  setContentWidth: (contentWidth: ContentWidth) => void;
  setShowMath: (showMath: boolean) => void;
  setBackgroundDark: (backgroundDark: string) => void;
  setBackgroundLight: (backgroundLight: string) => void;
  setShowGrid: (showGrid: boolean) => void;
}>()(
  persist(
    (set) => ({
      ...readPersistedDisplayPrefs(),
      setFontScale: (fontScale) => set({ fontScale }),
      setContentWidth: (contentWidth) => set({ contentWidth }),
      setShowMath: (showMath) => set({ showMath }),
      setBackgroundDark: (backgroundDark) => set({ backgroundDark }),
      setBackgroundLight: (backgroundLight) => set({ backgroundLight }),
      setShowGrid: (showGrid) => set({ showGrid }),
    }),
    { name: 'socrates-web-display', skipHydration: true },
  ),
);
