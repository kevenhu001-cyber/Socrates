export interface FileItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: string;
  sha256?: string;
  sessionId?: string | null;
  uploadedAt?: string;
}

export interface ArtifactItem {
  id: string;
  type: string;
  title: string;
  source: string;
  language?: string | null;
  sessionId?: string | null;
  messageId?: string | null;
  projectId?: string | null;
  visibility?: string;
  shareToken?: string | null;
  version?: number;
  createdAt: string;
  updatedAt: string;
}

export interface FilesResponse {
  files: FileItem[];
  nextCursor?: string | null;
}

export interface ArtifactsResponse {
  artifacts: ArtifactItem[];
  nextCursor?: string | null;
}

export interface LibraryData {
  files: FileItem[];
  artifacts: ArtifactItem[];
}

export interface FileContentResponse {
  ok: boolean;
  id: string;
  name: string;
  mimeType: string;
  kind: string;
  text: string;
  truncated: boolean;
  meta?: Record<string, unknown>;
  error?: string;
  errorCode?: string;
}

export type LibrarySource = 'file' | 'artifact';

export interface LibraryEntry {
  key: string;
  source: LibrarySource;
  id: string;
  name: string;
  kind: string;
  size?: number;
  mimeType?: string;
  uploadedAt?: string;
  updatedAt?: string;
  language?: string | null;
  sourceText?: string;
  version?: number;
  visibility?: string;
  shareToken?: string | null;
}

export type Translate = (text: { en: string; zh: string }) => string;
