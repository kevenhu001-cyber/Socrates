import type { ReactNode } from 'react';
import { Icon, type IconProps } from '../../icons/Icon';
import type { LibraryItemRecord } from './library.types';

/* File-type glyphs for the Library thumbnail box. Resolution order is
   `kind` (from the files.kind column) first, then the filename extension,
   so records saved before `kind` existed still get the right icon. */
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg'];
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'mkv', 'avi'];
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'];
const TABLE_EXTENSIONS = ['csv', 'tsv', 'xls', 'xlsx'];
const SLIDE_EXTENSIONS = ['ppt', 'pptx', 'key', 'odp'];
const DOC_EXTENSIONS = ['doc', 'docx', 'rtf', 'odt', 'md', 'markdown', 'txt'];
const BOOK_EXTENSIONS = ['epub', 'mobi', 'azw3'];

function fileDetails(item: LibraryItemRecord): { kind: string; ext: string } {
  const kind = String(item.kind || '').toLowerCase();
  const name = String(item.name || item.title || '');
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return { kind, ext };
}

const CATEGORY_RULES: Array<{ type: string; matches: (kind: string, ext: string) => boolean }> = [
  { type: 'image', matches: (kind, ext) => kind === 'image' || IMAGE_EXTENSIONS.includes(ext) },
  { type: 'html', matches: (_kind, ext) => ['html', 'htm', 'web'].includes(ext) },
  { type: 'table', matches: (kind, ext) => kind === 'xlsx' || TABLE_EXTENSIONS.includes(ext) },
  { type: 'code', matches: (_kind, ext) => ['json', 'js', 'ts', 'py', 'css'].includes(ext) },
  { type: 'video', matches: (kind, ext) => kind === 'video' || VIDEO_EXTENSIONS.includes(ext) },
  { type: 'audio', matches: (kind, ext) => kind === 'audio' || AUDIO_EXTENSIONS.includes(ext) },
  {
    type: 'doc',
    matches: (kind, ext) =>
      DOC_EXTENSIONS.includes(ext) || ext === 'pdf' || ['pdf', 'text', 'docx'].includes(kind),
  },
];

function getFileTypeCategory(item: LibraryItemRecord): string {
  const { kind, ext } = fileDetails(item);
  return CATEGORY_RULES.find((rule) => rule.matches(kind, ext))?.type || 'file';
}

const GLYPH_RULES: Array<{ type: string; matches: (kind: string, ext: string) => boolean }> = [
  { type: 'folder', matches: (kind) => kind === 'folder' },
  { type: 'html', matches: (_kind, ext) => ['html', 'htm', 'web'].includes(ext) },
  { type: 'code', matches: (_kind, ext) => ['json', 'js', 'ts', 'py', 'css'].includes(ext) },
  { type: 'text', matches: (_kind, ext) => ['md', 'markdown', 'txt'].includes(ext) },
  { type: 'image', matches: (kind, ext) => kind === 'image' || IMAGE_EXTENSIONS.includes(ext) },
  { type: 'video', matches: (kind, ext) => kind === 'video' || VIDEO_EXTENSIONS.includes(ext) },
  { type: 'audio', matches: (kind, ext) => kind === 'audio' || AUDIO_EXTENSIONS.includes(ext) },
  { type: 'table', matches: (kind, ext) => kind === 'xlsx' || TABLE_EXTENSIONS.includes(ext) },
  { type: 'slide', matches: (kind, ext) => kind === 'pptx' || SLIDE_EXTENSIONS.includes(ext) },
  { type: 'archive', matches: (_kind, ext) => ['zip', '7z', 'rar', 'tar', 'gz'].includes(ext) },
  { type: 'book', matches: (kind, ext) => kind === 'epub' || BOOK_EXTENSIONS.includes(ext) },
  {
    type: 'doc',
    matches: (kind, ext) =>
      ['pdf', 'text', 'docx', 'rtf'].includes(kind) ||
      ext === 'pdf' ||
      DOC_EXTENSIONS.includes(ext),
  },
];

function glyphType(item: LibraryItemRecord): string {
  const { kind, ext } = fileDetails(item);
  return GLYPH_RULES.find((rule) => rule.matches(kind, ext))?.type || 'file';
}

const FILE_TYPE_GLYPHS: Readonly<Record<string, IconProps['name']>> = {
  folder: 'folder',
  html: 'globe',
  code: 'fileCode',
  text: 'fileDocument',
  image: 'fileImage',
  video: 'fileVideo',
  audio: 'fileAudio',
  table: 'fileSpreadsheet',
  slide: 'filePresentation',
  archive: 'fileZip',
  book: 'library',
  doc: 'fileDocument',
  file: 'document',
};

function fileTypeGlyph(item: LibraryItemRecord): ReactNode {
  return <Icon name={FILE_TYPE_GLYPHS[glyphType(item)]} size={20} />;
}

/* ------------------------------------------------------------------ */
/*  Library sub-components                                             */
/* ------------------------------------------------------------------ */

export { getFileTypeCategory, fileTypeGlyph };
