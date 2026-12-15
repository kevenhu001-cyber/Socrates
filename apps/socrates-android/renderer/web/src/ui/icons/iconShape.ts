/** Glyph geometry vocabulary shared by every icon collection.
 *
 * It lives in its own module so a collection can type its shapes without
 * importing a sibling collection: `interfaceIcons.ts` reads `openaiGlyphs.generated.ts`
 * for the OpenAI marks, and `openaiGlyphs.generated.ts` needs the shape type. Defining
 * the type inside `interfaceIcons.ts` made those two files import each other.
 */

export type ShapeTag = 'path' | 'rect' | 'circle';
export type IconShape = readonly [ShapeTag, Readonly<Record<string, string | number>>];

/** Serialize static, trusted icon attributes only. */
export function shapeMarkup(shapes: readonly IconShape[]): string {
  return shapes
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([key, value]) => {
          const attribute =
            key === 'fillRule' ? 'fill-rule' : key === 'clipRule' ? 'clip-rule' : key;
          return `${attribute}="${value}"`;
        })
        .join(' ');
      return `<${tag} ${attributes}/>`;
    })
    .join('');
}

export function renderFilledGlyph(
  shapes: readonly IconShape[],
  viewBox: string,
  size?: number,
): string {
  const dimensions = size === undefined ? '' : ` width="${size}" height="${size}"`;
  return `<svg viewBox="${viewBox}"${dimensions} fill="currentColor" stroke="none" data-icon-source="openai-apps-sdk" aria-hidden="true" focusable="false">${shapeMarkup(shapes)}</svg>`;
}
