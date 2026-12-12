import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Group, Modal, VisuallyHidden } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import hljs from 'highlight.js/lib/common';
import { lazy, memo, Suspense, useCallback, useRef, useMemo, type ComponentPropsWithoutRef, type FC } from 'react';
import 'katex/dist/katex.min.css';
import { IconButton } from '../../ui/IconButton';
import { AlertIcon, CheckIcon, CopyIcon, ExpandIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { useDisplayPrefs } from '../../lib/display';
import styles from './chat.module.css';
import { remarkVerifiedCitations, type CitationPart } from './citations';

import { mathOptions, mathText } from './mathText';
import { PendingFigure } from './PendingFigure';

const LiveFigure = lazy(() => import('./LiveFigure'));
const MermaidDiagram = lazy(() => import('./Mermaid'));
const VizCard = lazy(() => import('./VizCard'));

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins: NonNullable<Parameters<typeof ReactMarkdown>[0]['rehypePlugins']> =
  [[rehypeKatex, mathOptions()]];

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'svg', 'pendingfigure']);

function CodeHeader({ language, code }: { language?: string; code: string }) {
  const t = useLanguage();
  const [expanded, modal] = useDisclosure(false);
  const { status, copy } = useCopyFeedback();
  if (language && CARD_LANGUAGES.has(language)) return null;
  const label = status === 'copied' ? t({ en: 'Copied', zh: '已复制' })
    : status === 'failed' ? t({ en: 'Copy failed', zh: '复制失败' })
      : t({ en: 'Copy code', zh: '复制代码' });
  const expand = t({ en: 'Expand code', zh: '展开代码' });
  const headerClass = language === 'mermaid' ? `${styles.codeHeader} ${styles.mermaidHeader}` : styles.codeHeader;
  return <div className={headerClass} data-language={language || undefined}>
    <span className={styles.codeLanguage}>{hljs.getLanguage(language ?? '')?.name ?? language}</span>
    <Group gap={2} wrap="nowrap">
      <IconButton compact className={styles.codeAction}
        aria-label={expand} title={expand} onClick={modal.open}>
        <ExpandIcon size={16} />
      </IconButton>
      <button type="button" className={styles.codeAction} onClick={() => void copy(code)} aria-label={label} title={label}>
        {status === 'copied' ? <CheckIcon size={16} /> : status === 'failed' ? <AlertIcon size={16} /> : <CopyIcon size={16} />}
        <span className={styles.codeActionLabel}>{label}</span>
      </button>
    </Group>
    <VisuallyHidden role="status">{status !== 'idle' ? label : ''}</VisuallyHidden>
    <Modal opened={expanded} onClose={modal.close} size="lg" title={language || t({ en: 'Code', zh: '代码' })}>
      <pre className={styles.expandedCode} tabIndex={0}><HighlightedCode language={language ?? ''} code={code} /></pre>
    </Modal>
  </div>;
}

const HighlightedCode = memo(function HighlightedCode({ language, code }: { language: string; code: string }) {
  if (!language || !hljs.getLanguage(language)) return <code>{code}</code>;
  // The highlighter escapes the source and supplies only token spans.
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  return <code dangerouslySetInnerHTML={{ __html: html }} />;
});

function CodeSyntax({ components: { Pre }, language, code }: SyntaxHighlighterProps) {
  return <Pre tabIndex={0}><HighlightedCode language={language} code={code} /></Pre>;
}

function MarkdownTable({ children }: ComponentPropsWithoutRef<'table'>) {
  const t = useLanguage();
  const ref = useRef<HTMLTableElement>(null);
  const { copy, status } = useCopyFeedback();
  return <div className={styles.inlineFigure}>
    <div className={styles.tableScroll} tabIndex={0}><table ref={ref}>{children}</table></div>
    <div className={styles.figureActions}><button type="button" onClick={() => {
      const table = ref.current?.cloneNode(true) as HTMLTableElement | undefined;
      if (!table) return;
      table.querySelectorAll('.katex').forEach((el) => el.replaceWith(el.querySelector('annotation')?.textContent || ''));
      void copy(Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent?.trim()).join('\t')).join('\n'));
    }}>{status === 'copied' ? '✓' : t({ en: 'Copy table', zh: '复制表格' })}</button></div>
  </div>;
}

const MathSpan: NonNullable<Components['span']> = ({ node, children, ...props }) => {
  if (!node || props.className !== 'katex-display') return <span {...props}>{children}</span>;
  return <DisplayMath {...props}>{children}</DisplayMath>;
};

function DisplayMath({ children, ...props }: ComponentPropsWithoutRef<'span'>) {
  const t = useLanguage();
  const { copy, status } = useCopyFeedback();
  const ref = useRef<HTMLSpanElement>(null);
  const [opened, modal] = useDisclosure(false);
  const label = t({ en: 'Expand formula', zh: '展开公式' });
  return <span className={styles.equation}>
    <span {...props} ref={ref} tabIndex={0}>{children}</span>
    <span className={styles.figureActions}>
      <button type="button" onClick={() => void copy(ref.current?.querySelector('annotation')?.textContent || '')}>
        {status === 'copied' ? '✓' : t({ en: 'Copy LaTeX', zh: '复制 LaTeX' })}
      </button>
      <button type="button" onClick={modal.open}>{label}</button>
    </span>
    {opened && <Modal title={label} opened onClose={modal.close} centered size="90vw">
      <div className={styles.largeEquation}><span {...props}>{children}</span></div>
    </Modal>}
  </span>;
};

const markdownComponents = { CodeHeader, SyntaxHighlighter: CodeSyntax, table: MarkdownTable, span: MathSpan };
const plainMarkdownComponents = { table: MarkdownTable, span: MathSpan };
const plainRemarkPlugins = [remarkGfm];
const noRehypePlugins: typeof rehypePlugins = [];

