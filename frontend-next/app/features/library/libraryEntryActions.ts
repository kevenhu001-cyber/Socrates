import { toast } from '../../ui/toast';
import { downloadLibraryEntry } from './preview/download';
import { isStudioType, studioPath } from './studio/studioTypes';
import type { LibraryEntry, Translate } from './types';

function isStudioArtifact(entry: LibraryEntry) {
  return entry.source === 'artifact' && isStudioType(entry.kind);
}

export function libraryEditorPath(entry: LibraryEntry): string | undefined {
  const officeFile =
    entry.source === 'file' && (entry.kind === 'docx' || entry.kind === 'pptx' || entry.kind === 'xlsx');
  return isStudioArtifact(entry) || officeFile ? studioPath(entry.id) : undefined;
}

export async function downloadLibraryItem(entry: LibraryEntry, t: Translate): Promise<void> {
  if (!isStudioArtifact(entry)) {
    downloadLibraryEntry(entry);
    return;
  }
  try {
    const { parseStudioArtifact, readStudioArtifact } = await import('./studio/studioApi');
    // A second tab may have saved a newer version. Export the current owned
    // project, not the library-list snapshot or its internal JSON.
    const document = parseStudioArtifact(await readStudioArtifact(entry.id));
    if (!document) throw new Error('Invalid Studio document');
    const { downloadStudioDocument } = await import('./studio/studioExport');
    await downloadStudioDocument(document);
  } catch {
    toast({
      tone: 'error',
      message: t({
        en: 'Could not export this project. Try again.',
        zh: '无法导出这个项目，请重试。',
      }),
    });
  }
}
