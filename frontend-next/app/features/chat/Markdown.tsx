import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { lazy, memo, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ComponentPropsWithoutRef } from 'react';
import { useLanguage } from '../../lib/language';
import { Skeleton } from '../../ui/Skeleton';
import { useDisplayPrefs } from '../../lib/display';
import { CodeBlockHeader, HighlightedCode } from '../../ui/ai/CodeBlock';
import styles from './chat.module.css';
import { remarkVerifiedCitations, type CitationPart } from './citations';
import { mathLabelSource } from './viz/latex';
import { mathText } from './mathText';
import { MATH_HINT, loadedKatex, preloadKatexPlugins } from './mathHint';
import { EvidenceCitation } from '../../ui/ai/EvidenceCitation';
import { emptyToolRecords, MessageToolRecordsContext } from './sessionContext';
import { PendingFigure } from './PendingFigure';
import OpenUiView from './surface/openui/OpenUiView';
import { isFileReference, TranscriptFileLink, TranscriptImage } from './ExecutionArtifacts';

const LiveFigure = lazy(() => import('./LiveFigure'));
const VizCard = lazy(() => import('./VizCard'));
const Surface = lazy(() => import('./surface/Surface'));

const mathRemarkPlugins = [remarkGfm, remarkMath];

type RehypePlugins = NonNullable<ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins']>;

// A warm cache must typeset on the first render, including virtualized rows.
function useKatexPlugins(active: boolean) {
  const [plugins, setPlugins] = useState<RehypePlugins | undefined>(() => loadedKatex);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || plugins) return;
    let live = true;
    void preloadKatexPlugins().then(
      (loaded) => { if (live) setPlugins(loaded); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [active, plugins]);
  return { plugins: active ? plugins : undefined, pending: active && !plugins && !failed };
}

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'svg', 'mermaid', 'pendingfigure']);

/* Assistant fences in the legacy socrates-ui/sui dialects render through the
   same committed Surface renderer as tool outputs; every other message keeps
   the plain highlighted source. */
const SURFACE_LANGUAGES = new Set(['socrates-ui', 'sui', 'openui']);

function CodeHeader({ language, code }: Readonly<{ language?: string; code: string }>) {
  const assistant = useAuiState((state) => state.message.role === 'assistant');
  if (language && (CARD_LANGUAGES.has(language) || (assistant && SURFACE_LANGUAGES.has(language)))) return null;
  return <CodeBlockHeader language={language} code={code} />;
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
  const tools = useContext(MessageToolRecordsContext).get(messageId) ?? emptyToolRecords;
  if (!assistant) return <CodeSyntax {...props} />;
  if (props.language === 'openui') return <OpenUiView source={props.code} streaming={streaming} />;
  const pending = <output data-typesetting={!streaming || undefined} className={styles.inlineSurfacePending}>
    {t({ en: 'Preparing interactive result…', zh: '正在准备交互结果…' })}
  </output>;
  if (streaming) return pending;
  return <Suspense fallback={pending}><Surface source={props.code} tools={tools} /></Suspense>;
}

function MarkdownTable({ children }: Readonly<ComponentPropsWithoutRef<'table'>>) {
  const t = useLanguage();
  return <div className={styles.tableScroll} role="region" tabIndex={0}
    aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })} data-slot="markdown-table">
    <table>{children}</table>
  </div>;
}

/* Verified citation chips carry the site mark ahead of the domain label,
   like the phone client's source pill. Ordinary links pass straight through. */
function CitationAnchor({ className, href, children, node, ...rest }: ComponentPropsWithoutRef<'a'> & ExtraProps) {
  // A file preview tile owns its own preview and download controls.
  if (node?.children.some((child) => child.type === 'element' && child.tagName === 'img'
    && typeof child.properties.src === 'string' && isFileReference(child.properties.src))) return <>{children}</>;
  const citation = Boolean(className?.split(/\s+/).includes(styles.citationLink));
  if (!citation && isFileReference(href)) return <TranscriptFileLink href={href}>{children}</TranscriptFileLink>;
  if (citation && href) return <EvidenceCitation href={href} className={className} {...rest}>{children}</EvidenceCitation>;
  const external = typeof href === 'string' && /^https?:\/\//i.test(href);
  return <a className={className} href={href} {...rest}
    {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{children}</a>;
}

const markdownComponents = { CodeHeader, SyntaxHighlighter: CodeSyntax, table: MarkdownTable, a: CitationAnchor, img: TranscriptImage };
const plainMarkdownComponents = { table: MarkdownTable };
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

/* Show a growing SVG until the complete document can run in its sandbox. */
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
  const { plugins: katex, pending } = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  const prepare = useCallback((raw: string) => {
    const text = !part && preprocess ? preprocess(raw) : raw;
    if (pending && streaming) return text.slice(0, text.search(MATH_HINT)) + '⋯';
    return showMath ? mathText(text, streaming) : text;
  }, [part, pending, preprocess, showMath, streaming]);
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
  if (pending && !streaming) return <Skeleton data-typesetting className={styles.proseSkeleton} />;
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
  const source = inline && showMath ? mathLabelSource(text) ?? text : text;
  const wantsMath = showMath && MATH_HINT.test(source);
  const { plugins: katex, pending } = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  if (!text.trim()) return null;
  if (pending) return <Skeleton data-typesetting className={styles.proseSkeleton} />;
  if (inline && !/[$*~_[<\\\x60]/.test(source)) return <>{text}</>;
  const body = <ReactMarkdown remarkPlugins={mathReady ? mathRemarkPlugins : plainRemarkPlugins}
    rehypePlugins={mathReady && katex ? katex : noRehypePlugins}
    components={inline ? inlineComponents : plainMarkdownComponents}
    allowedElements={inline ? inlineTags : undefined} unwrapDisallowed>{mathReady ? mathText(source) : text}</ReactMarkdown>;
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline
    ? <span className={styles.markdown} data-rich-text>{body}</span>
    : <div className={styles.markdown} data-rich-text>{body}</div>;
});
