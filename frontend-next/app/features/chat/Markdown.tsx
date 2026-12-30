import type { Root } from 'mdast';
import type { Root as HastRoot, Element as HastElement } from 'hast';
import type { Plugin } from 'unified';
import {
  MarkdownTextPrimitive,
  memoizeMarkdownComponents,
  type SyntaxHighlighterProps,
} from '@assistant-ui/react-markdown';
import { useAuiState } from '@assistant-ui/react';
import type { ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  Children,
  cloneElement,
  isValidElement,
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentType,
  type RefAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useLanguage } from '../../lib/language';

import { useMediaQuery } from '@mantine/hooks';
import { useDisplayPrefs } from '../../lib/display';
import { useCopyFeedback } from '../../lib/clipboard';
import { CodeBlockHeader, HighlightedCode } from '../../ui/ai/CodeBlock';
import styles from './chat.module.css';
import {
  compactBareUrlLabel,
  remarkRedundantSourceList,
  remarkVerifiedCitations,
  webSourceKey,
  type CitationPart,
} from './citations';
import { isSearchTool } from './messages';
import { mathText } from '../../lib/mathText';
import { MATH_HINT, loadedFormulaRenderer, preloadKatexPlugins } from '../../lib/mathHint';
import { closeMarkdownTail } from './streamMarkdown';
import { shouldReduceMotion } from '../../lib/motionPreference';
import { EvidenceCitation } from '../../ui/ai/EvidenceCitation';
import { IconButton } from '../../ui/IconButton';
import { Modal } from '../../ui/Modal';
import { AlertIcon, CodeCopiedIcon, CodeCopyIcon, ExpandIcon } from '../../ui/icons';
import { emptyToolRecords, MessageToolRecordsContext } from './sessionContext';
import { PendingFigure } from './PendingFigure';
import OpenUiView from './surface/openui/OpenUiView';
import { isFileReference, TranscriptFileLink, TranscriptImage } from './ExecutionArtifacts';

const VizCard = lazy(() => import('./VizCard'));
const Surface = lazy(() => import('./surface/Surface'));
const PdfCitation = lazy(() =>
  import('../library/FilePreviewModal').then(({ PdfCitation }) => ({ default: PdfCitation })),
);

// The installed primitive forwards its root ref, but its public JSX type
// loses RefAttributes through the library's smooth context wrapper.
const MarkdownWithRoot = MarkdownTextPrimitive as ComponentType<
  ComponentPropsWithoutRef<typeof MarkdownTextPrimitive> & RefAttributes<HTMLDivElement>
>;

const mathRemarkPlugins = [remarkGfm, remarkMath];

// Keep the Markdown tree small. Pass only the formula and display mode
// through React, so typing after a formula never rebuilds its KaTeX tree.
const isolateFormulas: Plugin<[], HastRoot> = () => (tree) => {
  function visit(parent: HastRoot | HastElement) {
    for (const node of parent.children) {
      if (node.type !== 'element') continue;
      const display = node.tagName === 'pre';
      const code = display ? node.children[0] : node;
      const classes = code?.type === 'element' ? code.properties.className : null;
      if (
        code?.type === 'element' &&
        code.tagName === 'code' &&
        Array.isArray(classes) &&
        classes.includes('language-math')
      ) {
        node.tagName = 'span';
        node.properties = { className: [display ? 'math-display' : 'math-inline'] };
        node.children = code.children;
      } else {
        visit(node);
      }
    }
  }
  visit(tree);
};