// Inspect the same deferred document the parser received. Reading the
// latest SSE buffer here can accidentally execute an older unfinished fence.
const deferIncompleteFigures: Plugin<[], Root> = () => (tree, file) => {
  const raw = String(file.value);
  const visit = (parent: Root | Root['children'][number]) => {
    if (parent.type === 'code' && parent.lang && /^(html|viz|mermaid|plot)$/i.test(parent.lang)) {
      const source = raw.slice(parent.position?.start.offset, parent.position?.end.offset);
      const marker = source.match(/^(\x60{3,}|~{3,})/)?.[1];
      if (!marker) return;
      const close = source.slice(source.lastIndexOf('\n') + 1).trim().replace(/^(>\s*)+/, '');
      if (!source.includes('\n') || !close.startsWith(marker) || [...close].some(char => char !== marker[0])) {
        parent.lang = 'pendingfigure';
        parent.value = '…';
      }
    } else if ('children' in parent) {
      for (const child of parent.children) visit(child as Root['children'][number]);
    }
  };
  visit(tree);
};

const MermaidSyntax: FC<{ code: string }> = ({ code }) => {
  return <Suspense fallback={<PendingFigure />}><MermaidDiagram code={code} /></Suspense>;
};

function vizSyntax(language: string) {
  return function FigureFence({ code }: { code: string }) {
    const pending = useAuiState(state => language === 'svg' && state.part.status.type === 'running'
      && !/<\/svg>\s*$/i.test(code));
    return <Suspense fallback={<PendingFigure />}>
      {language === 'svg' ? <LiveFigure source={code} streaming={pending} /> : <VizCard language={language} source={code} />}
    </Suspense>;
  };
}

const componentsByLanguage = {
  pendingfigure: { SyntaxHighlighter: () => <PendingFigure /> },
  mermaid: { SyntaxHighlighter: MermaidSyntax },
  plot: { SyntaxHighlighter: vizSyntax('plot') },
  html: { SyntaxHighlighter: vizSyntax('html') },
  viz: { SyntaxHighlighter: vizSyntax('viz') },
  svg: { SyntaxHighlighter: vizSyntax('svg') },
};

export default function Markdown({ preprocess }: { preprocess?: (text: string) => string }) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  const streaming = useAuiState((state) => state.message.role === 'assistant' && state.part.status.type === 'running'
    && state.part.type === 'text' && /\S/.test(state.part.text));
  const part = useAuiState((state) => {
    if (state.part.type !== 'text') return undefined;
    const text = state.part.text;
    const parts = state.message.metadata.custom?.citationParts as CitationPart[] | undefined;
    return parts?.find((candidate) => candidate.text === text);
  });
  const prepare = useCallback((raw: string) => {
    const text = !part && preprocess ? preprocess(raw) : raw;
    return showMath ? mathText(text, streaming) : text;
  }, [part, preprocess, showMath, streaming]);
  const plugins = useMemo<NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']>>(() => {
    const syntax = showMath ? remarkPlugins : plainRemarkPlugins;
    const base = streaming ? [...syntax, deferIncompleteFigures] : syntax;
    if (!part) return base;
    const normalized = prepare(part.text);
    const ranges = normalized === part.text ? part.ranges : part.ranges.flatMap((range) => {
      if (part.text.slice(range.start, range.end) !== range.quote) return [];
      const quote = prepare(range.quote);
      const start = normalized.indexOf(quote);
      return quote && start >= 0 && start === normalized.lastIndexOf(quote)
        ? [{ ...range, quote, start, end: start + quote.length }] : [];
    });
    return [...base, [remarkVerifiedCitations, ranges, styles.citationLink]];
  }, [part, showMath, prepare, streaming]);
  return <MarkdownTextPrimitive
    className={styles.markdown}
    containerProps={{ 'aria-busy': streaming || undefined }}
    preprocess={prepare}
    remarkPlugins={plugins}
    rehypePlugins={showMath ? rehypePlugins : noRehypePlugins}
    components={markdownComponents}
    defer
    componentsByLanguage={componentsByLanguage}
  />;
}

/* Inline math inside a label (`$f(z)=z^2$`) reads as a phrase, not a
   paragraph: the block wrapper would break the line inside a control. */
const inlineTags = ['span', 'em', 'strong', 'del', 'code', 'br', 'sub', 'sup', 'math', 'semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'mfrac', 'msup', 'msub', 'mtext', 'svg', 'path', 'line'];
const inlineComponents: Components = { p: ({ children }) => <>{children}</> };

/**
 * Markdown for text that is not a message part — surface prose and learning
 * card bodies. Same pipeline as the transcript, so `$…$`, `$$…$$` and tables
 * typeset the same way in both places. `inline` drops the paragraph wrapper.
 */
export const RichText = memo(function RichText({ text, inline = false }: { text: string; inline?: boolean }) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  if (!text.trim()) return null;
  if (inline && !/[$*~_[<\\\x60]/.test(text)) return <>{text}</>;
  const body = <ReactMarkdown remarkPlugins={showMath ? remarkPlugins : plainRemarkPlugins}
    rehypePlugins={showMath ? rehypePlugins : noRehypePlugins}
    components={inline ? inlineComponents : plainMarkdownComponents} allowedElements={inline ? inlineTags : undefined} unwrapDisallowed>{showMath ? mathText(text) : text}</ReactMarkdown>;
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline
    ? <span className={styles.markdown} data-rich-text>{body}</span>
    : <div className={styles.markdown} data-rich-text>{body}</div>;
});
