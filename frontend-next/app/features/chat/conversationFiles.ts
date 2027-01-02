import { FilePresentationIcon } from '../../ui/icons';
import type { LibraryEntry, Translate } from '../library/types';
import {
  fileExtension,
  formatBytes,
  getPreviewKind,
  libraryEntryIcon,
  libraryTypeBucket,
} from '../library/utils';
import { executionArtifactsOf, validFileId } from './executionResult';
import type { StoredMessage } from './messages';

export interface ConversationFile {
  entry: LibraryEntry;
  generated?: boolean;
}

export type PreviewConversationFile = (file: ConversationFile, origin?: HTMLElement) => void;

/** Only IDs recorded by upload or execution may open the authenticated viewer.
 * An assistant's Markdown (or a tool's stdout) is never evidence of a file. */
export function messageFiles(message: StoredMessage): ConversationFile[] {
  const files = new Map<string, ConversationFile>();
  const generated = message.role === 'assistant';
  for (const item of message.attachments ?? []) {
    const id = item.fileId;
    if (!id || !validFileId(id)) continue;
    files.set(id, {
      generated,
      entry: {
        key: 'file:' + id,
        source: 'file',
        id,
        name: item.name || id,
        kind: item.kind,
        mimeType: item.mime,
        size: item.size,
      },
    });
  }
  if (generated) {
    for (const item of message.toolCalls ?? []) {
      if (!item || typeof item !== 'object') continue;
      const tool = item as Record<string, unknown>;
      const toolName = tool.name ?? tool.tool ?? tool.toolName;
      if (toolName !== 'code_interpreter' && toolName !== 'generate_image') continue;
      for (const { id, name, mimeType, kind } of executionArtifactsOf(tool)) {
        if (files.has(id) && name === id && !mimeType) continue;
        files.set(id, {
          generated,
          entry: {
            key: 'file:' + id,
            source: 'file',
            id,
            name,
            kind,
            mimeType,
          },
        });
      }
    }
  }
  return [...files.values()];
}

/** Newest turn first, retaining file order within a turn. */
export function conversationOutputs(messages: readonly StoredMessage[]): ConversationFile[] {
  const outputs = new Map<string, ConversationFile>();
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== 'assistant') continue;
    for (const file of messageFiles(message)) {
      if (!outputs.has(file.entry.id)) outputs.set(file.entry.id, file);
    }
  }
  return [...outputs.values()];
}

const fileTypes = {
  image: { en: 'Image', zh: '图像', color: 'var(--sc-file-image-ink)' },
  video: { en: 'Video', zh: '视频', color: 'var(--sc-file-video-ink)' },
  audio: { en: 'Audio', zh: '音频', color: 'var(--sc-file-audio-ink)' },
  spreadsheet: { en: 'Spreadsheet', zh: '表格', color: 'var(--sc-file-spreadsheet-ink)' },
  code: { en: 'Code', zh: '代码', color: 'var(--sc-file-code-ink)' },
  document: { en: 'Document', zh: '文档', color: 'var(--sc-file-document-ink)' },
  experiment: { en: 'Experiment', zh: '实验', color: 'var(--sc-file-code-ink)' },
  other: { en: 'File', zh: '文件', color: 'var(--muted)' },
};

// Keep a file recognizable from the composer through the turn and output menu.
export function filePresentation(entry: LibraryEntry, t: Translate) {
  const type = fileTypes[libraryTypeBucket(entry)];
  const Icon = libraryEntryIcon(entry);
  const color =
    getPreviewKind(entry) === 'pdf'
      ? 'var(--sc-file-pdf-ink)'
      : Icon === FilePresentationIcon
        ? 'var(--sc-file-presentation-ink)'
        : type.color;
  const extension = fileExtension(entry.name);
  const label = /^[a-z0-9]{1,10}$/.test(extension) ? extension.toUpperCase() : t(type);
  const size = entry.size == null ? undefined : entry.size ? formatBytes(entry.size) : '0 B';
  const metadata = size == null ? label : label + ' · ' + size;
  // The filename itself already identifies a recognized extension in generated results.
  const compactMetadata = /^[a-z0-9]{1,10}$/.test(extension) ? size : metadata;
  return { Icon, color, label, metadata, compactMetadata };
}