const formulaPlugins = [isolateFormulas];
const Formula = memo(function Formula({
  source,
  display,
}: Readonly<{ source: string; display: boolean }>) {
  const [renderer, setRenderer] = useState(() => loadedFormulaRenderer);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (renderer) return;
    let live = true;
    void preloadKatexPlugins().then(
      () => {
        if (live) setRenderer(() => loadedFormulaRenderer);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [renderer]);
  const className = display ? styles.displayFormula : undefined;
  if (!renderer && !failed) {
    return (
      <span className={className} data-typesetting aria-busy="true">
        ⋯
      </span>
    );
  }
  const html = renderer?.(source, display);
  if (!html) return <span className={className}>{source}</span>;
  // Only KaTeX output (trust: false) enters this node. Source and failures
  // use React text nodes above, never HTML from the model.
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});

function MarkdownSpan({
  node,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<'span'> & ExtraProps) {
  void node;
  if (className === 'math-inline' || className === 'math-display') {
    return <Formula source={markdownTextOf(children)} display={className === 'math-display'} />;
  }
  return (
    <span className={className} {...props}>
      {children}
    </span>
  );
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

function markdownTextOf(value: ReactNode): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(markdownTextOf).join('');
  if (isValidElement<{ children?: ReactNode }>(value)) return markdownTextOf(value.props.children);
  return '';
}

function markdownHasImage(value: ReactNode): boolean {
  if (Array.isArray(value)) return value.some(markdownHasImage);
  if (!isValidElement<{ children?: ReactNode; imageComponent?: unknown }>(value)) return false;
  if (
    value.type === 'img' ||
    value.type === MarkdownImage ||
    value.type === TranscriptImage ||
    value.props.imageComponent != null
  )
    return true;
  return markdownHasImage(value.props.children);
}

function markdownColumnSizes(children: ReactNode) {
  const rows: { text: string; image: boolean }[][] = [];
  Children.forEach(children, (section) => {
    if (!isValidElement<{ children?: ReactNode }>(section)) return;
    Children.forEach(section.props.children, (row) => {
      if (!isValidElement<{ children?: ReactNode }>(row)) return;
      const cells = Children.toArray(row.props.children).map((cell) => ({
        text: markdownTextOf(cell),
        image: markdownHasImage(cell),
      }));
      if (cells.length) rows.push(cells);
    });
  });
  const columns = Math.max(0, ...rows.map((row) => row.length));
  return Array.from({ length: columns }, (_, column) => {
    const length = Math.max(0, ...rows.map((row) => row[column]?.text.length ?? 0));
    const image = rows.some((row) => row[column]?.image);
    if (length > 160) return 'xl';
    if (length > 100 || image) return 'lg';
    if (length <= 40) return 'sm';
    return 'md';
  });
}

function withMarkdownColumnSizes(children: ReactNode, sizes: readonly string[]) {
  const sizedRow = (row: ReactNode) => {
    if (!isValidElement<{ children?: ReactNode }>(row)) return row;
    return cloneElement(
      row,
      undefined,
      Children.map(row.props.children, (cell, index) => {
        if (!isValidElement(cell)) return cell;
        return cloneElement(cell as ReactElement<Record<string, unknown>>, {
          'data-col-size': sizes[index],
        });
      }),
    );
  };
  return Children.map(children, (section) => {
    if (!isValidElement<{ children?: ReactNode }>(section)) return section;
    return cloneElement(section, undefined, Children.map(section.props.children, sizedRow));
  });
}

function MarkdownTableCell({
  node: _node,
  children,
  ...rest
}: ComponentPropsWithoutRef<'td'> & ExtraProps) {
  void _node;
  const numeric = /^(?=.*\d)[\d\s,.%+-]+$/.test(markdownTextOf(children));
  return (
    <td {...rest} data-numeric={numeric || undefined}>
      {children}
    </td>
  );
}

const markdownCopyAttributes: Record<string, readonly string[]> = {
  A: ['href', 'title'],
  BLOCKQUOTE: ['cite'],
  IMG: ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height'],
  LI: ['value'],
  OL: ['start', 'reversed'],
  Q: ['cite'],
  TD: ['align', 'colspan', 'rowspan'],
  TH: ['align', 'colspan', 'rowspan'],
  TIME: ['datetime'],
};

function markdownTablePayload(table: HTMLTableElement) {
  const rows = [...table.rows].map((row) =>
    [...row.cells].map((cell) =>
      (cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|'),
    ),
  );
  const [header = [], ...body] = rows;
  const cellAlignment = (cell: HTMLTableCellElement) => {
    switch (cell.getAttribute('align') ?? cell.style.textAlign) {
      case 'left':
        return ':---';
      case 'center':
        return ':---:';
      case 'right':
        return '---:';
      default:
        return '---';
    }
  };
  const alignment = [...(table.rows[0]?.cells ?? [])].map(cellAlignment);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${alignment.join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ];
  const cleanTable = table.cloneNode(true) as HTMLTableElement;
  const originalCells = [...table.rows].flatMap((row) => [...row.cells]);
  const cleanCells = [...cleanTable.rows].flatMap((row) => [...row.cells]);
  originalCells.forEach((cell, index) => {
    const marker = cellAlignment(cell);
    if (marker !== '---')
      cleanCells[index]?.setAttribute(
        'align',
        marker === '---:' ? 'right' : marker === ':---:' ? 'center' : 'left',
      );
  });
  for (const element of [cleanTable, ...cleanTable.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      if (!markdownCopyAttributes[element.tagName]?.includes(attribute.name))
        element.removeAttribute(attribute.name);
    }
  }
  return { plainText: lines.join('\n'), htmlText: cleanTable.outerHTML };
}

function MarkdownTable({ children }: Readonly<ComponentPropsWithoutRef<'table'>>) {
  const t = useLanguage();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { status, copy } = useCopyFeedback();

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return undefined;
    const update = () => {
      const horizontal = Math.max(0, node.scrollWidth - node.clientWidth);
      const canScroll = horizontal > 1;
      const offset = Math.abs(node.scrollLeft);
      const remaining = Math.max(0, horizontal - offset);
      setScrollable((current) => (current === canScroll ? current : canScroll));
      const leadingFade = canScroll ? Math.min(16, offset) : 0;
      const trailingFade = canScroll ? Math.min(16, remaining) : 0;
      const rtl = getComputedStyle(node).direction === 'rtl';
      node.style.setProperty('--table-fade-left', `${rtl ? trailingFade : leadingFade}px`);
      node.style.setProperty('--table-fade-right', `${rtl ? leadingFade : trailingFade}px`);
    };
    update();
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    resize?.observe(node);
    if (node.firstElementChild) resize?.observe(node.firstElementChild);
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const mutations =
      typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(schedule);
    mutations?.observe(node, { childList: true, subtree: true, characterData: true });
    node.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations?.disconnect();
      node.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const scrollLabel = t({ en: 'Scrollable table', zh: '可横向滚动的表格' });
  const copyLabel =
    status === 'copied'
      ? t({ en: 'Copied', zh: '已复制' })
      : status === 'failed'
        ? t({ en: 'Copy failed', zh: '复制失败' })
        : t({ en: 'Copy table', zh: '复制表格' });
  const expandLabel = t({ en: 'Expand table', zh: '展开表格' });
  const previewLabel = t({ en: 'Table preview', zh: '表格预览' });
  const CopyStatusIcon =
    status === 'copied' ? CodeCopiedIcon : status === 'failed' ? AlertIcon : CodeCopyIcon;
  const renderTable = () => (
    <table>{withMarkdownColumnSizes(children, markdownColumnSizes(children))}</table>
  );
  const copyTable = () => {
    const table = scrollerRef.current?.querySelector('table');
    if (table) void copy(markdownTablePayload(table));
  };
  const scrollKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (event.altKey && !(navigator.platform ?? '').startsWith('Mac')) ||
      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
      !scrollerRef.current ||
      scrollerRef.current.scrollWidth <= scrollerRef.current.clientWidth
    )
      return;
    event.preventDefault();
    scrollerRef.current.scrollBy({
      left:
        (event.key === 'ArrowLeft' ? -1 : 1) *
        (event.altKey ? scrollerRef.current.clientWidth : 40),
    });
  };
  return (
    <div
      className={styles.tableContainer}
      data-markdown-table
      data-scrollable={scrollable || undefined}
      tabIndex={-1}
      onKeyDown={scrollKeys}
    >
      <div className={styles.tableActions} data-table-actions data-markdown-copy="exclude">
        <div className={styles.tableActionsPill} data-table-action-pill>
          <IconButton
            compact
            className={styles.tableAction}
            label={copyLabel}
            tooltip={copyLabel}
            data-copy-status={status}
            onClick={copyTable}
          >
            <CopyStatusIcon size={20} />
          </IconButton>
          <IconButton
            compact
            className={styles.tableAction}
            label={expandLabel}
            tooltip={expandLabel}
            aria-expanded={expanded}
            aria-haspopup="dialog"
            onClick={() => setExpanded(true)}
          >
            <ExpandIcon size={20} />
          </IconButton>
        </div>
        <span className="sr-only" aria-live="polite">
          {status === 'idle' ? '' : copyLabel}
        </span>
      </div>
      <div
        ref={scrollerRef}
        className={styles.tableScroll}
        {...(scrollable
          ? {
              role: 'region',
              tabIndex: 0,
              'aria-label': scrollLabel,
            }
          : {})}
        data-slot="markdown-table"
        data-horizontal-scroll
        dir="auto"
      >
        <div className={styles.tableInner}>{renderTable()}</div>
      </div>
      <Modal
        opened={expanded}
        onClose={() => setExpanded(false)}
        size="auto"
        fullScreen={mobile}
        title={previewLabel}
        closeButtonProps={{
          'aria-label': t({ en: 'Close table preview', zh: '关闭表格预览' }),
        }}
        classNames={{ content: styles.tablePreview, body: styles.tablePreviewBody }}
      >
        <div
          className={`${styles.markdown} ${styles.tablePreviewScroller}`}
          role="region"
          tabIndex={0}
          aria-label={scrollLabel}
          dir="auto"
        >
          <div className={styles.tableInner}>{renderTable()}</div>
        </div>
      </Modal>
    </div>
  );
}

function MarkdownCheckbox({
  node: _node,
  type,
  checked,
  defaultChecked,
  disabled,
  ...rest
}: ComponentPropsWithoutRef<'input'> & ExtraProps) {
  void _node;
  const t = useLanguage();
  if (type !== 'checkbox')
    return <input type={type} checked={checked} disabled={disabled} {...rest} />;
  const selected = Boolean(checked ?? defaultChecked);
  return (
    <span
      className={styles.taskCheckbox}
      data-state={selected ? 'checked' : 'unchecked'}
      role="checkbox"
      aria-checked={selected}
      aria-readonly="true"
      aria-label={
        selected
          ? t({ en: 'Task checked', zh: '任务已勾选' })
          : t({ en: 'Task unchecked', zh: '任务未勾选' })
      }
    >
      <input
        {...rest}
        type="checkbox"
        checked={selected}
        disabled={disabled ?? true}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        className={styles.taskCheckboxInput}
      />
      <svg className={styles.taskCheckboxIcon} viewBox="0 0 12 12" aria-hidden="true">
        <path d="M9.244 2.025a.76.76 0 0 1 1.05-.197.76.76 0 0 1 .187 1.05l-4.79 6.938a.826.826 0 0 1-1.257.121l-2.84-2.821a.753.753 0 0 1 0-1.06c.29-.29.76-.29 1.06 0l2.259 2.24z" />
      </svg>
    </span>
  );
}

function MarkdownListItem({
  node: _node,
  children,
  ...rest
}: ComponentPropsWithoutRef<'li'> & ExtraProps) {
  void _node;
  const items = Children.toArray(children);
  const firstIndex = items.findIndex(isValidElement);
  const first = items[firstIndex];
  if (!isValidElement<{ children?: ReactNode }>(first) || first.type !== 'p')
    return <li {...rest}>{children}</li>;
  const paragraphChildren = Children.toArray(first.props.children);
  const checkbox = paragraphChildren[0];
  if (!isValidElement(checkbox) || checkbox.type !== MarkdownCheckbox)
    return <li {...rest}>{children}</li>;
  const textChildren = paragraphChildren.slice(1);
  if (typeof textChildren[0] === 'string') {
    const withoutMarkerSpace = textChildren[0].replace(/^\s+/, '');
    if (withoutMarkerSpace) textChildren[0] = withoutMarkerSpace;
    else textChildren.shift();
  }
  const paragraph = cloneElement(
    first as ReactElement<{ children?: ReactNode }>,
    undefined,
    textChildren,
  );
  return (
    <li {...rest}>
      {checkbox}
      {paragraph}
      {items.slice(firstIndex + 1).filter((item) => typeof item !== 'string' || item.trim() !== '')}
    </li>
  );
}

function MarkdownOrderedList({
  children,
  className,
  start,
}: Readonly<ComponentPropsWithoutRef<'ol'>>) {
  const count = Children.toArray(children).filter(isValidElement).length;
  const last = (start ?? 1) + Math.max(0, count - 1);
  const style = { '--markdown-list-digits': String(last).length } as CSSProperties;
  return (
    <ol className={className} start={start} style={style}>
      {children}
    </ol>
  );
}

function MarkdownImage({ node: _node, ...props }: ComponentPropsWithoutRef<'img'> & ExtraProps) {
  void _node;
  return <TranscriptImage {...props} className={styles.markdownImage} />;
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
  // Only remarkVerifiedCitations writes this normalized evidence tuple.
  const pdf = node?.properties.pdfCitation as [string, number, string] | undefined;
  if (pdf) {
    const [title, page, reference] = pdf;
    return (
      <Suspense fallback={children}>
        <PdfCitation title={title} page={page} reference={reference} />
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
    const group =
      Array.isArray(urls) && Array.isArray(titles)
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
  ...memoizeMarkdownComponents({
    table: MarkdownTable,
    ol: MarkdownOrderedList,
    li: MarkdownListItem,
  }),
  span: MarkdownSpan,
  td: MarkdownTableCell,
  input: MarkdownCheckbox,
  a: CitationAnchor,
  img: MarkdownImage,
};
const plainRemarkPlugins = [remarkGfm];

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
      : result &&
          typeof result === 'object' &&
          Array.isArray((result as { results?: unknown }).results)
        ? (result as { results: unknown[] }).results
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
  const hostRef = useRef<HTMLDivElement>(null);
  /* Frame-coalesced streaming arrives in whole chunks. Fade the active prose
     block on each painted change instead of typing characters into it. The
     mutation observer sees the rendered markdown update regardless of the
     deferred parse, and only ever touches the trailing block so settled text
     is never re-animated. */
  useEffect(() => {
    if (!streaming || shouldReduceMotion()) return undefined;
    const root = hostRef.current;
    if (!(root instanceof HTMLElement)) return undefined;
    let lastPulse = 0;
    let pulse: Animation | undefined;
    const observer = new MutationObserver(() => {
      const now = performance.now();
      if (now - lastPulse < 90) return;
      const tail = root.lastElementChild;
      if (!(tail instanceof HTMLElement)) return;
      if (!/^(P|H[1-6]|BLOCKQUOTE|UL|OL|TABLE)$/.test(tail.tagName)) return;
      lastPulse = now;
      pulse?.cancel();
      const easing = getComputedStyle(root).getPropertyValue('--ease-out-fluid').trim() || 'ease-out';
      pulse = tail.animate([{ opacity: 0.66 }, { opacity: 1 }], { duration: 240, easing });
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      pulse?.cancel();
    };
  }, [streaming]);
  const wantsMath =
    showMath && (MATH_HINT.test(partText) || /(?:`{3,}|~{3,})math\b/.test(partText));
  const prepare = useCallback(
    (text: string) => {
      const normalized = showMath ? mathText(text, streaming) : text;
      return streaming ? closeMarkdownTail(normalized) : normalized;
    },
    [showMath, streaming],
  );
  const plugins = useMemo<
    NonNullable<Parameters<typeof MarkdownTextPrimitive>[0]['remarkPlugins']>
  >(() => {
    const syntax = wantsMath ? mathRemarkPlugins : plainRemarkPlugins;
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
  }, [assistant, part, wantsMath, streaming, prepare, retrievedSourceKeys]);
  /* Streaming is coalesced per frame upstream in streamPaint; the active
     block fades in here instead of per-character reveal pacing. */
  return (
    <MarkdownWithRoot
      ref={hostRef}
      className={styles.markdown}
      containerProps={{ 'aria-busy': streaming || undefined }}
      preprocess={prepare}
      remarkPlugins={plugins}
      rehypePlugins={wantsMath ? formulaPlugins : undefined}
      components={markdownComponents}
      smooth={false}
      defer
      componentsByLanguage={componentsByLanguage}
    />
  );
}
