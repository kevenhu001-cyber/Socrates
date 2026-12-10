import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Group, Modal, VisuallyHidden } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import hljs from 'highlight.js/lib/common';
import { lazy, Suspense, useMemo, type ComponentPropsWithoutRef, type FC } from 'react';
import 'katex/dist/katex.min.css';
import { IconButton } from '../../ui/IconButton';
import { AlertIcon, CheckIcon, CopyIcon, ExpandIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { useDisplayPrefs } from '../../lib/display';
import styles from './chat.module.css';
import { remarkVerifiedCitations, type CitationPart } from './citations';

const MermaidDiagram = lazy(() => import('./Mermaid'));
const VizCard = lazy(() => import('./VizCard'));

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins: ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins'] = [
  [rehypeKatex, { strict: 'ignore' }],
];

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'svg']);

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

function HighlightedCode({ language, code }: { language: string; code: string }) {
  if (!language || !hljs.getLanguage(language)) return <code>{code}</code>;
  // The highlighter escapes the source and supplies only token spans.
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  return <code dangerouslySetInnerHTML={{ __html: html }} />;
}

function CodeSyntax({ components: { Pre }, language, code }: SyntaxHighlighterProps) {
  return <Pre tabIndex={0}><HighlightedCode language={language} code={code} /></Pre>;
}

function MarkdownTable({ children }: ComponentPropsWithoutRef<'table'>) {
  return <div className={styles.tableScroll} tabIndex={0}><table>{children}</table></div>;
}

const markdownComponents = { CodeHeader, SyntaxHighlighter: CodeSyntax, table: MarkdownTable };
const plainMarkdownComponents = { table: MarkdownTable };
const plainRemarkPlugins = [remarkGfm];
const noRehypePlugins: typeof rehypePlugins = [];

const MermaidSyntax: FC<{ code: string }> = ({ code }) => (
  <Suspense fallback={<code className={styles.mermaidFallback}>{code}</code>}>
    <MermaidDiagram code={code} />
  </Suspense>
);

/* ```plot / ```html / ```viz / ```svg render in their own sandboxed frame,
   matching the legacy renderer. The fence text stays selectable as the
   fallback while the card chunk loads. */
function vizSyntax(language: string) {
  return ({ code }: { code: string }) => (
    <Suspense fallback={<pre className={styles.vizFallback}>{code}</pre>}>
      <VizCard language={language} source={code} />
    </Suspense>
  );
}

const componentsByLanguage = {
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
  const plugins = useMemo<NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']>>(() => {
    const base = showMath ? remarkPlugins : plainRemarkPlugins;
    return part ? [...base, [remarkVerifiedCitations, part.ranges, styles.citationLink]] : base;
  }, [part, showMath]);
  return <MarkdownTextPrimitive
    className={styles.markdown}
    containerProps={{ 'aria-busy': streaming || undefined }}
    preprocess={part ? undefined : preprocess}
    remarkPlugins={plugins}
    rehypePlugins={showMath ? rehypePlugins : noRehypePlugins}
    components={markdownComponents}
    defer
    componentsByLanguage={componentsByLanguage}
  />;
}

/* Inline math inside a label (`$f(z)=z^2$`) reads as a phrase, not a
   paragraph: the block wrapper would break the line inside a control. */
const inlineComponents: Components = { p: ({ children }) => <>{children}</> };

/**
 * Markdown for text that is not a message part — surface prose and learning
 * card bodies. Same pipeline as the transcript, so `$…$`, `$$…$$` and tables
 * typeset the same way in both places. `inline` drops the paragraph wrapper.
 */
export function RichText({ text, inline = false }: { text: string; inline?: boolean }) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  if (!text.trim()) return null;
  const body = <ReactMarkdown remarkPlugins={showMath ? remarkPlugins : plainRemarkPlugins}
    rehypePlugins={showMath ? rehypePlugins : noRehypePlugins}
    components={inline ? inlineComponents : plainMarkdownComponents}>{text}</ReactMarkdown>;
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline
    ? <span className={styles.markdown} data-rich-text>{body}</span>
    : <div className={styles.markdown} data-rich-text>{body}</div>;
}
