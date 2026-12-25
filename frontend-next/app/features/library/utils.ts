import {
  CodeIcon,
  DiagramIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileCodeIcon,
  FileIcon,
  FileImageIcon,
  FilePresentationIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  ImageIcon,
  SlidersIcon,
  type UiIcon,
} from '../../ui/icons';
import type { LibraryEntry, Translate } from './types';

export type PreviewKind =
  'image' | 'video' | 'audio' | 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'text' | 'unsupported';

/** OOXML office formats render through local preview engines (see
    `preview/`); everything else keeps its media/text path. Checked before
    the text-extension fallback so docx/xlsx/pptx are never flattened to the
    server-extracted text. */
const OFFICE_EXTENSION_KINDS: Readonly<Record<string, PreviewKind>> = {
  docx: 'docx',
  pptx: 'pptx',
  xlsx: 'xlsx',
};

const OFFICE_MIME_KINDS: Readonly<Record<string, PreviewKind>> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'c',
  'h',
  'cpp',
  'css',
  'scss',
  'html',
  'htm',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'log',
  'rtf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'odt',
  'ods',
  'odp',
  'epub',
]);

const ARCHIVE_EXTENSIONS = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'bz2']);
const SPREADSHEET_EXTENSIONS = new Set(['csv', 'tsv', 'xls', 'xlsx', 'ods']);
const CODE_EXTENSIONS = new Set([
  'json',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'c',
  'h',
  'cpp',
  'css',
  'scss',
  'html',
  'htm',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
]);

export function fileExtension(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index + 1).toLowerCase() : '';
}

export function rawFileUrl(id: string): string {
  return `/api/v2/files/${encodeURIComponent(id)}/raw`;
}

export function inlineFileUrl(id: string): string {
  return `${rawFileUrl(id)}?inline=1`;
}

