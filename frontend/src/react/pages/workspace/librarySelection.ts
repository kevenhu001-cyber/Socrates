import type { LibraryDisplayItem } from './library.types';

export type LibrarySelectionTarget = Readonly<Pick<LibraryDisplayItem, 'id' | 'itemType'>>;

/** A raw ID can exist independently in both collections. */
export function librarySelectionKey({ itemType, id }: LibrarySelectionTarget): string {
  return `${itemType}:${id}`;
}
