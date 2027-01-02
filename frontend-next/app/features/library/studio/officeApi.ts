import { api, apiData, apiResponse, ApiError } from '../../../lib/api';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PPTX_MIME =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface OfficeFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: string;
  sha256?: string;
}

export const isDocxMime = (mime?: string) => mime === DOCX_MIME;
export const isPptxMime = (mime?: string) => mime === PPTX_MIME;
export const isXlsxMime = (mime?: string) => mime === XLSX_MIME;
export const isOfficeMime = (mime?: string) => isDocxMime(mime) || isPptxMime(mime) || isXlsxMime(mime);

export interface OfficeEditorHandle {
  /** Commit an active cell editor before the host takes its save snapshot. */
  commitPendingEdit?(): void;
  /** Serialize the editor's current document. */
  save(): Promise<Uint8Array | null>;
  /** The vendor editor facade (docx `Editor` / pptx `PptxEditorInstance`). */
  getEditor(): unknown;
}

export interface OfficeSurfaceProps {
  bytes: Uint8Array;
  title: string;
  colorMode: 'light' | 'dark';
  chinese: boolean;
  onChange: () => void;
  onPendingChange?: (pending: boolean) => void;
  onTitleChange?: (title: string) => void;
  onRequestSave: () => void;
}

const BASE = '/api/v2/files/';

export function getOfficeFile(id: string, signal?: AbortSignal) {
  return api<OfficeFileMeta>(BASE + encodeURIComponent(id), { signal });
}

export async function getOfficeFileBytes(id: string, signal?: AbortSignal) {
  const response = await apiResponse(BASE + encodeURIComponent(id) + '/raw', { signal });
  if (!response.ok) throw new ApiError(response.status, response.statusText);
  return new Uint8Array(await response.arrayBuffer());
}

/** Server-side text extraction (same pipeline chat attachments use). */
export function getOfficeFileText(id: string, signal?: AbortSignal) {
  return api<{ ok?: boolean; text?: string; error?: string }>(
    BASE + encodeURIComponent(id) + '/content',
    { signal },
  );
}

function officeForm(name: string, mime: string, bytes: Uint8Array) {
  const form = new FormData();
  form.append('file', new Blob([bytes.buffer as ArrayBuffer], { type: mime }), name);
  return form;
}

export async function uploadOfficeFile(name: string, mime: string, bytes: Uint8Array) {
  const response = await apiResponse('/api/v2/files', {
    method: 'POST',
    body: officeForm(name, mime, bytes),
  });
  return apiData<OfficeFileMeta>(response);
}

export async function saveOfficeFile(id: string, name: string, mime: string, bytes: Uint8Array) {
  const form = officeForm(name, mime, bytes);
  form.append('name', name);
  const response = await apiResponse(BASE + encodeURIComponent(id) + '/content', {
    method: 'PUT',
    body: form,
  });
  return apiData<OfficeFileMeta>(response);
}
