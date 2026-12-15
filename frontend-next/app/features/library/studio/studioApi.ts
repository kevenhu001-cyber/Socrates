import { api, ApiError } from '../../../lib/api';
import { isOfficeMime, type OfficeFileMeta } from './officeApi';
import type { ArtifactItem } from '../types';
import { usePreferences } from '../../../lib/language';
import { palettes, STUDIO_TYPES } from './studioTypes';
import type {
  SlideComment,
  SlideElement,
  SlidesDocument,
  StudioDocument,
  StudioSlide,
} from './studioTypes';

const path = '/api/v2/artifacts';

export function readStudioArtifact(id: string, signal?: AbortSignal) {
  return api<ArtifactItem>(path + '/' + encodeURIComponent(id), { signal });
}

export type StudioTarget =
  | { kind: 'artifact'; artifact: ArtifactItem; document: StudioDocument }
  | { kind: 'office'; file: OfficeFileMeta }
  | { kind: 'invalid' };

/* Studio routes serve two document families: JSON artifacts (checklists,
   markdown, legacy slide/writing docs) and real Office files (.docx/.pptx)
   stored in the files table. The server resolves both in one request so an
   expected 404 never hits the browser console; artifacts win on id
   collision. Shared by the studio page and the sidebar's active-document
   widget so both read the same query cache. */
export async function readStudioTarget(id: string, signal?: AbortSignal): Promise<StudioTarget> {
  const resolved = await api<{
    kind: 'artifact' | 'file';
    artifact?: ArtifactItem;
    file?: OfficeFileMeta;
  }>('/api/v2/studio/resolve/' + encodeURIComponent(id), { signal });
  if (resolved.kind === 'artifact' && resolved.artifact) {
    const document = parseStudioArtifact(resolved.artifact);
    return document
      ? { kind: 'artifact', artifact: resolved.artifact, document }
      : { kind: 'invalid' };
  }
  if (resolved.kind === 'file' && resolved.file) {
    if (!isOfficeMime(resolved.file.mimeType)) throw new ApiError(404, 'File not found');
    return { kind: 'office', file: resolved.file };
  }
  throw new ApiError(404, 'Studio document not found');
}

const obj = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object');
const str = (value: unknown): value is string => typeof value === 'string';
const picture = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

const elementLimit = 200;
const commentLimit = 200;
const boundedText = (value: unknown, max: number): value is string =>
  str(value) && value.length <= max;
const idText = (value: unknown): value is string =>
  boundedText(value, 128) && Boolean(value.trim());
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const optionalBool = (value: unknown) => value === undefined || typeof value === 'boolean';

function elementPicture(value: unknown): value is string {
  if (!boundedText(value, 1_500_000)) return false;
  const match = picture.exec(value);
  if (!match || match[2].length < 16 || match[2].length % 4 !== 0) return false;
  const signature = atob(match[2].slice(0, 16));
  if (match[1] === 'png') return signature.startsWith('\x89PNG\x0d\x0a\x1a\x0a');
  if (match[1] === 'jpeg') return signature.startsWith('\xff\xd8\xff');
  return signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP';
}

function isSlideElement(value: unknown): value is SlideElement {
  if (
    !obj(value) ||
    !idText(value.id) ||
    !inRange(value.x, 0, 100) ||
    !inRange(value.y, 0, 100) ||
    !inRange(value.w, 0.000001, 100) ||
    !inRange(value.h, 0.000001, 100) ||
    value.x + value.w > 100.000001 ||
    value.y + value.h > 100.000001
  )
    return false;
  if (value.kind === 'image') {
    return (
      elementPicture(value.src) &&
      (value.alt === undefined || boundedText(value.alt, 1000)) &&
      (value.fit === undefined || value.fit === 'cover' || value.fit === 'contain')
    );
  }
  return (
    value.kind === 'text' &&
    boundedText(value.text, 120_000) &&
    inRange(value.fontSize, 1, 400) &&
    (value.color === undefined || (str(value.color) && /^[0-9a-f]{6}$/i.test(value.color))) &&
    (value.fontFace === undefined ||
      (boundedText(value.fontFace, 128) && Boolean(value.fontFace.trim()))) &&
    optionalBool(value.bold) &&
    optionalBool(value.italic) &&
    (value.align === undefined ||
      value.align === 'left' ||
      value.align === 'center' ||
      value.align === 'right')
  );
}

function isSlideComment(value: unknown): value is SlideComment {
  return (
    obj(value) &&
    idText(value.id) &&
    boundedText(value.text, 4000) &&
    Boolean(value.text.trim()) &&
    Array.isArray(value.elementIds) &&
    value.elementIds.length <= elementLimit &&
    value.elementIds.every(idText) &&
    boundedText(value.createdAt, 40) &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    optionalBool(value.resolved)
  );
}

