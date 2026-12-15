import { forwardRef, useImperativeHandle, useRef } from 'react';
import { PptxEditor, useEditorEvent, useFonts } from '@pptx-editor.dev/react';
import type { PptxEditorRef } from '@pptx-editor.dev/react';
import { zhCN } from '@pptx-editor.dev/i18n/zh-CN';
import { packagedFonts } from '@docx-editor.dev/fonts';
import { officeGoogleFonts } from './officeFonts';
import type { OfficeEditorHandle, OfficeSurfaceProps } from './officeApi';

/* `change.source` is absent only for real edits, undo and redo — the same
   contract as DOCX Editor's DocumentChange. Loads and refreshes carry a
   source and must not mark the file dirty. */
function DirtyTracker({ onChange }: { onChange: () => void }) {
  useEditorEvent('change', (_snapshot, change) => {
    if (!change.source) onChange();
  });
  return null;
}

export const OfficePptxSurface = forwardRef<OfficeEditorHandle, OfficeSurfaceProps>(
  function OfficePptxSurface({ bytes, colorMode, chinese, onChange }, ref) {
    const inner = useRef<PptxEditorRef>(null);
    const fonts = useFonts(packagedFonts(), officeGoogleFonts());
    useImperativeHandle(
      ref,
      () => ({
        save: async () => {
          const out = inner.current?.save();
          return out ? new Uint8Array(out) : null;
        },
        getEditor: () => inner.current?.getEditor() ?? null,
      }),
      [],
    );
    return (
      <PptxEditor
        ref={inner}
        document={bytes}
        fonts={fonts}
        locale={chinese ? zhCN : undefined}
        colorMode={colorMode}
      >
        <DirtyTracker onChange={onChange} />
      </PptxEditor>
    );
  },
);
