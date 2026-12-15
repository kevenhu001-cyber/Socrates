import { forwardRef, useImperativeHandle, useRef } from 'react';
import { DocxEditor, useFonts } from '@docx-editor.dev/react';
import type { DocxEditorRef } from '@docx-editor.dev/react';
import { packagedFonts } from '@docx-editor.dev/fonts';
import { officeGoogleFonts } from './officeFonts';
import { zhCN } from '@docx-editor.dev/i18n';
import type { OfficeEditorHandle, OfficeSurfaceProps } from './officeApi';

export const OfficeDocxSurface = forwardRef<OfficeEditorHandle, OfficeSurfaceProps>(
  function OfficeDocxSurface(
    { bytes, title, colorMode, chinese, onChange, onTitleChange, onRequestSave },
    ref,
  ) {
    const inner = useRef<DocxEditorRef>(null);
    const fonts = useFonts(packagedFonts(), officeGoogleFonts());
    useImperativeHandle(
      ref,
      () => ({
        save: async () => {
          const out = await inner.current?.save();
          return out ? new Uint8Array(out) : null;
        },
        getEditor: () => inner.current?.getEditor() ?? null,
      }),
      [],
    );
    return (
      <DocxEditor
        ref={inner}
        document={bytes}
        title={title}
        onTitleChange={onTitleChange}
        onSave={onRequestSave}
        colorMode={colorMode}
        i18n={chinese ? zhCN : undefined}
        fonts={fonts}
        onChange={(change) => {
          if (!change?.source) onChange();
        }}
      />
    );
  },
);
