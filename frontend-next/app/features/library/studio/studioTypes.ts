export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ChecklistDocument {
  kind: 'checklist';
  title: string;
  subtitle?: string;
  sections: { id: string; title: string; items: ChecklistItem[] }[];
}

export interface StudioSlide {
  id: string;
  title: string;
  body: string;
  notes: string;
  layout: 'title' | 'content' | 'split';
  image?: string;
}

export interface SlidesDocument {
  kind: 'slides';
  title: string;
  slides: StudioSlide[];
}

export interface WritingDocument {
  kind: 'writing';
  title: string;
  body: string;
}

export type StudioDocument = ChecklistDocument | SlidesDocument | WritingDocument;

export const STUDIO_TYPES = { checklist: 'studio-checklist', slides: 'studio-slides', writing: 'studio-writing' } as const;

export function isStudioType(type: string) {
  return type === STUDIO_TYPES.checklist || type === STUDIO_TYPES.slides || type === STUDIO_TYPES.writing;
}

export function studioPath(id: string) {
  return '/library/studio/' + encodeURIComponent(id);
}
