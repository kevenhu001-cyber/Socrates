import type { SlideElement, StudioSlide } from './studioTypes';

type TextElement = Extract<SlideElement, { kind: 'text' }>;
const frame = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/** Shape conversion at the view/edit boundary: older saved pages are not
 * rewritten just by opening them. These frames match the legacy PPT export. */
export function slideElementsFor(slide: StudioSlide, layout = slide.layout): SlideElement[] {
  if (slide.elements !== undefined) return slide.elements;
  const cover = layout === 'title';
  const split = layout === 'split';
  const picture = slide.image;
  const titleFrame = cover
    ? picture
      ? frame(7, 5, 86, 15)
      : frame(7, 29, 86, 19)
    : split
      ? picture
        ? frame(7, 18, 40, 24)
        : frame(7, 18, 37, 64)
      : frame(7, 10, picture ? 42 : 86, 18);
  const textFrame = cover
    ? picture
      ? frame(7, 21, 86, 11)
      : frame(7, 51, 86, 39)
    : split
      ? picture
        ? frame(7, 44, 40, 47)
        : frame(48, 18, 45, 73)
      : frame(7, 30, picture ? 42 : 86, 61);
  const bodyFont = cover ? (picture ? 21 : 23.5) : 25;
  const align = cover ? 'center' : 'left';
  const body: TextElement = {
    id: slide.id + ':body',
    kind: 'text',
    text: slide.body,
    fontSize: bodyFont,
    align,
    ...textFrame,
  };
  const title: TextElement = {
    id: slide.id + ':title',
    kind: 'text',
    text: slide.title,
    fontSize: cover ? (picture ? 57 : 68) : split ? 49 : 43,
    fontFace: cover ? 'Georgia' : undefined,
    bold: !cover,
    italic: cover,
    align,
    ...titleFrame,
  };
  const photo = cover
    ? frame(7, 35, 86, 59)
    : split
      ? frame(50, 0, 50, 100)
      : frame(53, 10, 41, 80);
  return picture
    ? [
        title,
        body,
        {
          id: slide.id + ':image',
          kind: 'image',
          src: picture,
          fit: split ? 'cover' : 'contain',
          ...photo,
        },
      ]
    : [title, body];
}

export function slideWithElements(slide: StudioSlide, elements: SlideElement[]): StudioSlide {
  const text = elements.filter(
    (item): item is TextElement => item.kind === 'text' && Boolean(item.text.trim()),
  );
  const title = text.find((item) => item.id.endsWith(':title')) ?? text[0];
  return {
    ...slide,
    elements,
    image: undefined,
    title: title?.text ?? '',
    body: text
      .filter((item) => item !== title)
      .map((item) => item.text)
      .join('\n'),
  };
}
