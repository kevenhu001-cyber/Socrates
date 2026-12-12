import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Group, Modal, VisuallyHidden } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import hljs from 'highlight.js/lib/common';
import { lazy, memo, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { IconButton } from '../../ui/IconButton';
import { AlertIcon, CheckIcon, CodeIcon, CopyIcon, ExpandIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { useDisplayPrefs } from '../../lib/display';
import styles from './chat.module.css';
import { remarkVerifiedCitations, type CitationPart } from './citations';
import { mathText } from './mathText';
import { MATH_HINT, preloadKatexPlugins } from './mathHint';
import { MessageToolRecordsContext } from './sessionContext';
import { PendingFigure } from './PendingFigure';

const LiveFigure = lazy(() => import('./LiveFigure'));
const VizCard = lazy(() => import('./VizCard'));
const Surface = lazy(() => import('./surface/Surface'));
const OpenUiBlock = lazy(() => import('./surface/openui/OpenUiBlock'));

const mathRemarkPlugins = [remarkGfm, remarkMath];

type RehypePlugins = NonNullable<ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins']>;

/* While KaTeX is still loading, math renders through the plain pipeline —
   `$x^2$` stays literal inside otherwise fully typeset prose — and upgrades
   in place when the chunk lands. Messages without any math hint never fetch
   the 500K chunk at all. */
function useKatexPlugins(active: boolean): RehypePlugins | null {
  const [plugins, setPlugins] = useState<RehypePlugins | null>(null);
  useEffect(() => {
    if (!active || plugins) return undefined;
    let live = true;
    void preloadKatexPlugins().then((loaded) => {
      if (live) setPlugins(loaded);
    });
    return () => { live = false; };
  }, [active, plugins]);
  return active ? plugins : null;
}

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'svg', 'mermaid', 'pendingfigure']);

/* Assistant fences in the legacy socrates-ui/sui dialects render through the
   same committed Surface renderer as tool outputs; every other message keeps
   the plain highlighted source. */
const SURFACE_LANGUAGES = new Set(['socrates-ui', 'sui', 'openui']);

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

function CodeHeader({ language, code }: Readonly<{ language?: string; code: string }>) {
  const t = useLanguage();
  const assistant = useAuiState((state) => state.message.role === 'assistant');
  const [expanded, modal] = useDisclosure(false);
  const { status, copy } = useCopyFeedback();
  if (language && (CARD_LANGUAGES.has(language) || (assistant && SURFACE_LANGUAGES.has(language)))) return null;
  const label = copyLabelFor(status, t);
  const CopyStatusIcon = copyIconFor(status);
  const expand = t({ en: 'Expand code', zh: '展开代码' });
  return <div className={styles.codeHeader} data-language={language || undefined}>
    <span className={styles.codeLanguage}><CodeIcon size={18} aria-hidden />{hljs.getLanguage(language ?? '')?.name ?? (language || t({ en: 'Code', zh: '代码' }))}</span>
    <Group gap={2} wrap="nowrap">
      <IconButton compact className={styles.codeAction}
        aria-label={expand} title={expand} onClick={modal.open}>
        <ExpandIcon size={16} />
      </IconButton>
      <button type="button" className={styles.codeAction} onClick={() => void copy(code)} aria-label={label} title={label}>
        <CopyStatusIcon size={16} />
        <span className={styles.codeActionLabel}>{label}</span>
      </button>
    </Group>
    <output><VisuallyHidden>{status === 'idle' ? '' : label}</VisuallyHidden></output>
    <Modal opened={expanded} onClose={modal.close} size="lg" title={language || t({ en: 'Code', zh: '代码' })}>
      <pre className={styles.expandedCode}><HighlightedCode language={language ?? ''} code={code} /></pre>
    </Modal>
  </div>;
}

function HighlightedCode({ language, code }: Readonly<{ language: string; code: string }>) {
  if (!language || !hljs.getLanguage(language)) return <code>{code}</code>;
  // The highlighter escapes the source and supplies only token spans.
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  return <code dangerouslySetInnerHTML={{ __html: html }} />;
}

function CodeSyntax({ components: { Pre }, language, code }: Readonly<SyntaxHighlighterProps>) {
  return <Pre><HighlightedCode language={language} code={code} /></Pre>;
}

/* Assistant socrates-ui/sui fences become live surfaces once the text part
   finishes streaming; partial model output never initializes a widget. */
function SurfaceSyntax(props: Readonly<SyntaxHighlighterProps>) {
  const t = useLanguage();
  const assistant = useAuiState((state) => state.message.role === 'assistant');
  const streaming = useAuiState((state) => state.part.status.type === 'running');
  const messageId = useAuiState((state) => state.message.id);
  const tools = useContext(MessageToolRecordsContext).get(messageId) ?? [];
  if (!assistant) return <CodeSyntax {...props} />;
  const pending = <output className={styles.inlineSurfacePending}>
    {t({ en: 'Preparing interactive result…', zh: '正在准备交互结果…' })}
  </output>;
  if (streaming) return pending;
  const rendered = props.language === 'openui'
    ? <OpenUiBlock source={props.code} />
    : <Surface source={props.code} tools={tools} />;
  return <Suspense fallback={pending}>{rendered}</Suspense>;
}

