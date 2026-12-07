import { EXTENSION_GLYPHS } from './extensionGlyphs.generated';
import { renderFilledGlyph } from './iconShape';

/** Small, synchronous entry point for the extension registry during boot. */
export function extensionIcon(role: keyof typeof EXTENSION_GLYPHS, size: number): string {
  return renderFilledGlyph(EXTENSION_GLYPHS[role], '0 0 24 24', size);
}
