import type { LibraryEntry } from '../types';
import { rawFileUrl } from '../utils';

const artifactExtensions: Record<string, string> = {
  htm: 'html',
  mermaid: 'mmd',
  markdown: 'md',
  javascript: 'js',
  typescript: 'ts',
  python: 'py',
  plaintext: 'txt',
  text: 'txt',
  react: 'jsx',
  artifact: 'txt',
  code: 'txt',
};

export function canOpenOriginal(entry: LibraryEntry): boolean {
  return (
    entry.source === 'file' &&
    /^(?:image\/(?:jpeg|png|gif|webp|bmp|avif)|application\/pdf|(?:audio|video)\/[\w.+-]+)(?:;|$)/i.test(
      entry.mimeType ?? '',
    ) &&
    !/\.(?:svgz?|x?html?)$/i.test(entry.name)
  );
}

/** Keep regular downloads streaming through the authenticated endpoint. Only
 * source artifacts live in memory; save them as bytes, never an active tab. */
export function downloadLibraryEntry(entry: LibraryEntry): void {
  const link = document.createElement('a');
  link.download = entry.name;
  if (entry.source === 'file') {
    link.href = rawFileUrl(entry.id);
    link.click();
    return;
  }
  if (entry.sourceText == null) return;
  const language = (entry.language || entry.kind).toLowerCase();
  const ext = Object.hasOwn(artifactExtensions, language)
    ? artifactExtensions[language]
    : /^[a-z][a-z0-9]{0,8}$/.test(language)
      ? language
      : 'txt';
  if (!/\.[a-z\d]{1,10}$/i.test(entry.name)) link.download += `.${ext}`;
  const url = URL.createObjectURL(
    new Blob([entry.sourceText], { type: 'application/octet-stream' }),
  );
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
