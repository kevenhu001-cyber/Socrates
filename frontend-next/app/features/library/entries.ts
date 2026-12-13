import type { ArtifactItem, FileItem, LibraryEntry, Translate } from './types';

export function toFileEntry(file: FileItem, t: Translate): LibraryEntry {
  return {
    key: `file:${file.id}`,
    source: 'file',
    id: file.id,
    name: file.name || t({ en: 'Untitled file', zh: '未命名文件' }),
    kind: file.kind || 'file',
    size: file.size,
    mimeType: file.mimeType,
    uploadedAt: file.uploadedAt,
  };
}

export function toArtifactEntry(artifact: ArtifactItem, t: Translate): LibraryEntry {
  return {
    key: `artifact:${artifact.id}`,
    source: 'artifact',
    id: artifact.id,
    name: artifact.title || t({ en: 'Untitled artifact', zh: '未命名产物' }),
    kind: artifact.type || 'artifact',
    updatedAt: artifact.updatedAt,
    language: artifact.language,
    sourceText: artifact.source,
    version: artifact.version,
    visibility: artifact.visibility,
    shareToken: artifact.shareToken,
  };
}

