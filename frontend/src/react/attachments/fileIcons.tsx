/** Attachment glyphs use the shared rounded document shell. Office badges keep
 * their familiar semantic colors; neutral files inherit the current theme. */
import { interfaceIcon, interfaceIconInnerHtml } from '../../ui/icons/interfaceIcons';
import type { AttachmentEntry } from '../../attachments/attachmentsState';

/* Structural subset the icon picker actually reads — widened so both
   the composer AttachmentEntry and the persisted domain attachment
   (optional id, ReadonlyArray rows) can drive it. */
export type IconSource = Pick<AttachmentEntry, 'kind' | 'docKind' | 'mime' | 'name'>;

// Office badge letters and media play affordance belong to Socrates; their
// document shell uses the unmodified, filled SDK path (never stroked twice).
const officeIcon = (color: string, letter: string) =>
  `<svg viewBox="0 0 24 24" fill="${color}" stroke="none" aria-hidden="true" focusable="false">` +
  interfaceIconInnerHtml('document') +
  `<rect x="3" y="10" width="10" height="9" rx="2.5" fill="${color}"/>` +
  `<text x="8" y="17" text-anchor="middle" font-size="7" font-weight="800" font-family="'Inter',sans-serif" fill="#fff">${letter}</text></svg>`;

const WORD_ICON = officeIcon('#2563eb', 'W');
const EXCEL_ICON = officeIcon('#16a34a', 'X');
const POWERPOINT_ICON = officeIcon('#ea580c', 'P');
const PDF_ICON = officeIcon('#dc2626', 'P');
const RTF_ICON = WORD_ICON;
const TEXT_ICON = interfaceIcon('read');
const IMAGE_ICON = interfaceIcon('image');
const FILE_ICON = interfaceIcon('document');

function coloredIcon(role: 'library' | 'code', color: string) {
  return `<svg viewBox="0 0 24 24" color="${color}" fill="currentColor" stroke="none" data-icon-source="openai-apps-sdk" aria-hidden="true" focusable="false">${interfaceIconInnerHtml(role)}</svg>`;
}
const EPUB_ICON = coloredIcon('library', '#8b5cf6');
const CODE_ICON = coloredIcon('code', '#6366f1');
const MEDIA_ICON =
  '<svg viewBox="0 0 24 24" fill="#8b5cf6" stroke="none" aria-hidden="true" focusable="false">' +
  interfaceIconInnerHtml('document') +
  '<polygon points="9 12 14 15 9 18"/></svg>';

/* File-extension → category lookup. Lower-cased, dotted forms only.
 * Order doesn't matter: the first matcher in FILE_ICON_PICKER that
 * accepts the entry wins, so this list is grouped by specificity. */
const CODE_EXTENSIONS = new Set([
  'py',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'java',
  'kt',
  'kts',
  'swift',
  'go',
  'rs',
  'rb',
  'php',
  'c',
  'cc',
  'cpp',
  'cxx',
  'h',
  'hpp',
  'm',
  'mm',
  'cs',
  'scala',
  'sh',
  'bash',
  'zsh',
  'fish',
  'sql',
  'r',
  'lua',
  'pl',
  'dart',
  'ex',
  'exs',
  'elm',
  'clj',
  'html',
  'htm',
  'xml',
  'vue',
  'svelte',
  'yaml',
  'yml',
  'toml',
  'css',
  'scss',
  'less',
  'ipynb',
  'diff',
  'patch',
  'proto',
  'ps1',
  'bat',
  'cmd',
]);
const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'rst', 'log', 'json', 'csv', 'tsv']);
const MEDIA_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac']);
const DOC_KIND_ICONS = new Map<string, string>([
  ['docx', WORD_ICON],
  ['doc', WORD_ICON],
  ['xlsx', EXCEL_ICON],
  ['xls', EXCEL_ICON],
  ['ods', EXCEL_ICON],
  ['pptx', POWERPOINT_ICON],
  ['ppt', POWERPOINT_ICON],
  ['odp', POWERPOINT_ICON],
  ['pdf', PDF_ICON],
  ['epub', EPUB_ICON],
  ['rtf', RTF_ICON],
  ['odt', TEXT_ICON],
]);

function getExtension(name: string | undefined): string {
  if (!name) return '';
  const i = name.lastIndexOf('.');
  if (i < 0 || i === name.length - 1) return '';
  return name.slice(i + 1).toLowerCase();
}

function iconForMime(mime: string): string | null {
  if (mime.startsWith('image/')) return IMAGE_ICON;
  if (mime === 'application/pdf') return PDF_ICON;
  if (mime.startsWith('audio/') || mime.startsWith('video/')) return MEDIA_ICON;
  if (mime.startsWith('text/')) return TEXT_ICON;
  return null;
}

function iconForFileKind(entry: IconSource): string | null {
  if (entry.kind !== 'file') return null;
  const extension = getExtension(entry.name);
  if (MEDIA_EXTENSIONS.has(extension)) return MEDIA_ICON;
  if (extension === 'doc') return WORD_ICON;
  if (extension === 'xls') return EXCEL_ICON;
  if (extension === 'ppt') return POWERPOINT_ICON;
  return null;
}

/**
 * Pick the right glyph for an attachment entry. Resolution order:
 *   1. `entry.docKind` (set by the server-side extractor — most
 *      authoritative for office formats).
 *   2. The MIME prefix (image/* → IMAGE_ICON, text/* → TEXT_ICON).
 *   3. The filename extension (CODE / TEXT categories).
 *   4. Fallback to FILE_ICON.
 */
function pickIcon(entry: IconSource): string {
  const docKind = String(entry.docKind || '').toLowerCase();
  const documentIcon = DOC_KIND_ICONS.get(docKind);
  if (documentIcon) return documentIcon;

  const mime = String(entry.mime || '').toLowerCase();
  const mimeIcon = iconForMime(mime);
  if (mimeIcon) return mimeIcon;

  /* Media files classified as kind 'file' by extension when no MIME exists. */
  const fileKindIcon = iconForFileKind(entry);
  if (fileKindIcon) return fileKindIcon;

  const ext = getExtension(entry.name);
  if (ext && CODE_EXTENSIONS.has(ext)) return CODE_ICON;
  if (ext && TEXT_EXTENSIONS.has(ext)) return TEXT_ICON;

  return FILE_ICON;
}

export function getAttachmentIcon(entry: IconSource): string {
  return pickIcon(entry);
}
