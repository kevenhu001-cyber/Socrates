import { BasicBlocksPlugin, BasicMarksPlugin } from '@platejs/basic-nodes/react';
import { CodeBlockPlugin } from '@platejs/code-block/react';
import { LinkPlugin } from '@platejs/link/react';
import { ListPlugin } from '@platejs/list-classic/react';
import { MarkdownPlugin, deserializeMd, serializeMd } from '@platejs/markdown';
import { TablePlugin } from '@platejs/table/react';

import { Button } from '@heroui/react/button';
import { KEYS, type Value } from 'platejs';
import {
  Plate,
  PlateContent,
  PlateElement,
  PlateLeaf,
  createPlateEditor,
  type PlateElementProps,
  type PlateLeafProps,
} from 'platejs/react';
import { useState } from 'react';
import remarkGfm from 'remark-gfm';
import { useLanguage } from '../../../lib/language';
import styles from './author.module.css';

const element = (
  as:
    | 'p'
    | 'h1'
    | 'h2'
    | 'h3'
    | 'h4'
    | 'h5'
    | 'h6'
    | 'blockquote'
    | 'ul'
    | 'ol'
    | 'li'
    | 'pre'
    | 'tr'
    | 'td'
    | 'th',
) =>
  function Node(props: PlateElementProps) {
    return <PlateElement {...props} as={as} />;
  };
const mark = (as: 'strong' | 'em' | 'code' | 's') =>
  function Mark(props: PlateLeafProps) {
    return <PlateLeaf {...props} as={as} />;
  };

function TableNode({ children, ...props }: PlateElementProps) {
  return (
    <PlateElement {...props} as="table">
      <tbody>{children}</tbody>
    </PlateElement>
  );
}

function RuleNode({ children, ...props }: PlateElementProps) {
  return (
    <PlateElement {...props}>
      <hr contentEditable={false} />
      {children}
    </PlateElement>
  );
}

function LinkNode(props: PlateElementProps) {
  return <PlateElement {...props} as="span" className={styles.plateLink} />;
}

const components = {
  [KEYS.p]: element('p'),
  [KEYS.h1]: element('h1'),
  [KEYS.h2]: element('h2'),
  [KEYS.h3]: element('h3'),
  [KEYS.h4]: element('h4'),
  [KEYS.h5]: element('h5'),
  [KEYS.h6]: element('h6'),
  [KEYS.blockquote]: element('blockquote'),
  [KEYS.hr]: RuleNode,
  [KEYS.ulClassic]: element('ul'),
  [KEYS.olClassic]: element('ol'),
  [KEYS.li]: element('li'),
  [KEYS.bold]: mark('strong'),
  [KEYS.italic]: mark('em'),
  [KEYS.code]: mark('code'),
  [KEYS.strikethrough]: mark('s'),
  [KEYS.a]: LinkNode,
  [KEYS.codeBlock]: element('pre'),
  [KEYS.table]: TableNode,
  [KEYS.tr]: element('tr'),
  [KEYS.td]: element('td'),
  [KEYS.th]: element('th'),
};
const markdown = {
  remarkPlugins: [remarkGfm],
  remarkStringifyOptions: { bullet: '-' as const, emphasis: '*' as const },
};

export default function PlateMarkdownEditor({
  body,
  onChange,
}: Readonly<{ body: string; onChange: (body: string) => void }>) {
  const t = useLanguage();
  // Source mode owns any Markdown this limited editor cannot round-trip as-is.
  // Merely opening the visual view must not normalize or drop content.
  const [{ editor, supported }] = useState(() => {
    let supported = !body.trim();
    const editor = createPlateEditor({
      plugins: [
        BasicBlocksPlugin,
        BasicMarksPlugin,
        CodeBlockPlugin,
        LinkPlugin,
        TablePlugin,
        ListPlugin,
        MarkdownPlugin,
      ],
      override: { components },
      value: (instance) => {
        if (!supported) {
          try {
            const value = deserializeMd(instance, body, markdown);
            supported = serializeMd(instance, { ...markdown, value }).trim() === body.trim();
            if (supported) return value;
          } catch {
            // empty-catch: intentional — unsupported syntax remains available in the existing source editor.
          }
        }
        return [{ type: KEYS.p, children: [{ text: '' }] }];
      },
    });
    return { editor, supported };
  });
  if (!supported)
    return (
      <p className={styles.plateNotice} role="status">
        {t({
          en: 'This document uses formatting the visual editor cannot preserve. Switch to Source to edit it without losing content.',
          zh: '这篇文稿含有可视化编辑暂不能原样保留的格式。请切回「源码」，内容不会丢失。',
        })}
      </p>
    );
  const write = (value: Value) => {
    const next = serializeMd(editor, { ...markdown, value });
    if (next.trim() !== body.trim()) onChange(next);
  };
  const commands = [
    [t({ en: 'Bold', zh: '加粗' }), 'B', () => editor.tf.toggleMark(KEYS.bold)],
    [t({ en: 'Italic', zh: '斜体' }), 'I', () => editor.tf.toggleMark(KEYS.italic)],
    [t({ en: 'Heading', zh: '标题' }), 'H', () => editor.tf.toggleBlock(KEYS.h2)],
    [t({ en: 'Quote', zh: '引用' }), '❝', () => editor.tf.toggleBlock(KEYS.blockquote)],
  ] as const;
  return (
    <Plate editor={editor} onValueChange={({ value }) => write(value)}>
      <div className={styles.ribbon} role="group" aria-label={t({ en: 'Formatting', zh: '格式' })}>
        {commands.map(([label, short, run]) => (
          <Button
            key={label}
            size="sm"
            variant="ghost"
            aria-label={label}
            onClick={() => {
              editor.tf.focus();
              run();
            }}
            render={(attributes) => (
              <button
                {...attributes}
                title={label}
                onMouseDown={(event) => event.preventDefault()}
              />
            )}
          >
            {short}
          </Button>
        ))}
      </div>
      <div className={styles.panes}>
        <PlateContent
          className={`${styles.preview} ${styles.plateDocument}`}
          aria-label={t({ en: 'Document text', zh: '文稿正文' })}
          placeholder={t({ en: 'Start writing…', zh: '开始写作…' })}
          spellCheck={false}
          dir="auto"
        />
      </div>
    </Plate>
  );
}
