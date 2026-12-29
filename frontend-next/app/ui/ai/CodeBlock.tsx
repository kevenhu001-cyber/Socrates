import { useLayoutEffect, useRef, useState } from 'react';

import hljs from 'highlight.js/lib/common';
import powershell from 'highlight.js/lib/languages/powershell';
import { IconButton } from '../IconButton';
import {
  AlertIcon,
  CodeCopiedIcon,
  CodeCopyIcon,
  CodeIcon,
  RunCodeIcon,
  WrapCodeIcon,
  WrappedCodeIcon,
} from '../icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import styles from '../../features/chat/chat.module.css';
import block from './codeBlock.module.css';

// shadcn Code Block composition: separate header/actions from scrollable source.
// Socrates keeps its existing highlighter and previews shared by transcript and tools.
// https://ui.shadcn.com/docs/components/radix/code-block
hljs.registerLanguage('powershell', powershell);

type CodeBlockProps = {
  language?: string;
  code: string;
  label?: string;
  showRun?: boolean;
  showWrap?: boolean;
  autoFocusCopy?: boolean;
};

type CopyStatus = ReturnType<typeof useCopyFeedback>['status'];

function copyLabelFor(status: CopyStatus, t: ReturnType<typeof useLanguage>) {
  if (status === 'copied') return t({ en: 'Copied', zh: '已复制' });
  if (status === 'failed') return t({ en: 'Copy failed', zh: '复制失败' });
  return t({ en: 'Copy code', zh: '复制代码' });
}

function copyIconFor(status: CopyStatus) {
  if (status === 'copied') return CodeCopiedIcon;
  if (status === 'failed') return AlertIcon;
  return CodeCopyIcon;
}

const languageNames: Record<string, string> = {
  bash: 'Bash',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  js: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  markdown: 'Markdown',
  php: 'PHP',
  plaintext: 'Plain text',
  python: 'Python',
  ruby: 'Ruby',
  rust: 'Rust',
  scss: 'SCSS',
  sh: 'Bash',
  sql: 'SQL',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML',
};

function codeLanguageLabel(language?: string) {
  if (!language) return undefined;
  const key = language.toLowerCase();
  if (languageNames[key]) return languageNames[key];
  const highlighted = hljs.getLanguage(key)?.name;
  if (highlighted) return highlighted.split(',')[0];
  return language.charAt(0).toUpperCase() + language.slice(1);
}

export function CodeBlockHeader({
  language,
  code,
  label: title,
  showRun = true,
  showWrap = true,
  autoFocusCopy = false,
}: Readonly<CodeBlockProps>) {
  const t = useLanguage();
  const [wrap, setWrap] = useState(false);
  const wrapLabel = t({ en: 'Enable word wrap', zh: '启用自动换行' });
  // The inline sheet keeps one persistent wrapping preference while open.
  const WrapStatusIcon = wrap ? WrappedCodeIcon : WrapCodeIcon;
  const wrapAction = (
    <IconButton
      compact
      className={styles.codeAction}
      label={wrapLabel}
      tooltip={wrapLabel}
      aria-pressed={wrap}
      onClick={() => setWrap(!wrap)}
    >
      <WrapStatusIcon size={20} />
    </IconButton>
  );
  const { status, copy } = useCopyFeedback();
  const copyButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (autoFocusCopy) copyButton.current?.focus({ focusVisible: true });
  }, [autoFocusCopy]);
  const heading = title || codeLanguageLabel(language) || t({ en: 'Code', zh: '代码' });
  const label = copyLabelFor(status, t);
  const CopyStatusIcon = copyIconFor(status);
  const runnable = ['py', 'python'].includes(language?.toLowerCase() ?? '');
  const runLabel = t({ en: 'Run code', zh: '运行代码' });
  return (
    <div
      data-slot="code-block-header"
      className={styles.codeHeader}
      data-language={language || undefined}
      data-wrap={wrap || undefined}
    >
      <span className={styles.codeLanguage} data-slot="code-language">
        <CodeIcon size={20} aria-hidden />
        {heading}
      </span>
      <div className={block.actions}>
        {showWrap && wrapAction}
        <IconButton
          compact
          className={styles.codeAction}
          data-copy-status={status}
          onClick={() => void copy(code)}
          label={label}
          tooltip={label}
          ref={copyButton}
        >
          <CopyStatusIcon size={20} />
        </IconButton>
        {showRun && runnable && (
          <button
            type="button"
            className={`${styles.codeAction} ${styles.codeRunAction}`}
            data-compact
            disabled
            aria-label={runLabel}
          >
            <RunCodeIcon size={20} />
            <span>{t({ en: 'Run', zh: '运行' })}</span>
          </button>
        )}
      </div>
      <output>
        <span className="sr-only">{status === 'idle' ? '' : label}</span>
      </output>
    </div>
  );
}

export function HighlightedCode({ language, code }: Readonly<{ language: string; code: string }>) {
  if (!language || !hljs.getLanguage(language)) return <code>{code}</code>;
  // The highlighter escapes the source and supplies only token spans.
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  return <code className={block.syntax} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function CodeBlock({
  code,
  language,
  label,
  showRun,
  showWrap,
  autoFocusCopy,
}: Readonly<CodeBlockProps>) {
  return (
    <div className={block.frame} data-slot="code-block">
      <CodeBlockHeader
        code={code}
        language={language}
        label={label}
        showRun={showRun}
        showWrap={showWrap}
        autoFocusCopy={autoFocusCopy}
      />
      <pre className={block.output} data-slot="code-block-content">
        <HighlightedCode code={code} language={language ?? ''} />
      </pre>
    </div>
  );
}
