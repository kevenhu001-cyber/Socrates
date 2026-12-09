import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/* Device-local reading preferences: interface text size (scales the rem
   base every Mantine size derives from) and the conversation column
   width (the --sc-content-width custom property the transcript reads).
   Kept on-device like the tone preset — they describe this screen, not
   the account. */

export type FontScale = 's' | 'm' | 'l';
export type ContentWidth = 'narrow' | 'normal' | 'wide';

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

export const useDisplayPrefs = create<{
  fontScale: FontScale;
  contentWidth: ContentWidth;
  setFontScale: (fontScale: FontScale) => void;
  setContentWidth: (contentWidth: ContentWidth) => void;
}>()(
  persist(
    (set) => ({
      fontScale: 'm',
      contentWidth: 'normal',
      setFontScale: (fontScale) => set({ fontScale }),
      setContentWidth: (contentWidth) => set({ contentWidth }),
    }),
    { name: 'socrates-web-display', skipHydration: true },
  ),
);
