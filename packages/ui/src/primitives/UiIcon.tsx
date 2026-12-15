/**
 * Glyph vocabulary for the shared shell (home shortcuts, composer, top bar,
 * sidebar).
 *
 * The package owns the names, not the artwork. Each name maps to a role in the
 * host icon registry, and the host renders the OpenAI Apps SDK UI geometry for
 * it (the production web icon registry). Keeping the vocabulary here lets `@socrates/ui`
 * stay DOM-free while every product surface draws one glyph set instead of a
 * second hand-drawn one.
 */
import type { ComponentType } from 'react';
import { useUiTheme } from './theme';

export const UI_GLYPH_NAMES = [
  'plus',
  'minus',
  'close',
  'paperclip',
  'image',
  'pen',
  'globe',
  'mic',
  'arrow-up',
  'stop',
  'waveform',
  'chevron-down',
  'chevron-right',
  'search',
  'new-chat',
  'panel',
  'share',
  'sliders',
  'sparkle',
  'compose',
  'library',
  'folder',
  'clock',
  'puzzle',
  'assistant',
  'site',
  'exam',
  'skills',
  'more',
  'drawer-images',
  'drawer-library',
  'drawer-folder',
  'drawer-sites',
  'drawer-more',
  'pin',
  'incognito',
] as const;

export type UiGlyphName = (typeof UI_GLYPH_NAMES)[number];

export interface UiIconRendererProps {
  name: UiGlyphName;
  size: number;
  color: string;
}

export type UiIconRenderer = ComponentType<UiIconRendererProps>;

export interface UiIconProps {
  name: UiGlyphName;
  size?: number;
  /** Defaults to the theme's ink; pass a palette colour for quieter glyphs. */
  color?: string;
}

/** A decorative glyph. Accessible names belong on the control around it. */
export function UiIcon({ name, size = 18, color }: UiIconProps) {
  const { colors, iconRenderer: Renderer } = useUiTheme();
  if (!Renderer) {
    return <span aria-hidden style={{ display: 'inline-block', width: size, height: size }} />;
  }
  return <Renderer name={name} size={size} color={color ?? colors.ink} />;
}
