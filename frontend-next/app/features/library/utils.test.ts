import { describe, expect, it } from 'vitest';
import type { LibraryEntry } from './types';
import { getPreviewKind } from './utils';

function fileEntry(overrides: Partial<LibraryEntry>): LibraryEntry {
  return {
    key: 'file-1',
    source: 'file',
    id: 'file-1',
    name: 'document.bin',
    kind: 'document',
    ...overrides,
  };
}

describe('getPreviewKind office formats', () => {
  it('routes OOXML extensions to their engines, not the text reader', () => {
    expect(getPreviewKind(fileEntry({ name: 'report.docx' }))).toBe('docx');
    expect(getPreviewKind(fileEntry({ name: 'deck.pptx' }))).toBe('pptx');
    expect(getPreviewKind(fileEntry({ name: 'budget.xlsx' }))).toBe('xlsx');
  });

  it('routes OOXML mime types even without an extension', () => {
    expect(
      getPreviewKind(
        fileEntry({
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      ),
    ).toBe('xlsx');
  });

  it('keeps legacy binary office formats on the text path', () => {
    expect(getPreviewKind(fileEntry({ name: 'old.doc' }))).toBe('text');
    expect(getPreviewKind(fileEntry({ name: 'old.ppt' }))).toBe('text');
    expect(getPreviewKind(fileEntry({ name: 'old.xls' }))).toBe('text');
  });

  it('keeps artifacts and pdf on their existing paths', () => {
    expect(
      getPreviewKind(fileEntry({ source: 'artifact', name: 'notes.docx' })),
    ).toBe('text');
    expect(getPreviewKind(fileEntry({ name: 'paper.pdf' }))).toBe('pdf');
  });
});