function MarkdownTable({ children }: Readonly<ComponentPropsWithoutRef<'table'>>) {
  const t = useLanguage();
  const ref = useRef<HTMLTableElement>(null);
  const { copy, status } = useCopyFeedback();
  return <div className={styles.inlineFigure}>
    <div className={styles.tableScroll}><table ref={ref}>{children}</table></div>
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

function DisplayMath({ children, ...props }: Readonly<ComponentPropsWithoutRef<'span'>>) {
  const t = useLanguage();
  const { copy, status } = useCopyFeedback();
  const ref = useRef<HTMLSpanElement>(null);
  const [opened, modal] = useDisclosure(false);
  const label = t({ en: 'Expand formula', zh: '展开公式' });
  return <span className={styles.equation}>
    <span {...props} ref={ref}>{children}</span>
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
const noRehypePlugins: RehypePlugins = [];

// Inspect the same deferred document the parser received. Reading the
// latest SSE buffer here can accidentally execute an older unfinished fence.
const deferIncompleteFigures: Plugin<[], Root> = () => (tree, file) => {
  const raw = String(file.value);
  const visit = (parent: Root | Root['children'][number]) => {
    if (parent.type === 'code' && parent.lang && /^(html|viz|mermaid|plot)$/i.test(parent.lang)) {
      const source = raw.slice(parent.position?.start.offset, parent.position?.end.offset);
      const marker = /^(\x60{3,}|~{3,})/.exec(source)?.[1];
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

/* Charts and diagrams own their card chrome. The source stays selectable
   while the lazy card module loads. A half-written `svg` fence keeps the
   incremental streaming renderer — a drawing is still worth watching grow —
   but the moment the fence closes it joins every other figure language on
   the shared VizCard chrome (preview/source, copy, reload, expand). */
function vizSyntax(language: string) {
  return function FigureFence({ code }: { code: string }) {
    const pending = useAuiState(state => language === 'svg' && state.part.status.type === 'running'
      && !/<\/svg>\s*$/i.test(code));
    return <Suspense fallback={<PendingFigure />}>
      {language === 'svg' && pending ? <LiveFigure source={code} streaming /> : <VizCard language={language} source={code} />}
    </Suspense>;
  };
}

const componentsByLanguage = {
  pendingfigure: { SyntaxHighlighter: () => <PendingFigure /> },
  mermaid: { SyntaxHighlighter: vizSyntax('mermaid') },
  plot: { SyntaxHighlighter: vizSyntax('plot') },
  html: { SyntaxHighlighter: vizSyntax('html') },
  viz: { SyntaxHighlighter: vizSyntax('viz') },
  svg: { SyntaxHighlighter: vizSyntax('svg') },
  'socrates-ui': { SyntaxHighlighter: SurfaceSyntax },
  sui: { SyntaxHighlighter: SurfaceSyntax },
  openui: { SyntaxHighlighter: SurfaceSyntax },
};

export default function Markdown({ preprocess }: Readonly<{ preprocess?: (text: string) => string }>) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  const streaming = useAuiState((state) => state.message.role === 'assistant' && state.part.status.type === 'running'
    && state.part.type === 'text' && /\S/.test(state.part.text));
  const part = useAuiState((state) => {
    if (state.part.type !== 'text') return undefined;
    const text = state.part.text;
    const parts = state.message.metadata.custom?.citationParts as CitationPart[] | undefined;
    return parts?.find((candidate) => candidate.text === text);
  });
  const partText = useAuiState((state) => (state.part.type === 'text' ? state.part.text : ''));
  const wantsMath = showMath && MATH_HINT.test(partText);
  const katex = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  const prepare = useCallback((raw: string) => {
    const text = !part && preprocess ? preprocess(raw) : raw;
    return showMath ? mathText(text, streaming) : text;
  }, [part, preprocess, showMath, streaming]);
  const plugins = useMemo<NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']>>(() => {
    const syntax = mathReady ? mathRemarkPlugins : plainRemarkPlugins;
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
  }, [part, mathReady, streaming, prepare]);
  return <MarkdownTextPrimitive
    className={styles.markdown}
    containerProps={{ 'aria-busy': streaming || undefined }}
    preprocess={prepare}
    remarkPlugins={plugins}
    rehypePlugins={mathReady && katex ? katex : noRehypePlugins}
    components={markdownComponents}
    smooth={false}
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
export const RichText = memo(function RichText({ text, inline = false }: Readonly<{ text: string; inline?: boolean }>) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  const wantsMath = showMath && MATH_HINT.test(text);
  const katex = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  if (!text.trim()) return null;
  if (inline && !/[$*~_[<\\\x60]/.test(text)) return <>{text}</>;
  const body = <ReactMarkdown remarkPlugins={mathReady ? mathRemarkPlugins : plainRemarkPlugins}
    rehypePlugins={mathReady && katex ? katex : noRehypePlugins}
    components={inline ? inlineComponents : plainMarkdownComponents}
    allowedElements={inline ? inlineTags : undefined} unwrapDisallowed>{mathReady ? mathText(text) : text}</ReactMarkdown>;
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline
    ? <span className={styles.markdown} data-rich-text>{body}</span>
    : <div className={styles.markdown} data-rich-text>{body}</div>;
});