function records<T extends { id: string }>(
  value: unknown,
  limit: number,
  valid: (item: unknown) => item is T,
) {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const kept = value.slice(0, limit).filter((item): item is T => {
    if (!valid(item) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return kept.length || value.length === 0 ? kept : undefined;
}

function normalizeSlide({ elements, comments, ...legacy }: StudioSlide): StudioSlide {
  const validElements = records(elements, elementLimit, isSlideElement);
  const validComments = records(comments, commentLimit, isSlideComment);
  // Keep comment anchors even if the corresponding element was removed.
  return {
    ...legacy,
    ...(validElements && { elements: validElements }),
    ...(validComments && { comments: validComments }),
  };
}

function validForSave<T extends { id: string }>(
  value: T[] | undefined,
  limit: number,
  valid: (item: unknown) => item is T,
) {
  return (
    value === undefined ||
    (Array.isArray(value) && records(value, limit, valid)?.length === value.length)
  );
}

export function parseStudioArtifact(
  row: Pick<ArtifactItem, 'source' | 'type' | 'title'>,
): StudioDocument | null {
  let doc: unknown;
  try {
    doc = JSON.parse(row.source);
  } catch {
    return null;
  }
  if (!obj(doc) || !str(doc.title)) return null;
  if (row.type === STUDIO_TYPES.writing && doc.kind === 'writing' && str(doc.body)) {
    if (doc.format === 'word') {
      if (!obj(doc.content) || doc.content.type !== 'doc' || !Array.isArray(doc.content.content))
        return null;
      return {
        kind: 'writing',
        format: 'word',
        title: row.title || doc.title,
        body: doc.body,
        content: doc.content,
      };
    }
    return { kind: 'writing', title: row.title || doc.title, body: doc.body };
  }
  if (
    row.type === STUDIO_TYPES.checklist &&
    doc.kind === 'checklist' &&
    Array.isArray(doc.sections) &&
    (doc.subtitle === undefined || str(doc.subtitle)) &&
    doc.sections.every(
      (s: unknown) =>
        obj(s) &&
        str(s.id) &&
        str(s.title) &&
        Array.isArray(s.items) &&
        s.items.every(
          (i: unknown) => obj(i) && str(i.id) && str(i.text) && typeof i.done === 'boolean',
        ),
    )
  ) {
    return {
      ...(doc as unknown as StudioDocument & { kind: 'checklist' }),
      title: row.title || doc.title,
    };
  }
  if (
    row.type === STUDIO_TYPES.slides &&
    doc.kind === 'slides' &&
    (doc.theme === undefined || (str(doc.theme) && Object.hasOwn(palettes, doc.theme))) &&
    Array.isArray(doc.slides) &&
    doc.slides.length > 0 &&
    doc.slides.every(
      (s: unknown) =>
        obj(s) &&
        str(s.id) &&
        str(s.title) &&
        str(s.body) &&
        str(s.notes) &&
        (s.layout === 'title' || s.layout === 'content' || s.layout === 'split') &&
        (s.image === undefined || (str(s.image) && picture.test(s.image))),
    )
  ) {
    return {
      ...(doc as unknown as SlidesDocument),
      title: row.title || doc.title,
      slides: (doc.slides as StudioSlide[]).map(normalizeSlide),
    };
  }
  return null;
}

function payload(doc: StudioDocument) {
  if (
    doc.kind === 'slides' &&
    doc.slides.some(
      (slide) =>
        !validForSave(slide.elements, elementLimit, isSlideElement) ||
        !validForSave(slide.comments, commentLimit, isSlideComment),
    )
  ) {
    throw new Error(
      usePreferences.getState().language === 'zh'
        ? '画布元素或评论无效，或已超出数量和大小限制。请调整后再保存。'
        : 'Slide elements or comments are invalid or over their limits. Adjust them and try saving again.',
    );
  }
  const source = JSON.stringify(doc);
  if (source.length > 3_000_000) throw new Error('STUDIO_TOO_LARGE');
  return { source, title: doc.title.trim().slice(0, 255) };
}

export function createStudioDocument(doc: StudioDocument) {
  return api<ArtifactItem>(path, {
    method: 'POST',
    body: JSON.stringify({ ...payload(doc), type: STUDIO_TYPES[doc.kind], language: 'json' }),
  });
}

export function saveStudioDocument(id: string, doc: StudioDocument) {
  return api<ArtifactItem>(path + '/' + encodeURIComponent(id), {
    method: 'PATCH',
    body: JSON.stringify(payload(doc)),
  });
}
