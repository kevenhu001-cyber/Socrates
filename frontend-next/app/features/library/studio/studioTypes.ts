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

/** Coordinates and sizes are percentages of the 16:9 slide, independent of zoom. */
interface SlideFrame {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SlideElement = SlideFrame &
  (
    | {
        kind: 'text';
        text: string;
        fontSize: number;
        color?: string;
        fontFace?: string;
        bold?: boolean;
        italic?: boolean;
        align?: 'left' | 'center' | 'right';
      }
    | { kind: 'image'; src: string; alt?: string; fit?: 'cover' | 'contain' }
  );

export interface SlideComment {
  id: string;
  text: string;
  elementIds: string[];
  createdAt: string;
  resolved?: boolean;
}

export interface StudioSlide {
  id: string;
  title: string;
  body: string;
  notes: string;
  layout: 'title' | 'content' | 'split';
  image?: string;
  elements?: SlideElement[];
  comments?: SlideComment[];
}

export const palettes = {
  paper: { background: 'FAF4F0', ink: '312A28' },
  ocean: { background: '122740', ink: 'E3F3FF' },
  sage: { background: 'E2F0E8', ink: '164334' },
  ink: { background: 'FFFFFF', ink: '1B263B' },
} as const;

export interface SlidesDocument {
  theme?: keyof typeof palettes;
  kind: 'slides';
  title: string;
  slides: StudioSlide[];
}

export interface WritingDocument {
  kind: 'writing';
  format?: 'word';
  content?: import('@tiptap/react').JSONContent;
  title: string;
  body: string;
}

export type StudioDocument = ChecklistDocument | SlidesDocument | WritingDocument;

export const STUDIO_TYPES = {
  checklist: 'studio-checklist',
  slides: 'studio-slides',
  writing: 'studio-writing',
} as const;

export function isStudioType(type: string) {
  return (
    type === STUDIO_TYPES.checklist || type === STUDIO_TYPES.slides || type === STUDIO_TYPES.writing
  );
}

export function studioPath(id: string) {
  return '/library/studio/' + encodeURIComponent(id);
}
