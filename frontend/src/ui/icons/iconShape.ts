/** Glyph geometry vocabulary shared by every icon collection.
 *
 * It lives in its own module so a collection can type its shapes without
 * importing a sibling collection: `interfaceIcons.ts` reads `openaiGlyphs.ts`
 * for the OpenAI marks, and `openaiGlyphs.ts` needs the shape type. Defining
 * the type inside `interfaceIcons.ts` made those two files import each other.
 */

export type ShapeTag = 'path' | 'rect' | 'circle';
export type IconShape = readonly [ShapeTag, Readonly<Record<string, string | number>>];