export function formatBytes(size: number | undefined): string {
  if (!size || size <= 0) return '—';
  if (size < 1024) return `${size} B`;
  const kilobytes = size / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes < 10 ? kilobytes.toFixed(1) : Math.round(kilobytes)} KB`;
  }
  const megabytes = kilobytes / 1024;
  if (megabytes < 1024) {
    return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;
  }
  const gigabytes = megabytes / 1024;
  return `${gigabytes < 10 ? gigabytes.toFixed(1) : Math.round(gigabytes)} GB`;
}

export function formatLibraryDate(value: string | undefined, t: Translate): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(t({ en: 'en-US', zh: 'zh-CN' }), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function getPreviewKind(entry: LibraryEntry): PreviewKind {
  if (entry.source === 'artifact') return 'text';
  const mime = (entry.mimeType ?? '').split(';', 1)[0].trim().toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'pdf';
  if (Object.hasOwn(OFFICE_MIME_KINDS, mime)) return OFFICE_MIME_KINDS[mime];

  // Chat history and generated files may only carry a filename.
  const extension = fileExtension(entry.name);
  if (extension === 'pdf' || entry.kind === 'pdf') return 'pdf';
  if (Object.hasOwn(OFFICE_EXTENSION_KINDS, extension)) return OFFICE_EXTENSION_KINDS[extension];
  if (entry.kind === 'image' || /^(?:png|jpe?g|gif|webp|avif|bmp|svg|ico)$/.test(extension))
    return 'image';
  if (entry.kind === 'video' || /^(?:mp4|webm|mov|m4v|ogv)$/.test(extension)) return 'video';
  if (entry.kind === 'audio' || /^(?:mp3|wav|ogg|m4a|aac|flac|opus|oga)$/.test(extension))
    return 'audio';
  if (
    mime.startsWith('text/') ||
    /^application\/(?:json|xml|javascript|x-yaml|.+\+json)$/.test(mime) ||
    TEXT_EXTENSIONS.has(extension)
  )
    return 'text';
  if (
    entry.kind === 'text' ||
    entry.kind === 'code' ||
    entry.kind === 'csv' ||
    entry.kind === 'chart'
  ) {
    return 'text';
  }
  return 'unsupported';
}

export function isImageEntry(entry: LibraryEntry): boolean {
  return getPreviewKind(entry) === 'image';
}

export type LibraryTypeFilter =
  | 'all'
  | 'image'
  | 'document'
  | 'spreadsheet'
  | 'code'
  | 'audio'
  | 'video'
  | 'experiment'
  | 'other';
export type LibraryDateFilter = 'any' | '7d' | '30d' | 'month';

const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'epub',
  'ppt',
  'pptx',
  'odp',
  'txt',
  'md',
  'markdown',
]);
const DOCUMENT_KINDS = new Set(['pdf', 'doc', 'docx', 'odt', 'rtf', 'epub', 'ppt', 'pptx', 'odp']);
const SPREADSHEET_KINDS = new Set(['csv', 'xls', 'xlsx', 'ods']);

export function libraryTypeBucket(entry: LibraryEntry): Exclude<LibraryTypeFilter, 'all'> {
  if (entry.source === 'artifact') {
    if (entry.kind === 'socrates-experiment') return 'experiment';
    if (entry.kind === 'svg') return 'image';
    if (entry.kind === 'html' || entry.kind === 'react' || entry.kind === 'code') return 'code';
    return 'document';
  }
  const mime = (entry.mimeType ?? '').toLowerCase();
  const extension = fileExtension(entry.name);
  if (mime.startsWith('image/') || entry.kind === 'image') return 'image';
  if (mime.startsWith('audio/') || entry.kind === 'audio') return 'audio';
  if (mime.startsWith('video/') || entry.kind === 'video') return 'video';
  if (SPREADSHEET_EXTENSIONS.has(extension) || SPREADSHEET_KINDS.has(entry.kind))
    return 'spreadsheet';
  if (CODE_EXTENSIONS.has(extension) || entry.kind === 'code') return 'code';
  if (
    DOCUMENT_KINDS.has(entry.kind) ||
    DOCUMENT_EXTENSIONS.has(extension) ||
    entry.kind === 'text' ||
    entry.kind === 'chart' ||
    mime === 'application/pdf'
  )
    return 'document';
  return 'other';
}

export function libraryDateCutoff(filter: LibraryDateFilter): number {
  const now = new Date();
  if (filter === '7d') return now.getTime() - 7 * 24 * 60 * 60 * 1000;
  if (filter === '30d') return now.getTime() - 30 * 24 * 60 * 60 * 1000;
  if (filter === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return 0;
}

export function libraryEntryIcon(entry: LibraryEntry): UiIcon {
  if (entry.source === 'artifact') {
    if (entry.kind === 'socrates-experiment') return SlidersIcon;
    if (entry.kind === 'svg') return ImageIcon;
    if (entry.kind === 'mermaid') return DiagramIcon;
    if (entry.kind === 'html' || entry.kind === 'react') return CodeIcon;
    if (entry.kind === 'code') return FileCodeIcon;
    return FileTextIcon;
  }
  const extension = fileExtension(entry.name);
  if (/^(pptx?|odp)$/.test(extension) || entry.kind === 'pptx') return FilePresentationIcon;
  switch (libraryTypeBucket(entry)) {
    case 'image':
      return FileImageIcon;
    case 'video':
      return FileVideoIcon;
    case 'audio':
      return FileAudioIcon;
    case 'spreadsheet':
      return FileSpreadsheetIcon;
    case 'code':
      return FileCodeIcon;
    case 'document':
      return FileTextIcon;
    default:
      return ARCHIVE_EXTENSIONS.has(extension) ? FileArchiveIcon : FileIcon;
  }
}

export function entryTypeLabel(entry: LibraryEntry, t: Translate): string {
  if (entry.source === 'artifact') {
    if (entry.kind === 'socrates-experiment')
      return t({ en: 'Interactive experiment', zh: '交互实验' });
    const kind = entry.kind || 'artifact';
    return t({ en: `Artifact · ${kind}`, zh: `产物 · ${kind}` });
  }
  const extension = fileExtension(entry.name);
  if (extension) return extension.toUpperCase();
  return entry.kind || t({ en: 'File', zh: '文件' });
}
