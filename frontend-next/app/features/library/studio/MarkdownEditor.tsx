import { lazy, Suspense, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { NativeSelect } from '@mantine/core';
import { useLanguage } from '../../../lib/language';
import { WritingAssistant } from './WritingAssistant';
import type { WritingDocument } from './studioTypes';
import styles from './author.module.css';

const PlateMarkdownEditor = lazy(() => import('./PlateMarkdownEditor'));

export default function MarkdownEditor({
  value,
  onChange,
}: {
  value: WritingDocument;
  onChange: (next: WritingDocument) => void;
}) {
  const t = useLanguage();
  const field = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState('split');
  const [undo, setUndo] = useState<string | null>(null);
  const blocks = [
    [t({ en: 'Heading', zh: '标题' }), '## '],
    [t({ en: 'List', zh: '列表' }), '- '],
    [t({ en: 'Task', zh: '待办' }), '- [ ] '],
    [t({ en: 'Quote', zh: '引用' }), '> '],
    [t({ en: 'Code', zh: '代码块' }), '```\n', '\n```'],
    [t({ en: 'Table', zh: '表格' }), '| A | B |\n| --- | --- |\n| ', ' |  |'],
  ];
  function range() {
    const start = field.current?.selectionStart ?? value.body.length;
    const end = field.current?.selectionEnd ?? start;
    return { start, end, text: value.body.slice(start, end) };
  }
  function replace(start: number, end: number, text: string, caret = start + text.length) {
    setUndo(value.body);
    onChange({ ...value, body: value.body.slice(0, start) + text + value.body.slice(end) });
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(caret, caret);
    });
  }
  function insert(prefix: string, suffix = '', inline = false) {
    const { start, end, text } = range();
    const before = value.body.slice(0, start);
    const position = inline ? start : before.lastIndexOf('\n') + 1;
    const content = inline ? text : value.body.slice(position, end);
    replace(position, end, prefix + content + suffix, position + prefix.length + content.length);
  }
  return (
    <div className={styles.editor}>
      <div className={styles.ribbon}>
        <NativeSelect
          size="xs"
          aria-label={t({ en: 'View', zh: '视图' })}
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          data={[
            { value: 'visual', label: t({ en: 'Visual (preview)', zh: '可视化（试用）' }) },
            { value: 'split', label: t({ en: 'Split', zh: '分栏' }) },
            { value: 'edit', label: t({ en: 'Source', zh: '源码' }) },
            { value: 'preview', label: t({ en: 'Preview', zh: '预览' }) },
          ]}
        />
        {mode !== 'preview' && mode !== 'visual' && (
          <>
            <WritingAssistant
              format="markdown"
              capture={() => {
                const { start, end, text } = range();
                return { text, apply: (proposal) => replace(start, end, proposal) };
              }}
            />
            {undo !== null && (
              <Button
                size="sm"
                color="secondary"
                variant="ghost"
                onClick={() => {
                  onChange({ ...value, body: undo });
                  setUndo(null);
                }}
              >
                {t({ en: 'Undo insertion', zh: '撤销插入' })}
              </Button>
            )}
            <Button
              size="sm"
              color="secondary"
              variant="ghost"
              aria-label={t({ en: 'Bold', zh: '加粗' })}
              onClick={() => insert('**', '**', true)}
            >
              <b>B</b>
            </Button>
            <Button
              size="sm"
              color="secondary"
              variant="ghost"
              aria-label={t({ en: 'Italic', zh: '斜体' })}
              onClick={() => insert('*', '*', true)}
            >
              <i>I</i>
            </Button>
            {blocks.map(([label, prefix, suffix]) => (
              <Button
                key={label}
                size="sm"
                variant="ghost"
                color="secondary"
                onClick={() => insert(prefix, suffix)}
              >
                {label}
              </Button>
            ))}
          </>
        )}
      </div>
      {mode === 'visual' ? (
        <Suspense
          fallback={
            <p className={styles.plateNotice} role="status">
              {t({ en: 'Loading visual editor…', zh: '正在加载可视化编辑器…' })}
            </p>
          }
        >
          <PlateMarkdownEditor
            body={value.body}
            onChange={(body) => {
              setUndo(null);
              onChange({ ...value, body });
            }}
          />
        </Suspense>
      ) : (
        <div className={styles.panes}>
          {mode !== 'preview' && (
            <textarea
              ref={field}
              className={styles.source}
              aria-label={t({ en: 'Document text', zh: '文稿正文' })}
              dir="auto"
              placeholder={t({ en: 'Start writing in Markdown…', zh: '用 Markdown 开始写作…' })}
              value={value.body}
              onChange={(e) => {
                setUndo(null);
                onChange({ ...value, body: e.target.value });
              }}
              onKeyDown={(event) => {
                if (
                  (event.ctrlKey || event.metaKey) &&
                  ['b', 'i'].includes(event.key.toLowerCase())
                ) {
                  event.preventDefault();
                  const mark = event.key.toLowerCase() === 'b' ? '**' : '*';
                  insert(mark, mark, true);
                }
              }}
            />
          )}
          {mode !== 'edit' && (
            <article className={styles.preview} dir="auto">
              <Markdown
                remarkPlugins={[remarkGfm]}
                components={{
                  img: ({ alt }) => <span>{alt}</span>,
                  a: ({ href, children }) => (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  ),
                }}
              >
                {value.body}
              </Markdown>
            </article>
          )}
        </div>
      )}
      <div className={styles.status}>
        Markdown · {value.body.length} {t({ en: 'characters', zh: '字符' })}
      </div>
    </div>
  );
}
