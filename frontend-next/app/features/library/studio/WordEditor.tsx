import { Select as HeroSelectField } from '../../../ui/Select';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';

import { Button } from '@heroui/react/button';
import { useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/language';
import { UndoIcon, ReloadIcon } from '../../../ui/icons';
import type { WritingDocument } from './studioTypes';
import { WritingAssistant } from './WritingAssistant';
import styles from './author.module.css';

export default function WordEditor({
  value,
  onChange,
}: {
  value: WritingDocument;
  onChange: (next: WritingDocument) => void;
}) {
  const t = useLanguage();
  const current = useRef(value);
  useLayoutEffect(() => {
    current.current = value;
  }, [value]);
  const [zoom, setZoom] = useState('100');
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false }),
      TextStyleKit,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TableKit,
    ],
    content: value.content,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': t({ en: 'Document text', zh: '文稿正文' }),
      },
    },
    onUpdate: ({ editor: instance }) =>
      onChange({ ...current.current, body: instance.getText(), content: instance.getJSON() }),
  });
  if (!editor) return null;
  const run = () => editor.chain().focus();
  const tool = (label: string, action: () => void, active?: boolean, icon?: React.ReactNode) => (
    <Button
      key={label}
      size="sm"
      variant={active ? 'tertiary' : 'ghost'}
      aria-label={label}
      aria-pressed={active}
      onClick={action}
      render={(attributes) => (
        <button {...attributes} title={label} onMouseDown={(e) => e.preventDefault()} />
      )}
    >
      {icon ?? label}
    </Button>
  );
  const level = editor.getAttributes('heading').level ?? 0;
  const headings = t({ en: 'Heading', zh: '标题' });
  const inTable = editor.isActive('table');
  return (
    <div className={styles.editor}>
      <div className={styles.ribbon}>
        <WritingAssistant
          format="word"
          capture={() => {
            const { from, to } = editor.state.selection;
            return {
              text: editor.state.doc.textBetween(from, to, '\n'),
              apply: (text) => {
                const lines = text.split(/\r?\n/);
                run()
                  .insertContentAt(
                    { from, to },
                    lines.length === 1
                      ? { type: 'text', text }
                      : lines.map((line) => ({
                          type: 'paragraph',
                          content: line ? [{ type: 'text', text: line }] : [],
                        })),
                  )
                  .run();
              },
            };
          }}
        />
        {tool(
          t({ en: 'Undo', zh: '撤销' }),
          () => run().undo().run(),
          undefined,
          <UndoIcon size={16} />,
        )}
        {tool(
          t({ en: 'Redo', zh: '重做' }),
          () => run().redo().run(),
          undefined,
          <ReloadIcon size={16} />,
        )}
        <HeroSelectField
          allowDeselect={false}
          onChange={(next) => {
            if (next === null) return;
            return next === '0'
              ? run().setParagraph().run()
              : run()
                  .setHeading({ level: Number(next) as 1 | 2 | 3 })
                  .run();
          }}
          aria-label={headings}
          value={String(level)}
          data={[0, 1, 2, 3].map((n) => ({
            value: String(n),
            label: n ? headings + ' ' + n : t({ en: 'Normal', zh: '正文' }),
          }))}
        />
        <HeroSelectField
          allowDeselect={false}
          onChange={(next) => {
            if (next === null) return;
            return next ? run().setFontFamily(next).run() : run().unsetFontFamily().run();
          }}
          aria-label={t({ en: 'Font', zh: '字体' })}
          value={editor.getAttributes('textStyle').fontFamily ?? ''}
          data={[
            { value: '', label: t({ en: 'Default', zh: '默认字体' }) },
            'Arial',
            'Georgia',
            'Times New Roman',
            'Microsoft YaHei',
            'SimSun',
          ]}
        />
        <HeroSelectField
          allowDeselect={false}
          onChange={(next) => {
            if (next === null) return;
            return next ? run().setFontSize(next).run() : run().unsetFontSize().run();
          }}
          aria-label={t({ en: 'Font size', zh: '字号' })}
          value={editor.getAttributes('textStyle').fontSize ?? ''}
          data={[
            { value: '', label: t({ en: 'Size', zh: '字号' }) },
            ...[10, 11, 12, 14, 16, 18, 24, 32, 48].map((n) => n + 'pt'),
          ]}
        />
        {tool(
          t({ en: 'Bold', zh: '加粗' }),
          () => run().toggleBold().run(),
          editor.isActive('bold'),
          <b>B</b>,
        )}
        {tool(
          t({ en: 'Italic', zh: '斜体' }),
          () => run().toggleItalic().run(),
          editor.isActive('italic'),
          <i>I</i>,
        )}
        {tool(
          t({ en: 'Underline', zh: '下划线' }),
          () => run().toggleUnderline().run(),
          editor.isActive('underline'),
          <u>U</u>,
        )}
        <input
          type="color"
          aria-label={t({ en: 'Text color', zh: '文字颜色' })}
          onChange={(e) => run().setColor(e.target.value).run()}
        />
        <HeroSelectField
          allowDeselect={false}
          onChange={(next) => {
            if (next === null) return;
            run().setTextAlign(next).run();
          }}
          aria-label={t({ en: 'Alignment', zh: '对齐方式' })}
          value={
            editor.getAttributes('paragraph').textAlign ??
            editor.getAttributes('heading').textAlign ??
            'left'
          }
          data={['left', 'center', 'right', 'justify'].map((value, i) => ({
            value,
            label: t({
              en: ['Left', 'Center', 'Right', 'Justify'][i],
              zh: ['左对齐', '居中', '右对齐', '两端对齐'][i],
            }),
          }))}
        />
        {tool(
          t({ en: 'Bullets', zh: '项目符号' }),
          () => run().toggleBulletList().run(),
          editor.isActive('bulletList'),
        )}
        {tool(
          t({ en: 'Numbering', zh: '编号' }),
          () => run().toggleOrderedList().run(),
          editor.isActive('orderedList'),
        )}
        {!inTable ? (
          tool(t({ en: 'Table', zh: '插入表格' }), () =>
            run().insertTable({ rows: 3, cols: 3 }).run(),
          )
        ) : (
          <>
            {tool(t({ en: 'Add row', zh: '加行' }), () => run().addRowAfter().run())}
            {tool(t({ en: 'Add column', zh: '加列' }), () => run().addColumnAfter().run())}
            {tool(t({ en: 'Delete table', zh: '删除表格' }), () => run().deleteTable().run())}
          </>
        )}
      </div>
      <div className={styles.desk}>
        <EditorContent
          editor={editor}
          className={styles.paper}
          style={{ zoom: Number(zoom) / 100 }}
        />
      </div>
      <div className={styles.status}>
        DOCX · {value.body.replace(/\s/g, '').length} {t({ en: 'characters', zh: '字' })}
        <HeroSelectField
          allowDeselect={false}
          onChange={(next) => {
            if (next === null) return;
            setZoom(next);
          }}
          aria-label={t({ en: 'Zoom', zh: '缩放' })}
          data={['75', '90', '100', '125', '150'].map((n) => ({ value: n, label: n + '%' }))}
          value={zoom}
        />
      </div>
    </div>
  );
}
