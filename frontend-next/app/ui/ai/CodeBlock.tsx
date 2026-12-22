import { useState } from 'react';
import { Group, VisuallyHidden } from '@mantine/core';
import { Modal } from '../Modal';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import hljs from 'highlight.js/lib/common';
import powershell from 'highlight.js/lib/languages/powershell';
import { IconButton } from '../IconButton';
import { AlertIcon, CheckIcon, CodeIcon, CopyIcon, ExpandIcon } from '../icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import styles from '../../features/chat/chat.module.css';
import block from './codeBlock.module.css';

// shadcn Code Block composition: separate header/actions from scrollable source.
// Socrates keeps its existing highlighter and previews shared by transcript and tools.
// https://ui.shadcn.com/docs/components/radix/code-block
hljs.registerLanguage('powershell', powershell);

type CodeBlockProps = { language?: string; code: string; label?: string };

type CopyStatus = ReturnType<typeof useCopyFeedback>['status'];

function copyLabelFor(status: CopyStatus, t: ReturnType<typeof useLanguage>) {
  if (status === 'copied') return t({ en: 'Copied', zh: '已复制' });
  if (status === 'failed') return t({ en: 'Copy failed', zh: '复制失败' });
  return t({ en: 'Copy code', zh: '复制代码' });
}

function copyIconFor(status: CopyStatus) {
  if (status === 'copied') return CheckIcon;
  if (status === 'failed') return AlertIcon;
  return CopyIcon;
}

export function CodeBlockHeader({ language, code, label: title }: Readonly<CodeBlockProps>) {
  const t = useLanguage();
  const [expanded, modal] = useDisclosure(false);
  const [wrap, setWrap] = useState(false);
  const wrapLabel = t({ en: 'Wrap lines', zh: '自动换行' });
  // The inline sheet and full-screen reader share the same reading preference.
  // Leave short snippets free of an action that would have no visible effect.
  const wrapAction = /[^\r\n]{32}/.test(code) && (
    <Button
      type="button"
      color="secondary"
      variant={wrap ? 'soft' : 'ghost'}
      size="sm"
      className={block.wrapAction}
      aria-pressed={wrap}
      onClick={() => setWrap(!wrap)}
    >
      {wrapLabel}
    </Button>
  );
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const { status, copy } = useCopyFeedback();
  const heading = title || language || t({ en: 'Code', zh: '代码' });
  const label = copyLabelFor(status, t);
  const CopyStatusIcon = copyIconFor(status);
  const expand = t({ en: 'Expand code', zh: '展开代码' });
  return (
    <div
      data-slot="code-block-header"
      className={styles.codeHeader}
      data-language={language || undefined}
      data-wrap={wrap || undefined}
    >
      <span className={styles.codeLanguage}>
        <CodeIcon size={18} aria-hidden />
        {heading}
      </span>
      <Group gap={2} wrap="nowrap" className={block.actions}>
        {wrapAction}
        <IconButton
          compact
          className={styles.codeAction}
          aria-label={expand}
          title={expand}
          onClick={modal.open}
        >
          <ExpandIcon size={16} />
        </IconButton>
        <IconButton
          compact
          className={styles.codeAction}
          onClick={() => void copy(code)}
          aria-label={label}
          title={label}
        >
          <CopyStatusIcon size={16} />
        </IconButton>
      </Group>
      {!expanded && (
        <output>
          <VisuallyHidden>{status === 'idle' ? '' : label}</VisuallyHidden>
        </output>
      )}
      <Modal
        opened={expanded}
        onClose={modal.close}
        size="lg"
        fullScreen={mobile}
        classNames={{
          content: block.preview,
          header: block.previewHeader,
          close: block.previewClose,
        }}
        title={heading}
        closeButtonProps={{ 'aria-label': t({ en: 'Close code preview', zh: '关闭代码预览' }) }}
      >
        <Group justify="flex-end" mb="sm">
          {wrapAction}
          <Button
            type="button"
            color="secondary"
            variant="soft"
            pill
            size="sm"
            onClick={() => void copy(code)}
          >
            <CopyStatusIcon size={15} />
            {label}
          </Button>
          <VisuallyHidden aria-live="polite">{status === 'idle' ? '' : label}</VisuallyHidden>
        </Group>
        <pre className={styles.expandedCode} data-wrap={wrap || undefined}>
          <HighlightedCode language={language ?? ''} code={code} />
        </pre>
      </Modal>
    </div>
  );
}

export function HighlightedCode({ language, code }: Readonly<{ language: string; code: string }>) {
  if (!language || !hljs.getLanguage(language)) return <code>{code}</code>;
  // The highlighter escapes the source and supplies only token spans.
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  return <code className={block.syntax} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function CodeBlock({ code, language, label }: Readonly<CodeBlockProps>) {
  return (
    <div className={block.frame} data-slot="code-block">
      <CodeBlockHeader code={code} language={language} label={label} />
      <pre className={block.output} data-slot="code-block-content">
        <HighlightedCode code={code} language={language ?? ''} />
      </pre>
    </div>
  );
}
