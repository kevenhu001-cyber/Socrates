import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import ReactMarkdown, { type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';
import { useLanguage } from '../../lib/language';
import { Skeleton } from '../../ui/Skeleton';
import { useDisplayPrefs } from '../../lib/display';
import { CodeBlockHeader, HighlightedCode } from '../../ui/ai/CodeBlock';
import styles from './chat.module.css';
import { PdfQuoteContext } from './pdfQuote';
import {
  compactBareUrlLabel,
  remarkRedundantSourceList,
  remarkVerifiedCitations,
  webSourceKey,
  type CitationPart,
} from './citations';
import { isSearchTool } from './messages';
import { mathText } from '../../lib/mathText';
import { MATH_HINT, loadedKatex, preloadKatexPlugins } from '../../lib/mathHint';
import { EvidenceCitation } from '../../ui/ai/EvidenceCitation';
import { emptyToolRecords, MessageToolRecordsContext } from './sessionContext';
import { PendingFigure } from './PendingFigure';
import OpenUiView from './surface/openui/OpenUiView';
import { isFileReference, TranscriptFileLink, TranscriptImage } from './ExecutionArtifacts';

const VizCard = lazy(() => import('./VizCard'));
const Surface = lazy(() => import('./surface/Surface'));
const PdfCitation = lazy(() =>
  import('../library/FilePreviewModal').then(({ PdfCitation }) => ({ default: PdfCitation })),
);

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
      (loaded) => {
        if (live) setPlugins(loaded);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [active, plugins]);
  return { plugins: active ? plugins : undefined, pending: active && !plugins && !failed };
}

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'mermaid', 'pendingfigure']);

/* Assistant fences in the legacy socrates-ui/sui dialects render through the
   same committed Surface renderer as tool outputs; every other message keeps
   the plain highlighted source. */
const SURFACE_LANGUAGES = new Set(['socrates-ui', 'sui', 'openui', 'svg']);

function CodeHeader({ language, code }: Readonly<{ language?: string; code: string }>) {
  const assistant = useAuiState((state) => state.message.role === 'assistant');
  if (language && (CARD_LANGUAGES.has(language) || (assistant && SURFACE_LANGUAGES.has(language))))
    return null;
  return <CodeBlockHeader language={language} code={code} />;
}

function CodeSyntax({ components: { Pre }, language, code }: Readonly<SyntaxHighlighterProps>) {
  return (
    <Pre>
      <HighlightedCode language={language} code={code} />
    </Pre>
  );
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
  const pending = (
    <output data-typesetting={!streaming || undefined} className={styles.inlineSurfacePending}>
      {t({ en: 'Preparing interactive result…', zh: '正在准备交互结果…' })}
    </output>
  );
  if (streaming) return pending;
  // Older assistant messages used SVG fences. Replay them as one Intelligent UI node.
  const source =
    props.language === 'svg'
      ? JSON.stringify({
          version: 1,
          nodes: [
            {
              id: 'illustration',
              type: 'visualization',
              template: 'svg_illustration',
              title: t({ en: 'Diagram', zh: '示意图' }),
              payload: { source: props.code },
            },
          ],
        })
      : props.code;
  return (
    <Suspense fallback={pending}>
      <Surface source={source} tools={tools} />
    </Suspense>
  );
}

function MarkdownTable({ children }: Readonly<ComponentPropsWithoutRef<'table'>>) {
  const t = useLanguage();
  return (
    <div
      className={styles.tableScroll}
      role="region"
      tabIndex={0}
      aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })}
      data-slot="markdown-table"
    >
      <table>{children}</table>
    </div>
  );
}

/* Verified citation chips carry the site mark ahead of the domain label,
   like the phone client's source pill. Ordinary links pass straight through. */
function CitationAnchor({
  className,
  href,
  children,
  node,
  citationSnippet,
  ...rest
}: ComponentPropsWithoutRef<'a'> & ExtraProps & { citationSnippet?: unknown }) {
  const quote = useContext(PdfQuoteContext);
  // Only remarkVerifiedCitations writes this normalized evidence tuple.
  const pdf = node?.properties.pdfCitation as [string, number, string] | undefined;
  if (pdf) {
    const [title, page, reference] = pdf;
    return (
      <Suspense fallback={children}>
        <PdfCitation title={title} page={page} reference={reference} onQuote={quote} />
      </Suspense>
    );
  }
  // A file preview tile owns its own preview and download controls.
  if (
    node?.children.some(
      (child) =>
        child.type === 'element' &&
        child.tagName === 'img' &&
        typeof child.properties.src === 'string' &&
        isFileReference(child.properties.src),
    )
  )
    return <>{children}</>;
  const citation = Boolean(className?.split(/\s+/).includes(styles.citationLink));
  if (!citation && isFileReference(href))
    return <TranscriptFileLink href={href}>{children}</TranscriptFileLink>;
  const snippet = typeof citationSnippet === 'string' ? citationSnippet : '';
  if (citation && href) {
    // React Markdown joins array props into strings. Read the original verified arrays.
    const urls = node?.properties.citationUrls;
    const titles = node?.properties.citationTitles;
    const group = Array.isArray(urls) && Array.isArray(titles)
      ? urls.map((url, i) => ({ url: String(url), title: String(titles[i]) }))
      : undefined;
    return (
      <EvidenceCitation
        href={href}
        className={className}
        description={snippet}
        group={group}
        title={rest.title}
        aria-label={rest['aria-label']}
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </EvidenceCitation>
    );
  }
  const external = typeof href === 'string' && /^https?:\/\//i.test(href);
  const childText =
    typeof children === 'string'
      ? children
      : Array.isArray(children) && children.every((child) => typeof child === 'string')
        ? children.join('')
        : '';
  const bareUrl = external ? compactBareUrlLabel(childText, href) : '';
  return (
    <a
      className={className}
      href={href}
      {...rest}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {bareUrl || children}
    </a>
  );
}

