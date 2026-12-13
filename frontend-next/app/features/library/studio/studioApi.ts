import { api } from '../../../lib/api';
import type { ArtifactItem } from '../types';
import { STUDIO_TYPES, type StudioDocument } from './studioTypes';

const path = '/api/v2/artifacts';

export function readStudioArtifact(id: string, signal?: AbortSignal) {
  return api<ArtifactItem>(path + '/' + encodeURIComponent(id), { signal });
}

const obj = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object');
const str = (value: unknown): value is string => typeof value === 'string';
const picture = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function parseStudioArtifact(row: Pick<ArtifactItem, 'source' | 'type' | 'title'>): StudioDocument | null {
  let doc: unknown;
  try { doc = JSON.parse(row.source); } catch { return null; }
  if (!obj(doc) || !str(doc.title)) return null;
  if (row.type === STUDIO_TYPES.writing && doc.kind === 'writing' && str(doc.body)) {
    return { kind: 'writing', title: row.title || doc.title, body: doc.body };
  }
  if (row.type === STUDIO_TYPES.checklist && doc.kind === 'checklist' && Array.isArray(doc.sections)
    && (doc.subtitle === undefined || str(doc.subtitle))
    && doc.sections.every((s: unknown) => obj(s) && str(s.id) && str(s.title) && Array.isArray(s.items)
      && s.items.every((i: unknown) => obj(i) && str(i.id) && str(i.text) && typeof i.done === 'boolean'))) {
    return { ...(doc as unknown as StudioDocument & { kind: 'checklist' }), title: row.title || doc.title };
  }
  if (row.type === STUDIO_TYPES.slides && doc.kind === 'slides' && Array.isArray(doc.slides) && doc.slides.length > 0
    && doc.slides.every((s: unknown) => obj(s) && str(s.id) && str(s.title) && str(s.body) && str(s.notes)
      && (s.layout === 'title' || s.layout === 'content' || s.layout === 'split')
      && (s.image === undefined || (str(s.image) && picture.test(s.image))))) {
    return { ...(doc as unknown as StudioDocument & { kind: 'slides' }), title: row.title || doc.title };
  }
  return null;
}

function payload(doc: StudioDocument) {
  const source = JSON.stringify(doc);
  if (source.length > 3_000_000) throw new Error('STUDIO_TOO_LARGE');
  return { source, title: doc.title.trim().slice(0, 255) };
}

export function createStudioDocument(doc: StudioDocument) {
  return api<ArtifactItem>(path, { method: 'POST',
    body: JSON.stringify({ ...payload(doc), type: STUDIO_TYPES[doc.kind], language: 'json' }) });
}

export function saveStudioDocument(id: string, doc: StudioDocument) {
  return api<ArtifactItem>(path + '/' + encodeURIComponent(id), { method: 'PATCH',
    body: JSON.stringify(payload(doc)) });
}
