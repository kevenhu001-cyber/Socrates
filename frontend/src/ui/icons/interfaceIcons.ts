/** Single glyph source: OpenAI Apps SDK UI geometry vendored by
 * `scripts/sync-apps-sdk-icons.mjs`. React and the HTML renderers both read
 * this module, so a surface can never drift to a second icon set. */
import { OPENAI_GLYPHS, getGlyphViewBox } from './openaiGlyphs.generated';
import { renderFilledGlyph, shapeMarkup, type IconShape } from './iconShape';

export { isOpenAIGlyph } from './openaiGlyphs.generated';
export type { IconShape, ShapeTag } from './iconShape';

/** Line weight for the few vendor marks that are not SDK glyphs. */
export const INTERFACE_ICON_STROKE = 1.5;

export type InterfaceIconName = keyof typeof OPENAI_GLYPHS;

export function getInterfaceIconViewBox(name: InterfaceIconName): string {
  return getGlyphViewBox(name);
}

export function getInterfaceIconShapes(name: InterfaceIconName): readonly IconShape[] {
  return OPENAI_GLYPHS[name];
}

export function interfaceIconInnerHtml(name: InterfaceIconName): string {
  return shapeMarkup(getInterfaceIconShapes(name));
}

export function interfaceIcon(name: InterfaceIconName, size?: number): string {
  return renderFilledGlyph(getInterfaceIconShapes(name), getInterfaceIconViewBox(name), size);
}
