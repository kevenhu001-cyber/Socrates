import { api } from '../../lib/api';
import type {
  ArtifactItem,
  ArtifactsResponse,
  FileContentResponse,
  FileItem,
  FilesResponse,
  LibraryData,
  LibrarySource,
} from './types';

const FILES_PATH = '/api/v2/files';
const ARTIFACTS_PATH = '/api/v2/artifacts';

export async function fetchLibrary(): Promise<LibraryData> {
  const [filesResponse, artifactsResponse] = await Promise.all([
    api<FilesResponse>(`${FILES_PATH}?limit=200`),
    api<ArtifactsResponse>(`${ARTIFACTS_PATH}?limit=200`),
  ]);
  return {
    files: Array.isArray(filesResponse.files) ? filesResponse.files : [],
    artifacts: Array.isArray(artifactsResponse.artifacts) ? artifactsResponse.artifacts : [],
  };
}

export function uploadFile(file: File): Promise<FileItem> {
  const body = new FormData();
  body.append('file', file);
  return api<FileItem>(FILES_PATH, { method: 'POST', body });
}

export function renameEntry(
  source: LibrarySource,
  id: string,
  name: string,
): Promise<FileItem | ArtifactItem> {
  const path =
    source === 'file'
      ? `${FILES_PATH}/${encodeURIComponent(id)}`
      : `${ARTIFACTS_PATH}/${encodeURIComponent(id)}`;
  const body = source === 'file' ? { name } : { title: name };
  return api<FileItem | ArtifactItem>(path, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteEntry(source: LibrarySource, id: string): Promise<void> {
  const path =
    source === 'file'
      ? `${FILES_PATH}/${encodeURIComponent(id)}`
      : `${ARTIFACTS_PATH}/${encodeURIComponent(id)}`;
  return api<void>(path, { method: 'DELETE' });
}

/**
 * The server turns PDFs, Office documents, EPUB/RTF and plain text into the
 * same text preview the model reads, capped to its preview budget.
 */
export function fetchFileContent(id: string): Promise<FileContentResponse> {
  return api<FileContentResponse>(`${FILES_PATH}/${encodeURIComponent(id)}/content`);
}
