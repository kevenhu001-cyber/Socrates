import { infiniteQueryOptions } from '@tanstack/react-query';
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

/** Shared by the list query and the share action so a publish/revoke refreshes
 *  the row that opened the dialog. */
export const LIBRARY_QUERY_KEY = ['library', 'entries'] as const;

export interface LibraryPageData extends LibraryData {
  filesCursor: string | null;
  artifactsCursor: string | null;
}

// Undefined starts a source; null means that source has no more pages.
interface LibraryPageParam {
  filesCursor: string | null | undefined;
  artifactsCursor: string | null | undefined;
}

export const FIRST_LIBRARY_PAGE: LibraryPageParam = {
  filesCursor: undefined,
  artifactsCursor: undefined,
};

export async function fetchLibraryPage(
  { filesCursor, artifactsCursor }: LibraryPageParam,
  signal?: AbortSignal,
  query = '',
): Promise<LibraryPageData> {
  const filesQuery = new URLSearchParams({ limit: '200' });
  if (filesCursor) filesQuery.set('cursor', filesCursor);
  const artifactsQuery = new URLSearchParams({ limit: '200' });
  if (artifactsCursor) artifactsQuery.set('cursor', artifactsCursor);
  if (query) {
    filesQuery.set('q', query);
    artifactsQuery.set('q', query);
  }
  const [filesResponse, artifactsResponse] = await Promise.all([
    filesCursor === null ? null : api<FilesResponse>(`${FILES_PATH}?${filesQuery}`, { signal }),
    artifactsCursor === null
      ? null
      : api<ArtifactsResponse>(`${ARTIFACTS_PATH}?${artifactsQuery}`, { signal }),
  ]);
  return {
    files: Array.isArray(filesResponse?.files) ? filesResponse.files : [],
    artifacts: Array.isArray(artifactsResponse?.artifacts) ? artifactsResponse.artifacts : [],
    filesCursor: filesResponse?.nextCursor ?? null,
    artifactsCursor: artifactsResponse?.nextCursor ?? null,
  };
}

export function libraryQueryOptions(query = '') {
  return infiniteQueryOptions({
    queryKey: query ? ([...LIBRARY_QUERY_KEY, query] as const) : LIBRARY_QUERY_KEY,
    initialPageParam: FIRST_LIBRARY_PAGE,
    queryFn: ({ pageParam, signal }) => fetchLibraryPage(pageParam, signal, query),
    getNextPageParam: (lastPage) =>
      lastPage.filesCursor || lastPage.artifactsCursor
        ? { filesCursor: lastPage.filesCursor, artifactsCursor: lastPage.artifactsCursor }
        : undefined,
  });
}

export async function fetchLibrary(): Promise<LibraryData> {
  const page = await fetchLibraryPage(FIRST_LIBRARY_PAGE);
  return { files: page.files, artifacts: page.artifacts };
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