const markdownComponents = {
  CodeHeader,
  SyntaxHighlighter: CodeSyntax,
  table: MarkdownTable,
  a: CitationAnchor,
  img: TranscriptImage,
};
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
      const close = source
        .slice(source.lastIndexOf('\n') + 1)
        .trim()
        .replace(/^(>\s*)+/, '');
      if (
        !source.includes('\n') ||
        !close.startsWith(marker) ||
        [...close].some((char) => char !== marker[0])
      ) {
        parent.lang = 'pendingfigure';
        parent.value = '…';
      }
    } else if ('children' in parent) {
      for (const child of parent.children) visit(child as Root['children'][number]);
    }
  };
  visit(tree);
};

function vizSyntax(language: string) {
  return function FigureFence({ code }: { code: string }) {
    return (
      <Suspense fallback={<PendingFigure />}>
        <VizCard language={language} source={code} />
      </Suspense>
    );
  };
}

const componentsByLanguage = {
  pendingfigure: { SyntaxHighlighter: () => <PendingFigure /> },
  mermaid: { SyntaxHighlighter: vizSyntax('mermaid') },
  plot: { SyntaxHighlighter: vizSyntax('plot') },
  html: { SyntaxHighlighter: vizSyntax('html') },
  viz: { SyntaxHighlighter: vizSyntax('viz') },
  svg: { SyntaxHighlighter: SurfaceSyntax },
  'socrates-ui': { SyntaxHighlighter: SurfaceSyntax },
  sui: { SyntaxHighlighter: SurfaceSyntax },
  openui: { SyntaxHighlighter: SurfaceSyntax },
};

function retrievedSourceKeyText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const keys = new Set<string>();
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const entry = part as { type?: unknown; toolName?: unknown; result?: unknown };
    if (entry.type !== 'tool-call' || !isSearchTool(entry.toolName)) continue;
    const result = entry.result;
    const items = Array.isArray(result)
      ? result
      : result && typeof result === 'object' && Array.isArray((result as { results?: unknown }).results)
        ? ((result as { results: unknown[] }).results)
        : [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const url = (item as { url?: unknown }).url;
      if (typeof url !== 'string') continue;
      const key = webSourceKey(url);
      if (key) keys.add(key);
    }
  }
  return [...keys].sort().join('\n');
}

export default function Markdown({ assistant }: Readonly<{ assistant: boolean }>) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  const streaming = useAuiState(
    (state) =>
      state.message.role === 'assistant' &&
      state.part.status.type === 'running' &&
      state.part.type === 'text' &&
      /\S/.test(state.part.text),
  );
  const part = useAuiState((state) => {
    if (state.part.type !== 'text') return undefined;
    const text = state.part.text;
    const parts = state.message.metadata.custom?.citationParts as CitationPart[] | undefined;
    return parts?.find((candidate) => candidate.text === text);
  });
  const retrievedKeyText = useAuiState((state) =>
    state.message.role === 'assistant' ? retrievedSourceKeyText(state.message.content) : '',
  );
  const retrievedSourceKeys = useMemo(
    () => new Set(retrievedKeyText ? retrievedKeyText.split('\n') : []),
    [retrievedKeyText],
  );
  const partText = useAuiState((state) => (state.part.type === 'text' ? state.part.text : ''));
  const wantsMath = showMath && MATH_HINT.test(partText);
  const { plugins: katex, pending } = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  const prepare = useCallback(
    (text: string) => {
      if (pending && streaming) return text.slice(0, text.search(MATH_HINT)) + '⋯';
      return showMath ? mathText(text, streaming) : text;
    },
    [pending, showMath, streaming],
  );
  const plugins = useMemo<
    NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']>
  >(() => {
    const syntax = mathReady ? mathRemarkPlugins : plainRemarkPlugins;
    let plugins: NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']> =
      streaming ? [...syntax, deferIncompleteFigures] : [...syntax];
    if (assistant && !part) plugins.push([remarkVerifiedCitations, [], styles.citationLink]);
    if (part) {
      const normalized = prepare(part.text);
      const ranges =
        normalized === part.text
          ? part.ranges
          : part.ranges.flatMap((range) => {
              if (part.text.slice(range.start, range.end) !== range.quote) return [];
              const quote = prepare(range.quote);
              const start = normalized.indexOf(quote);
              return quote && start >= 0 && start === normalized.lastIndexOf(quote)
                ? [{ ...range, quote, start, end: start + quote.length }]
                : [];
            });
      plugins = [...plugins, [remarkVerifiedCitations, ranges, styles.citationLink]];
    }
    if (retrievedSourceKeys.size)
      plugins = [...plugins, [remarkRedundantSourceList, retrievedSourceKeys]];
    return plugins;
  }, [assistant, part, mathReady, streaming, prepare, retrievedSourceKeys]);
  if (pending && !streaming) return <Skeleton data-typesetting className={styles.proseSkeleton} />;
  /* Reveal pacing lives upstream in streamPaint (adaptive backlog drain);
     assistant-ui's own smoothing would double-meter the text. */
  return (
    <MarkdownTextPrimitive
      className={styles.markdown}
      containerProps={{ 'aria-busy': streaming || undefined }}
      preprocess={prepare}
      remarkPlugins={plugins}
      rehypePlugins={mathReady && katex ? katex : noRehypePlugins}
      components={markdownComponents}
      smooth={false}
      defer
      componentsByLanguage={componentsByLanguage}
    />
  );
}
