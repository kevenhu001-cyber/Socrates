import { FileAudioIcon, FileCodeIcon, FileImageIcon, FileSpreadsheetIcon, FileTextIcon, FileVideoIcon } from '../../ui/icons';
import type { LibraryEntry, Translate } from '../library/types';
import { libraryEntryIcon, libraryTypeBucket } from '../library/utils';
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
    files.set(id, { generated, entry: {
      key: 'file:' + id, source: 'file', id, name: item.name || id, kind: item.kind,
      mimeType: item.mime, size: item.size,
    } });
  }
  if (generated) {
    for (const item of message.toolCalls ?? []) {
      if (!item || typeof item !== 'object') continue;
      const tool = item as Record<string, unknown>;
      if ((tool.name ?? tool.tool ?? tool.toolName) !== 'code_interpreter') continue;
      for (const { id, name, mimeType, kind } of executionArtifactsOf(tool)) {
        if (files.has(id) && name === id && !mimeType) continue;
        files.set(id, { generated, entry: {
          key: 'file:' + id, source: 'file', id, name, kind, mimeType,
        } });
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

export function filePresentation(entry: LibraryEntry, t: Translate) {
  switch (libraryTypeBucket(entry)) {
    case 'image': return { Icon: FileImageIcon, color: '#f34c94', label: t({ en: 'Image', zh: '图像' }) };
    case 'video': return { Icon: FileVideoIcon, color: '#9857ed', label: t({ en: 'Video', zh: '视频' }) };
    case 'audio': return { Icon: FileAudioIcon, color: '#db7832', label: t({ en: 'Audio', zh: '音频' }) };
    case 'spreadsheet': return { Icon: FileSpreadsheetIcon, color: '#19a376', label: t({ en: 'Spreadsheet', zh: '表格' }) };
    case 'code': return { Icon: FileCodeIcon, color: '#8b6ae2', label: t({ en: 'Code', zh: '代码' }) };
    case 'document': return { Icon: FileTextIcon, color: '#168bf1', label: t({ en: 'Document', zh: '文档' }) };
    default: return { Icon: libraryEntryIcon(entry), color: 'var(--sc-dimmed)', label: t({ en: 'File', zh: '文件' }) };
  }
}
