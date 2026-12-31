import {
  Button as HeroButton,
  Button,
  type ButtonRootProps as ButtonProps,
} from '@heroui/react/button';
import { Dropdown } from '@heroui/react/dropdown';
import { Header } from '@heroui/react/header';
import { Label } from '@heroui/react/label';
import { Separator } from '@heroui/react/separator';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  useThreadViewport,
  useThreadViewportStore,
  type ThreadMessage,
  type ToolCallMessagePartProps,
} from '@assistant-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Components } from 'react-markdown';

import { Drawer } from '../../ui/Drawer';
import { Menu } from '../../ui/Menu';
import { Popover } from '../../ui/Popover';
import { Modal } from '../../ui/Modal';

import { ActionHint } from '../../ui/ActionHint';
import { IconButton } from '../../ui/IconButton';
import { api } from '../../lib/api';
import { useMediaQuery } from '@mantine/hooks';
import type { VariantInfo } from './useConversation';
import {
  AlertIcon,
  ArrowUpRightIcon,
  BranchIcon,
  BulbIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  RawOutputIcon,
  PhotosIcon,
  StackIcon,
  ActivitySearchIcon,
  ActivityTerminalIcon,
  ActivityVisualIcon,
  ActivityWrenchIcon,
  CopyIcon,
  EllipsisIcon,
  GlobeIcon,
  PencilIcon,
  ReadAloudIcon,
  ReloadIcon,
  ShareIcon,
  StopReadingIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
  ScrollBottomIcon,
  ProjectsIcon,
  LibraryIcon,
  ResearchIcon,
  type UiIcon,
} from '../../ui/icons';
import {
  formatDurationMs,
  sourceCardsOf,
  sumDurations,
  toolTargetOf,
  toolVerbOf,
  type SourceCardView,
} from '@socrates/core/toolCardModel';
import { hasScaffoldMarkup } from '@socrates/core/learn';
import type { JsonValue } from '@socrates/contracts';
import { useCopyFeedback } from '../../lib/clipboard';
import { toast } from '../../ui/toast';
import { useLanguage, usePreferences } from '../../lib/language';
import { useMotionSuppressed } from '../../lib/motionPreference';
import { toolMark, toolMarkIsMono } from '../plugins/connectorMarks';
import { PendingFigure } from './PendingFigure';
import { prioritizeCitedSources, webSourceKey } from './citations';
import { ResearchReportActions } from './ResearchExperience';
import { useChatOptions } from './models';
import { isResearchDirective } from './researchMode';
import { isWritingReply } from './writing';
import { SiteResult, siteArtifact } from './SiteResult';
import {
  isSearchTool,
  messageId,
  stepKey,
  toolId,
  webActivityKind,
  type StoredMessage,
  type TurnRuntimeView,
} from './messages';
import { savedVisualization, streamingSurfaceIds, toolSurfaceIndex } from './surface/toolSurface';
import type { PreviewConversationFile } from './conversationFiles';
import { MessageFiles, TranscriptFilesProvider, TurnFilesProvider, useViewedImages } from './ExecutionArtifacts';
import { AnswerOutline } from './AnswerOutline';
import { FindInConversation } from './FindInConversation';
import { visualizationRendererKind } from './viz/rendererKind';
import { FigureStatus } from './viz/FigureCard';
import { ExecutionPanel, ToolRunTrace, WorkDisclosure, type CodeExecution } from './ToolRunTrace';
import { isCodeExecutionTool, normalizeExecutionOutputItems } from './executionResult';
import {
  workInvocationLabel,
  workJsonLanguage,
  workOutputDetail,
  workRawToolOutput,
  type WorkOutputBlock,
} from './workResult';
import { Marker, MarkerContent } from '../../ui/ai/Marker';
import activityStyles from './turnActivity.module.css';
import {
  MessageActionsContext,
  emptyToolRecords,
  MessageToolRecordsContext,
  SessionIdContext,
  ShareConversationContext,
  TranscriptReadOnlyContext,
  type MessageActionHandlers,
} from './sessionContext';
import { useIncognito } from './incognito';
import { MATH_HINT, preloadKatexPlugins } from '../../lib/mathHint';
import styles from './chat.module.css';

const RawOutputCodeBlock = lazy(() => import('../../ui/ai/CodeBlock'));
const HighlightedWorkCode = lazy(async () =>
  import('../../ui/ai/CodeBlock').then((module) => ({ default: module.HighlightedCode })),
);

const turnAction = {
  variant: 'ghost',
  size: 'sm',
  isIconOnly: true,
} as const;

function TurnActionButton({
  'aria-label': label,
  ...props
}: Readonly<Omit<ButtonProps, keyof typeof turnAction> & { 'aria-label': string }>) {
  return (
    <ActionHint
      label={label}
      disabled={props.isDisabled || props.isPending || props['aria-expanded'] === true}
    >
      <Button {...turnAction} {...props} aria-label={label} />
    </ActionHint>
  );
}

const Markdown = lazy(() => import('./Markdown'));
const ThinkingBlock = lazy(() => import('./RichBlock'));
const ScaffoldText = lazy(() => import('./ScaffoldText'));
const WritingCard = lazy(() => import('./WritingCard'));
const Surface = lazy(() => import('./surface/Surface'));
const Visualization = lazy(() => import('./viz/Visualization'));
const VizCard = lazy(() => import('./VizCard'));

function MarkdownPart({ text }: Readonly<{ text: string }>) {
  const role = useAuiState((state) => state.message.role);
  /* A formatted-HTML answer carries its rendered document in `custom.html`
     and the VizCard below shows it; replaying the markdown source as well
     would print the same answer twice (legacy rendered `html` instead). */
  const formattedHtml = useAuiState((state) => {
    if (state.message.role !== 'assistant') return null;
    const value = state.message.metadata?.custom?.html;
    return typeof value === 'string' && value ? value : null;
  });
  // Warm both chunks in parallel. Markdown handles a failed import locally.
  useEffect(() => {
    if (MATH_HINT.test(text)) void preloadKatexPlugins().catch(() => undefined);
  }, [text]);
  // An empty streaming text part between two calls must not add a row.
  if (formattedHtml || !text.trim()) return null;
  /* Stored tutor turns can carry inline <quiz>/<flashcard>/… scaffold
     markup; split it into prose + native learning cards. */
  if (role === 'assistant' && hasScaffoldMarkup(text)) {
    return (
      <Suspense fallback={null}>
        <ScaffoldText text={text} />
      </Suspense>
    );
  }
  /* Search markers are model noise in an answer; a user's own brackets stay. */
  return (
    <Suspense fallback={null}>
      <Markdown assistant={role === 'assistant'} />
    </Suspense>
  );
}

type ActivityState = 'running' | 'done' | 'error' | 'stopped' | 'unreturned';

/** Older rows kept the argument snapshot as `{ __raw: "<json>" }` instead of
 *  a parsed object. The legacy client reads the same field, so a rejected
 *  call still names its own title. */
function inputOf(args: unknown): Record<string, JsonValue> | undefined {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const record = args as Record<string, JsonValue>;
  const raw = record.__raw;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        return parsed as Record<string, JsonValue>;
    } catch {
      // empty-catch: intentional — a snapshot cut off mid-write is not arguments; keep the wrapper.
    }
  }
  return record;
}

/** The direct `render_visualization` tool carries its spec as its arguments,
 *  so a stored call still draws the figure it produced. Later sessions route
 *  the same spec through `render_intelligent_ui` and `turn_runtime`. */
function visualizationOf(input: Record<string, unknown> | undefined) {
  if (!input) return null;
  const template = typeof input.template === 'string' ? input.template.trim() : '';
  const payload = input.payload;
  if (!template || !payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return {
    template,
    title: typeof input.title === 'string' ? input.title : '',
    payload: payload as Record<string, unknown>,
    caption: typeof input.caption === 'string' ? input.caption : undefined,
    accessibilitySummary:
      typeof input.accessibilitySummary === 'string' ? input.accessibilitySummary : undefined,
  };
}

type LinkedSource = SourceCardView & { url: string };

function sourcePageKey(url: string) {
  return webSourceKey(url) || url.split('#', 1)[0]!;
}

function uniquePages(sources: SourceCardView[]): LinkedSource[] {
  const seen = new Set<string>();
  return sources.filter((source): source is LinkedSource => {
    if (!source.url) return false;
    const page = sourcePageKey(source.url);
    if (seen.has(page)) return false;
    seen.add(page);
    return true;
  });
}

type SearchResultItem = { url?: unknown; title?: unknown };

function searchResultItems(result: unknown): SearchResultItem[] {
  if (Array.isArray(result)) return result as SearchResultItem[];
  if (
    result &&
    typeof result === 'object' &&
    'results' in result &&
    Array.isArray(result.results)
  ) {
    return result.results as SearchResultItem[];
  }
  return [];
}

function searchSources(result: unknown) {
  const items = searchResultItems(result);
  return uniquePages(
    sourceCardsOf(
      items.flatMap((item) => {
        if (!item || typeof item !== 'object' || typeof item.url !== 'string') return [];
        let url: URL;
        try {
          url = new URL(item.url);
        } catch {
          return [];
        }
        if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password)
          return [];
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        // A missing title must not make two different pages on one site look identical.
        return [{ url: url.href, title: title || url.href.replace(/^https?:\/\/(?:www\.)?/i, '') }];
      }),
    ),
  );
}

// A batch fetch can succeed for only some of the requested URLs. Keep the
// disclosure and Sources on the same set of successful, public pages.
function readSources(
  input: Record<string, JsonValue> | undefined,
  record: Record<string, JsonValue> | undefined,
) {
  const saved = Array.isArray(record?.pages) ? record.pages : record?.results;
  if (Array.isArray(saved)) {
    return searchSources(saved.filter((page) => inputOf(page)?.ok !== false));
  }
  if (record?.url) return searchSources([record]);
  const urls = Array.isArray(input?.urls) ? input.urls : [input?.url];
  return searchSources(urls.map((url) => ({ url })));
}

/* Share icon outcomes across messages so failed marks can be dropped
   from the compact stack without retrying them on every render. */
const faviconOutcomes = new Map<string, 'ok' | 'failed'>();
const faviconListeners = new Set<() => void>();

function noteFaviconOutcome(url: string, outcome: 'ok' | 'failed') {
  if (faviconOutcomes.get(url) === outcome) return;
  faviconOutcomes.set(url, outcome);
  faviconListeners.forEach((listener) => listener());
}

function useFaviconVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    faviconListeners.add(listener);
    return () => {
      faviconListeners.delete(listener);
    };
  }, []);
  return version;
}

function faviconOutcome(url: string | null): 'ok' | 'failed' | 'pending' {
  if (!url) return 'failed';
  return faviconOutcomes.get(url) ?? 'pending';
}

function SiteMark({ source }: Readonly<{ source: SourceCardView }>) {
  useFaviconVersion();
  const outcome = faviconOutcome(source.favicon);
  return (
    <span className={styles.siteMark} aria-hidden data-loaded={outcome === 'ok' || undefined}>
      {outcome === 'failed' || !source.favicon ? (
        <GlobeIcon size={14} data-no-autosize />
      ) : (
        <img
          src={source.favicon}
          loading="lazy"
          decoding="async"
          alt=""
          onLoad={() => noteFaviconOutcome(source.favicon!, 'ok')}
          onError={() => noteFaviconOutcome(source.favicon!, 'failed')}
        />
      )}
    </span>
  );
}

function SourceList({ sources }: Readonly<{ sources: LinkedSource[] }>) {
  return (
    <ul className={styles.sourceList}>
      {sources.map((source) => {
        const fullLabel = `${source.title} — ${source.host}`;
        return (
          <li key={source.url}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.sourceLink}
              title={fullLabel}
              aria-label={fullLabel}
            >
              <SiteMark source={source} />
              <span className={styles.sourceCopy}>
                <span className={styles.sourceTitle}>{source.title}</span>
                <span className={styles.sourceHost}>{source.host}</span>
              </span>
              <ArrowUpRightIcon size={16} aria-hidden />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function SourceBrowser({ pages }: Readonly<{ pages: LinkedSource[] }>) {
  return (
    <div className={styles.sourceScroll} data-source-scroll>
      <SourceList sources={pages} />
    </div>
  );
}

type SourcesOrigin = 'trigger' | null;

function ResponseSources({
  pages,
  origin,
  setOrigin,
  compact = false,
}: Readonly<{
  pages: LinkedSource[];
  origin: SourcesOrigin;
  setOrigin: (origin: SourcesOrigin) => void;
  /** On narrow phones the action row can only fit a numeric label. */
  compact?: boolean;
}>) {
  const t = useLanguage();
  const phone = useMediaQuery('(max-width: 47.999em)');
  const panelMode = phone && pages.length > 4;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const openFrame = useRef<number | null>(null);

  useEffect(() => () => {
    if (openFrame.current !== null) cancelAnimationFrame(openFrame.current);
  }, []);

  function changePopover(opened: boolean) {
    if (openFrame.current !== null) {
      cancelAnimationFrame(openFrame.current);
      openFrame.current = null;
    }
    if (!opened) {
      setOrigin(null);
      return;
    }
    const target = trigger.current;
    const focused = document.activeElement;
    // Scrolling a source button into view can dispatch its scroll event after
    // the press. Let that frame settle before React Aria starts dismissing on
    // ancestor scroll. Actual scrolling after opening still dismisses it.
    openFrame.current = requestAnimationFrame(() => {
      openFrame.current = null;
      if (!target?.isConnected || trigger.current !== target || document.activeElement !== focused) return;
      setOrigin('trigger');
    });
  }

  useEffect(() => {
    if (origin !== 'trigger' || panelMode) return;
    // React Aria handles portaled tab order in document capture. Link the
    // first source back to the opener before it skips to the previous action.
    function directSourceKeys(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      const onTrigger = event.target === trigger.current;
      if (onTrigger && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOrigin(null);
        return;
      }
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const firstLink = panel.current?.querySelector<HTMLAnchorElement>('a[href]');
      if (!firstLink || (event.shiftKey ? event.target !== firstLink : !onTrigger)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) trigger.current?.focus({ preventScroll: true });
      else firstLink.focus();
    }
    window.addEventListener('keydown', directSourceKeys, true);
    return () => window.removeEventListener('keydown', directSourceKeys, true);
  }, [origin, panelMode, setOrigin]);

  const sites = new Map<string, LinkedSource>();
  for (const page of pages) {
    if (!sites.has(page.host)) sites.set(page.host, page);
    if (sites.size === 3) break;
  }
  useFaviconVersion();
  const marks = [...sites.values()].filter((site) => faviconOutcome(site.favicon) !== 'failed');
  const count =
    pages.length === 1
      ? t({ en: '1 source', zh: '1 个来源' })
      : t({ en: `${pages.length} sources`, zh: `${pages.length} 个来源` });
  const sourceButton = (
    <HeroButton
      ref={trigger}
      variant="ghost"
      size="sm"
      className={styles.responseSourcesTrigger}
      aria-label={count}
      onPress={panelMode ? () => setOrigin('trigger') : undefined}
      aria-expanded={origin !== null}
    >
      <span className={activityStyles.sites} aria-hidden>
        {marks.length ? (
          marks.map((site) => <SiteMark source={site} key={site.host} />)
        ) : (
          <GlobeIcon size={16} />
        )}
      </span>
      <span data-compact={compact || undefined} aria-hidden>
        {count}
      </span>
      {compact && (
        <span className={styles.sourceNumber} aria-hidden>
          {pages.length}
        </span>
      )}
    </HeroButton>
  );
  if (panelMode)
    return (
      <>
        {sourceButton}
        <Drawer
          opened={origin !== null}
          onClose={() => setOrigin(null)}
          title={count}
          position="bottom"
          size="min(72dvh, 32rem)"
          closeButtonProps={{ 'aria-label': t({ en: 'Close sources', zh: '关闭来源' }) }}
        >
          <SourceBrowser pages={pages} />
        </Drawer>
      </>
    );
  return (
    <Popover
      position="top-end"
      opened={origin !== null}
      onChange={changePopover}
      width={320}
      offset={8}
    >
      <Popover.Target>{sourceButton}</Popover.Target>
      <Popover.Dropdown
        ref={panel}
        className={styles.sourcesPopover}
        aria-label={count}
      >
        <div className={styles.sourcesPopoverTitle}>{count}</div>
        <SourceBrowser pages={pages} />
      </Popover.Dropdown>
    </Popover>
  );
}

function ToolCardSkeleton({
  label,
  chart = false,
  compact = false,
  waiting = false,
}: Readonly<{
  label: string;
  chart?: boolean;
  compact?: boolean;
  waiting?: boolean;
}>) {
  return (
    <output
      data-typesetting={!waiting || undefined}
      className={styles.toolPending}
      data-compact={compact || undefined}
      data-chart={chart || undefined}
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
    </output>
  );
}

type ToolTrace = { phase?: string; durationMs?: number };
const ToolTraceContext = createContext(new Map<string, ToolTrace>());

function toolTraceIndex(messages?: StoredMessage[]) {
  const steps = new Map<string, ToolTrace>();
  const recordStopped = (message: StoredMessage, id: string) => {
    for (const call of message.toolCalls ?? []) {
      const record = inputOf(call);
      if (!record) continue;
      if (record.status === 'cancelled' || record.status === 'stopped')
        steps.set(stepKey(id, toolId(call)), { phase: 'stopped' });
    }
  };
  const recordActivities = (message: StoredMessage, id: string) => {
    for (const entry of message.turnRuntime?.activities ?? []) {
      if (entry.kind !== 'tool' || !entry.toolCallId) continue;
      const key = stepKey(id, entry.toolCallId);
      if (steps.has(key)) continue;
      const durationMs =
        entry.startedAt != null && entry.endedAt != null ? entry.endedAt - entry.startedAt : undefined;
      steps.set(key, { phase: entry.phase, durationMs });
    }
  };
  for (const message of messages ?? []) {
    if (message.role !== 'assistant') continue;
    const id = messageId(message);
    recordStopped(message, id);
    recordActivities(message, id);
  }
  return steps;
}

type Translate = ReturnType<typeof useLanguage>;

function toolVisualization({
  nodes,
  isError,
  visualTool,
  toolRecords,
  toolCallId,
  toolName,
  input,
}: Readonly<{
  nodes: unknown[] | undefined;
  isError: boolean | undefined;
  visualTool: boolean;
  toolRecords: unknown[];
  toolCallId: string;
  toolName: string;
  input: Record<string, JsonValue> | undefined;
}>) {
  if (nodes?.length || isError || !visualTool) return null;
  const saved = visualizationOf(
    savedVisualization(toolRecords.find((call) => toolId(call) === toolCallId)),
  );
  if (saved) return saved;
  if (toolName !== 'render_visualization') return null;
  return visualizationOf(input);
}

// The active verb already communicates progress. Avoid a second "Running"
// label for these steps, especially alongside a file name on narrow screens.
const RUNNING_TITLES = {
  notion_search_pages: { en: 'Searching Notion', zh: '正在搜索 Notion' },
  zotero_search: { en: 'Searching Zotero', zh: '正在检索 Zotero 文献' },
  read_tool_result: { en: 'Reviewing the result', zh: '正在核对结果' },
  schedule_task: { en: 'Scheduling a task', zh: '正在设置定时任务' },
  save_memory: { en: 'Saving memory', zh: '正在保存记忆' },
  web_search: { en: 'Searching the web', zh: '正在搜索网页' },
  arxiv_search: { en: 'Searching arXiv', zh: '正在检索论文' },
  get_ui_contract: { en: 'Preparing the layout', zh: '正在准备图文布局' },
  search_connectors: { en: 'Finding connected apps', zh: '正在查找可用应用' },
  get_connector_spec: { en: 'Preparing the app', zh: '正在准备应用' },
  create_document: { en: 'Drafting a document', zh: '正在撰写文档' },
  create_site: { en: 'Building a website', zh: '正在创建网站' },
  github_list_repos: { en: 'Searching GitHub', zh: '正在搜索 GitHub' },
  gitee_list_repos: { en: 'Searching Gitee', zh: '正在搜索 Gitee' },
  render_visualization: { en: 'Drawing the figure', zh: '正在绘制图形' },
  code_interpreter: { en: 'Running code', zh: '正在运行代码' },
  read_attachment: { en: 'Reading file', zh: '正在读取文件' },
  image_search: { en: 'Searching for images', zh: '正在搜索图片' },
  generate_image: { en: 'Generating image', zh: '正在生成图片' },
  render_intelligent_ui: { en: 'Creating interactive view', zh: '正在生成交互视图' },
  patch_intelligent_ui: { en: 'Updating interactive view', zh: '正在更新交互视图' },
  start_deep_research: { en: 'Starting deep research', zh: '正在启动深度调研' },
  update_knowledge_map: { en: 'Updating knowledge network', zh: '正在更新知识网络' },
} as const;

function glyphForTool(toolName: string, web: boolean, visualTool: boolean): { Glyph: UiIcon } {
  if (toolName === 'Edit' || toolName === 'Write') return { Glyph: PencilIcon };
  if (toolName.includes('memory')) return { Glyph: LibraryIcon };
  if (toolName === 'image_search' || toolName === 'generate_image') return { Glyph: ActivityVisualIcon };
  if (toolName === 'web_search') return { Glyph: ActivitySearchIcon };
  if (toolName === 'start_deep_research') return { Glyph: ResearchIcon };
  if (web) return { Glyph: GlobeIcon };
  if (visualTool) return { Glyph: ActivityVisualIcon };
  if (isCodeExecutionTool(toolName)) return { Glyph: ActivityTerminalIcon };
  if (/search|find/.test(toolName)) return { Glyph: ActivitySearchIcon };
  if (/file|directory|attachment/.test(toolName)) return { Glyph: ProjectsIcon };
  if (/read|library/.test(toolName)) return { Glyph: LibraryIcon };
  return { Glyph: ActivityWrenchIcon };
}

// Rich-text renderers are part of the answer, not tool activity. They keep
// their inline position in the prose and never become a trace row.
const RENDER_TOOLS = new Set([
  'render_intelligent_ui',
  'render_visualization',
  'patch_intelligent_ui',
]);
// Invisible lookups do not interrupt a sequence of visible steps.
const INTERNAL_TOOLS = new Set([
  'get_connector_spec',
  'get_ui_contract',
  'search_connectors',
  'read_tool_result',
  ...RENDER_TOOLS,
]);

function hasMcpWorkResult(result: unknown) {
  const value = inputOf(result);
  return Array.isArray(value?.content) || value?.structuredContent != null;
}

function isWorkResultTool(name: string, result: unknown) {
  return (
    Boolean(toolMark(name)) ||
    toolVerbOf(name).key === 'tool.verb.connector' ||
    hasMcpWorkResult(result)
  );
}

function activityCaption(record: unknown) {
  const summary = inputOf(record)?.summary;
  return typeof summary === 'string' ? summary.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
}

function pastVerbForTool(name: string, t: Translate) {
  if (name === 'github_list_repos') return t({ en: 'Searched GitHub', zh: '已搜索 GitHub' });
  if (name === 'gitee_list_repos') return t({ en: 'Searched Gitee', zh: '已搜索 Gitee' });
  if (name === 'arxiv_search') return t({ en: 'Searched arXiv', zh: '已检索论文' });
  if (name === 'notion_search_pages') return t({ en: 'Searched Notion', zh: '已搜索 Notion' });
  if (name === 'zotero_search') return t({ en: 'Searched Zotero', zh: '已检索 Zotero 文献' });
  if (name === 'start_deep_research') return t({ en: 'Submitted deep research', zh: '已提交深度调研' });
  if (name === 'image_search') return t({ en: 'Searched for images', zh: '已搜索图片' });
  const key = toolVerbOf(name).key;
  if (key === 'tool.verb.search') return t({ en: 'Searched the web', zh: '已搜索网页' });
  if (key === 'tool.verb.fetch') return t({ en: 'Read a web page', zh: '已阅读网页' });
  if (key === 'tool.verb.code') return t({ en: 'Ran code', zh: '已运行代码' });
  if (isCodeExecutionTool(name) || key === 'tool.verb.command') return t({ en: 'Ran a command', zh: '已运行命令' });
  if (key === 'tool.verb.memory') return t({ en: 'Saved memory', zh: '已保存记忆' });
  if (key === 'tool.verb.document') return t({ en: 'Drafted a document', zh: '已起草文档' });
  if (key === 'tool.verb.read') return t({ en: 'Read a file', zh: '已读取文件' });
  if (key === 'tool.verb.image') return t({ en: 'Viewed an image', zh: '已查看图片' });
  if (key === 'tool.verb.write') return t({ en: 'Created a file', zh: '已创建文件' });
  if (key === 'tool.verb.edit') return t({ en: 'Edited a file', zh: '已编辑文件' });
  if (key === 'tool.verb.visual') return t({ en: 'Created a visual', zh: '已创建可视化' });
  if (key === 'tool.verb.cite') return t({ en: 'Checked references', zh: '已核对引用' });
  if (key === 'tool.verb.site') return t({ en: 'Created a site', zh: '已创建站点' });
  if (key === 'tool.verb.schedule') return t({ en: 'Scheduled a task', zh: '已安排任务' });
  if (key === 'tool.verb.connector') return t({ en: 'Used a connected app', zh: '已使用连接应用' });
  return t({ en: 'Used a tool', zh: '已使用工具' });
}

function toolState(
  result: unknown,
  isError: boolean | undefined,
  step: ToolTrace | undefined,
  turn?: { type: string; reason?: string },
): ActivityState {
  if (step?.phase === 'stopped') return 'stopped';
  if (isError || step?.phase === 'failed') return 'error';
  if (result !== undefined || step?.phase === 'done') return 'done';
  if (turn?.type === 'running') return 'running';
  if (turn?.type === 'incomplete') return turn.reason === 'cancelled' ? 'stopped' : 'unreturned';
  return 'unreturned';
}

function displayedToolState(
  name: string,
  args: unknown,
  result: unknown,
  isError: boolean | undefined,
  step: ToolTrace | undefined,
  turn: { type: string; reason?: string } | undefined,
  committed: boolean,
): ActivityState {
  // Older direct figures store their whole result in the arguments. Never promote a draft or override a failed/stopped step.
  const legacy =
    name === 'render_visualization' &&
    turn?.type === 'complete' &&
    result === undefined &&
    visualizationOf(inputOf(args));
  return toolState(committed || legacy ? null : result, isError, step, turn);
}

// Only a later successful search with real source links and the exact same
// arguments proves that an earlier attempt recovered. Keep unrelated failures.
function recoveredSearchCalls(
  content: MessageContent,
  id: string,
  steps: Map<string, ToolTrace>,
  status?: { type: string; reason?: string },
) {
  const resolved = new Set<string>();
  const recovered = new Set<string>();
  if (status?.type === 'running') return recovered;
  for (const part of [...content].reverse()) {
    if (part.type !== 'tool-call' || webActivityKind(part.toolName) !== 'search') continue;
    const args = inputOf(part.args);
    if (!args || typeof args.query !== 'string' || !args.query.trim()) continue;
    const key = JSON.stringify([
      part.toolName,
      Object.entries(args).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    const state = toolState(part.result, part.isError, steps.get(stepKey(id, part.toolCallId)), status);
    if (state === 'done' && searchSources(part.result).length) resolved.add(key);
    else if (state !== 'running' && resolved.has(key)) recovered.add(part.toolCallId);
  }
  return recovered;
}

type WorkRow = {
  key: string;
  kind: 'thought' | 'tool';
  name: string;
  state: ActivityState;
  title: string;
  detail?: string;
  caption?: string;
  thinking?: string;
  execution?: CodeExecution;
  liveCommand?: string;
  result?: Parameters<typeof workRawToolOutput>[0];
  fileId?: unknown;
  filePath?: string;
  visual?: boolean;
  web?: boolean;
  recovered?: boolean;
  sources?: LinkedSource[];
  durationMs?: number;
};

function recordText(record: Record<string, JsonValue> | undefined, ...keys: string[]) {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pdfReadLimitationTitle(name: string, code: string, t: Translate) {
  if (name !== 'read_attachment') return '';
  if (code === 'pdf_page_out_of_range') return t({ en: 'Page not in PDF', zh: 'PDF 中不存在此页' });
  if (code === 'pdf_page_not_parsed') return t({ en: 'PDF page beyond reading limit', zh: 'PDF 页面超出读取范围' });
  if (code === 'pdf_text_unavailable') return t({ en: 'PDF text unavailable', zh: '未能读取 PDF 文本' });
  return '';
}

function completedWorkTitle({
  name,
  input,
  target,
  caption,
  state,
  failureCode,
  t,
}: Readonly<{
  name: string;
  input: Record<string, JsonValue> | undefined;
  target: string;
  caption: string;
  state: ActivityState;
  failureCode: string;
  t: Translate;
}>) {
  if (state === 'stopped') return t({ en: 'Execution stopped', zh: '执行已停止' });
  if (state === 'unreturned') return t({ en: 'No result returned', zh: '未返回结果' });
  if (state === 'error') {
    const limitation = pdfReadLimitationTitle(name, failureCode, t);
    if (limitation) return limitation;
    if (webActivityKind(name)) return t({ en: 'Lookup failed', zh: '检索失败' });
    if (isCodeExecutionTool(name)) return t({ en: 'Code failed', zh: '代码运行失败' });
    return t({ en: 'Tool failed', zh: '工具执行失败' });
  }
  if (caption) return caption;
  if (name === 'render_intelligent_ui') {
    return input?.exercise
      ? t({ en: 'Prepared the exercise', zh: '已准备习题' })
      : t({ en: 'Created interactive view', zh: '已生成交互视图' });
  }
  if (name === 'patch_intelligent_ui') {
    return t({ en: 'Updated interactive view', zh: '已更新交互视图' });
  }
  if (name === 'render_visualization') {
    return input?.template === 'interactive_simulation'
      ? t({ en: 'Prepared simulation', zh: '已准备模拟实验' })
      : t({ en: 'Created visualization', zh: '已创建可视化' });
  }
  if (isCodeExecutionTool(name) || webActivityKind(name)) return pastVerbForTool(name, t);
  if (name === 'start_deep_research' || name === 'image_search' ||
      name === 'notion_search_pages' || name === 'zotero_search') {
    const base = pastVerbForTool(name, t);
    return target ? t({ en: `${base}: ${target}`, zh: `${base}：${target}` }) : base;
  }
  if (name === 'github_list_repos' || name === 'gitee_list_repos') {
    const base = pastVerbForTool(name, t);
    return target ? t({ en: `${base} for ${target}`, zh: `${base}：${target}` }) : base;
  }
  if (name === 'read_attachment') {
    return target ? t({ en: `Read ${target}`, zh: `已读取 ${target}` }) : pastVerbForTool(name, t);
  }
  const verb = toolVerbOf(name).key;
  const base = pastVerbForTool(name, t);
  if (!target) return base;
  if (verb === 'tool.verb.edit') return t({ en: `Edited ${target}`, zh: `已编辑 ${target}` });
  if (verb === 'tool.verb.write') return t({ en: `Created ${target}`, zh: `已创建 ${target}` });
  if (verb === 'tool.verb.read') return t({ en: `Read ${target}`, zh: `已读取 ${target}` });
  return t({ en: `${base} ${target}`, zh: `${base}：${target}` });
}

/** Attach each run to the first part at its Markdown boundary. Later calls
 * update that slot in place. The answer and its figures keep their own slots. */
function useTurnWorkModel() {
  const t = useLanguage();
  const { content, id, status, metadata } = useAuiState((state) => state.message);
  const inlineUiCalls = metadata?.custom?.inlineUiCalls;
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const surfaces = useContext(SurfaceIndexContext);
  const previews = useContext(StreamingSurfaceContext);
  const runtime = useContext(TurnRuntimeContext).get(id);
  return useMemo(() => {
    const groups = new Map<number, WorkRow[]>();
    const recordsById = new Map(records.map((record) => [toolId(record), inputOf(record)]));
    const recovered = recoveredSearchCalls(content, id, steps, status);
    let anchor = 0;
    const append = (row: WorkRow) => {
      const group = groups.get(anchor);
      if (group) group.push(row);
      else groups.set(anchor, [row]);
    };
    for (const [index, part] of content.entries()) {
      if (part.type === 'text') {
        if (part.text.trim()) anchor = index + 1;
        continue;
      }
      if (part.type === 'data' && part.name === 'turn-activity') {
        const data = inputOf(part.data);
        const state =
          data?.phase === 'failed'
            ? 'error'
            : data?.phase === 'stopped'
              ? 'stopped'
              : data?.phase === 'running'
                ? 'running'
                : 'done';
        const thinking = recordText(data, 'text');
        const durationMs = typeof data?.durationMs === 'number' ? data.durationMs : undefined;
        if (!thinking && state === 'done') continue;
        const time = formatDurationMs(durationMs);
        append({
          key: `thought:${part.id ?? index}`,
          kind: 'thought',
          name: '',
          state,
          title:
            state === 'running'
              ? t({ en: 'Thinking', zh: '正在思考' })
              : state === 'stopped'
                ? t({ en: 'Thinking stopped', zh: '思考已停止' })
                : state === 'error'
                  ? t({ en: 'Thinking incomplete', zh: '思考未完成' })
                  : time
                    ? t({ en: `Thought for ${time}`, zh: `已思考 ${time}` })
                    : t({ en: 'Thinking', zh: '思考' }),
          thinking,
          durationMs,
        });
        continue;
      }
      if (part.type !== 'tool-call') continue;
      const name = part.toolName;
      const key = stepKey(id, part.toolCallId);
      // A matched inline fence is part of the answer. Its synthetic replay
      // record positions the widget but never represents a tool invocation.
      if (
        Array.isArray(inlineUiCalls) &&
        inlineUiCalls.includes(part.toolCallId) &&
        surfaces.has(key)
      ) {
        anchor = index + 1;
        continue;
      }
      const timing = steps.get(key);
      const surfaceNodes = surfaces.get(key);
      const committed = Boolean(surfaceNodes?.length) && !previews.has(key);
      const state = displayedToolState(
        name,
        part.args,
        part.result,
        part.isError,
        timing,
        status,
        committed,
      );
      const input = inputOf(part.args);
      // A rich-text render is the answer itself, not a tool step. The inline
      // part path still renders it in place; it just never joins the activity
      // trace (including its streaming, failed or patched states).
      if (RENDER_TOOLS.has(name)) {
        anchor = index + 1;
        continue;
      }
      if (INTERNAL_TOOLS.has(name) && !(name === 'get_ui_contract' && state === 'running'))
        continue;
      const previous = groups.get(anchor)?.at(-1);
      if (
        previous &&
        (groups.get(anchor)?.some((step) => step.kind === 'thought') ||
          (previous.name === 'read_attachment') !== (name === 'read_attachment'))
      ) {
        anchor = index;
      }
      const record = recordsById.get(part.toolCallId);
      const caption = activityCaption(record);
      const failureCode = recordText(record, 'errorCode');
      const web = webActivityKind(name);
      const visual =
        name === 'render_intelligent_ui' ||
        name === 'patch_intelligent_ui' ||
        name === 'render_visualization' ||
        name === 'get_ui_contract';
      const pages =
        state !== 'done' || !web
          ? []
          : web === 'read'
            ? readSources(input, record)
            : searchSources(part.result);
      const target =
        web === 'read'
          ? [...new Set(pages.map((page) => page.host))].join(', ')
          : toolTargetOf(name, input);
      const durationMs =
        typeof record?.durationMs === 'number' ? record.durationMs : timing?.durationMs;
      const nodes = surfaces.get(key) ?? (Array.isArray(input?.nodes) ? input.nodes : []);
      const title =
        state === 'running'
          ? caption ||
            liveActivityTitle({
              tool: part,
              name,
              input,
              nodeTypes: nodes.map((node) => inputOf(node)?.type),
              records,
              t,
            })
          : completedWorkTitle({
              name, input, target, caption, state, failureCode, t,
            });
      const execution =
        isCodeExecutionTool(name) && (state === 'done' || state === 'error')
          ? codeExecution(name, input, part.result)
          : undefined;
      // Expose public failure messages, never diagnostics or rejected URLs.
      let detail =
        state === 'error' && !execution &&
        !pdfReadLimitationTitle(name, failureCode, t)
          ? recordText(record, 'userMessage') : '';
      if (web && (state === 'done' || state === 'running')) {
        detail = target;
        if (web === 'search' && Array.isArray(input?.queries)) {
          detail = input.queries.filter((query) => typeof query === 'string').join(' · ');
        }
      }
      const retried = recovered.has(part.toolCallId);
      append({
        key: `tool:${part.toolCallId}`,
        kind: 'tool',
        name,
        state,
        title: retried ? t({ en: 'Search retried', zh: '已重试搜索' }) : title,
        detail: retried ? '' : detail,
        recovered: retried,
        caption,
        durationMs,
        execution,
        // Only submitted shell commands distinguish concurrent runs. Draft
        // arguments and in-progress interpreter code stay out of the UI.
        liveCommand:
          state === 'running' &&
          record &&
          !record.draft &&
          isCodeExecutionTool(name) &&
          name !== 'code_interpreter'
            ? recordText(input, 'command', 'cmd')
            : undefined,
        visual,
        web: Boolean(web),
        sources: pages,
        filePath:
          name === 'Edit' || name === 'Write'
            ? recordText(input, 'file_path', 'path', 'filePath', 'fileName')
            : undefined,
        fileId: name === 'read_attachment' && state === 'done' ? input?.fileId : undefined,
        // Formatting large connector payloads belongs to the open panel.
        result:
          state === 'done' &&
          part.result != null &&
          !execution &&
          !web &&
          isWorkResultTool(name, part.result)
            ? { callId: part.toolCallId, name, input: part.args, result: part.result, durationMs }
            : undefined,
      });
      // An empty pending call has no inline result to separate two traces.
      // Reserve a new boundary only when there is something rendered there.
      const visibleVisual =
        state === 'running'
          ? Boolean(surfaceNodes?.length) ||
            (typeof input?.drawing === 'string' && Boolean(input.drawing || input.exercise === true))
          : state === 'done' &&
            Boolean(
              surfaceNodes?.length ||
              (name === 'render_visualization' &&
                toolVisualization({
                  nodes: surfaceNodes,
                  isError: false,
                  visualTool: true,
                  toolRecords: records,
                  toolCallId: part.toolCallId,
                  toolName: name,
                  input,
                })),
            );
      if (
        (visual && visibleVisual) ||
        (name === 'image_search' && state === 'done') ||
        (name === 'create_site' && state === 'done' && siteArtifact(part.result))
      ) {
        anchor = index + 1;
      }
    }
    const hasProse = content.some((part) => part.type === 'text' && part.text.trim());
    return {
      groups,
      running: status?.type === 'running',
      hasProse,
      durationMs: groups.size === 1 ? runtime?.durationMs : undefined,
    };
  }, [content, id, inlineUiCalls, previews, records, runtime, status, steps, surfaces, t]);
}

type MessageContent = ThreadMessage['content'];
type ToolCallPart = Extract<MessageContent[number], { type: 'tool-call' }>;

function intelligentUiTitle(
  input: Record<string, JsonValue> | undefined,
  nodeTypes: unknown[],
  t: Translate,
): string | undefined {
  if (
    input?.drawing ||
    (Array.isArray(input?.nodes) &&
      input.nodes.some((node) => inputOf(node)?.template === 'svg_illustration'))
  ) {
    return t({ en: 'Drawing the diagram', zh: '正在绘制示意图' });
  }
  if (input?.exercise) return t({ en: 'Preparing exercise', zh: '正在准备习题' });
  if (nodeTypes.includes('demonstration') || nodeTypes.includes('physics')) {
    return t({ en: 'Preparing simulation', zh: '正在准备模拟实验' });
  }
  if (nodeTypes.includes('chart')) return t({ en: 'Drawing the chart', zh: '正在绘制图表' });
  return undefined;
}

function visualizationTitle(
  input: Record<string, JsonValue> | undefined,
  t: Translate,
): string | undefined {
  const renderer = visualizationRendererKind(input?.template);
  if (renderer === 'echarts' || renderer === 'plotly') {
    return t({ en: 'Drawing the chart', zh: '正在绘制图表' });
  }
  if (renderer === 'mermaid' || input?.template === 'svg_illustration') {
    return t({ en: 'Drawing the diagram', zh: '正在绘制示意图' });
  }
  if (input?.template === 'interactive_simulation') {
    return t({ en: 'Preparing simulation', zh: '正在准备模拟实验' });
  }
  if (renderer === 'three') return t({ en: 'Building the 3D scene', zh: '正在构建三维场景' });
  return undefined;
}

function codeProgressTitle(
  progress: Record<string, JsonValue> | undefined,
  t: Translate,
): string | undefined {
  if (progress?.phase === 'queued') {
    return t({ en: 'Preparing to run code', zh: '正在准备运行环境' });
  }
  if (progress?.phase === 'completed') {
    return t({ en: 'Collecting results', zh: '正在整理计算结果' });
  }
  return undefined;
}

function liveActivityTitle({
  tool,
  name,
  input,
  nodeTypes,
  records,
  t,
}: Readonly<{
  tool: ToolCallPart | undefined;
  name: string;
  input: Record<string, JsonValue> | undefined;
  nodeTypes: unknown[];
  records: unknown[] | undefined;
  t: Translate;
}>): string {
  const label = Object.hasOwn(RUNNING_TITLES, name)
    ? RUNNING_TITLES[name as keyof typeof RUNNING_TITLES]
    : undefined;
  let title: string;
  if (!tool) title = t({ en: 'Thinking', zh: '正在思考' });
  else if (label) title = t(label);
  else title = t({ en: 'Working', zh: '正在处理' });
  if (name === 'render_intelligent_ui') {
    title = intelligentUiTitle(input, nodeTypes, t) ?? title;
  } else if (name === 'render_visualization') {
    title = visualizationTitle(input, t) ?? title;
  } else if (name === 'code_interpreter') {
    const progress = inputOf(records?.find((record) => toolId(record) === tool?.toolCallId));
    title = codeProgressTitle(progress, t) ?? title;
  } else if (isCodeExecutionTool(name)) {
    title = t({ en: 'Running a command', zh: '正在执行命令' });
  } else if (name === 'web_fetch') {
    const count = Array.isArray(input?.urls) ? input.urls.length : 1;
    title =
      count > 1
        ? t({ en: `Reading ${count} pages`, zh: `正在阅读 ${count} 个网页` })
        : t({ en: 'Reading a page', zh: '正在阅读网页' });
  }
  return title;
}

/* Links in tool-authored prose open externally: following one inside the
   conversation tab would discard the workspace the evidence belongs to. */
const workProseComponents: Components = {
  a: function WorkProseLink({ children, href, title }) {
    const external = typeof href === 'string' && /^https?:\/\//i.test(href);
    return (
      <a
        href={href}
        title={title}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {children}
      </a>
    );
  },
};

/* Tool text output is model-facing prose, so it renders through the same
   markdown/KaTeX pipeline as the answer — formulas, tables and lists read as
   document content instead of raw source. Machine-shaped JSON keeps the
   quiet surface of a prose code fence. */
function WorkSnippetCard({
  language,
  text,
}: Readonly<{ language: 'plaintext' | 'json'; text: string }>) {
  if (language === 'plaintext') {
    return (
      <div className={activityStyles.workProse} tabIndex={0} dir="auto">
        <Suspense fallback={<pre className={activityStyles.consoleText}>{text}</pre>}>
          <ThinkingBlock text={text} components={workProseComponents} />
        </Suspense>
      </div>
    );
  }
  return (
    <div className={activityStyles.workCode} data-language={language}>
      <div className={activityStyles.workCodeBody} tabIndex={0}>
        <Suspense fallback={<code>{text}</code>}>
          <HighlightedWorkCode language={language} code={text} />
        </Suspense>
      </div>
    </div>
  );
}

function WorkAnnotation({ text }: Readonly<{ text?: string }>) {
  if (!text) return null;
  return (
    <p className={activityStyles.workAnnotation} dir="auto">
      {text}
    </p>
  );
}

function WorkAudioBlock({ src }: Readonly<{ src: string }>) {
  const t = useLanguage();
  const [failed, setFailed] = useState(false);
  if (failed) return <>{t({ en: 'Audio unavailable', zh: '音频不可用' })}</>;
  return (
    <audio
      className={activityStyles.workResultAudio}
      src={src}
      controls
      preload="metadata"
      onError={() => setFailed(true)}
    />
  );
}

function WorkOutputBlockView({ block }: Readonly<{ block: WorkOutputBlock }>) {
  const t = useLanguage();
  if (block.type === 'empty') {
    return (
      <p className={activityStyles.workEmptyResult}>
        {t({ en: 'Tool returned no content', zh: '工具没有返回内容' })}
      </p>
    );
  }
  if (block.type === 'snippet') {
    return <WorkSnippetCard language={block.language} text={block.text} />;
  }
  if (block.type === 'image') {
    return (
      <>
        <img
          className={activityStyles.workResultImage}
          src={block.src}
          alt={t({ en: block.alt, zh: '工具返回的图片' })}
        />
        <WorkAnnotation text={block.annotations} />
      </>
    );
  }
  if (block.type === 'audio') {
    return (
      <>
        <WorkAudioBlock src={block.src} />
        <WorkAnnotation text={block.annotations} />
      </>
    );
  }
  if (block.type === 'resource-link') {
    return (
      <>
        <div className={activityStyles.workResourceLink} dir="auto">
          {t({ en: `Read ${block.label}`, zh: `读取 ${block.label}` })}
        </div>
        <WorkAnnotation text={block.annotations} />
      </>
    );
  }
  return (
    <>
      {(block.uri || block.mimeType) && (
        <dl className={activityStyles.workResourceMeta}>
          {block.uri && (
            <div className={activityStyles.workResourceMetaRow}>
              <dt>URI</dt>
              <dd>{block.uri}</dd>
            </div>
          )}
          {block.mimeType && (
            <div className={activityStyles.workResourceMetaRow}>
              <dt>{t({ en: 'MIME type', zh: 'MIME 类型' })}</dt>
              <dd>{block.mimeType}</dd>
            </div>
          )}
        </dl>
      )}
      <WorkAnnotation text={block.annotations} />
      {block.text && (
        <WorkSnippetCard language="plaintext" text={block.text} />
      )}
    </>
  );
}

function WorkImageDetail({
  viewed,
}: Readonly<{ viewed: ReturnType<typeof useViewedImages>[number] }>) {
  const t = useLanguage();
  const [broken, setBroken] = useState(false);
  const { image, open } = viewed;
  return (
    <button
      type="button"
      className={activityStyles.thumbnail}
      aria-label={t({ en: 'Preview ' + image.name, zh: '预览 ' + image.name })}
      onClick={(event) => open(event.currentTarget)}
    >
      {broken ? (
        image.name
      ) : (
        <img src={image.src} alt={image.name} loading="lazy" onError={() => setBroken(true)} />
      )}
    </button>
  );
}

/** Up to three site marks, one per host — the compact strip the reference
 *  client appends to finished search rows. */
function SiteStack({ sources }: Readonly<{ sources: LinkedSource[] }>) {
  useFaviconVersion();
  const sites = new Map<string, LinkedSource>();
  for (const page of sources) {
    if (!sites.has(page.host)) sites.set(page.host, page);
    if (sites.size === 3) break;
  }
  const marks = [...sites.values()].filter((site) => faviconOutcome(site.favicon) !== 'failed');
  if (!marks.length) return null;
  return (
    <span className={activityStyles.sites} aria-hidden>
      {marks.map((site) => (
        <SiteMark source={site} key={site.host} />
      ))}
    </span>
  );
}

function ConnectorOutput({ call }: Readonly<{ call: NonNullable<WorkRow['result']> }>) {
  const t = useLanguage();
  const [rawOpen, setRawOpen] = useState(false);
  const rawTriggerRef = useRef<HTMLButtonElement>(null);
  const detail = useMemo(() => workOutputDetail(call.result), [call.result]);
  const raw = useMemo(() => (rawOpen ? workRawToolOutput(call) : ''), [call, rawOpen]);
  if (!detail) return null;
  const label = t({ en: 'Show raw tool call output', zh: '显示原始工具输出' });
  const name = workInvocationLabel(call.name);
  return (
    <>
      <div className={activityStyles.workResultBlocks}>
        {detail.blocks.map((block, index) => (
          <WorkOutputBlockView block={block} key={index} />
        ))}
      </div>
      <button
        ref={rawTriggerRef}
        type="button"
        className={activityStyles.workRawTrigger}
        aria-haspopup="dialog"
        aria-expanded={rawOpen}
        aria-label={label}
        onClick={() => setRawOpen(true)}
      >
        <RawOutputIcon size={13} aria-hidden />
        {t({ en: 'Raw output', zh: '原始输出' })}
      </button>
      <Modal
        opened={rawOpen}
        onClose={() => {
          setRawOpen(false);
          rawTriggerRef.current?.focus({ preventScroll: true });
        }}
        title={t({ en: `Raw ${name} tool call output`, zh: `${name} 工具的原始输出` })}
        size={600}
        classNames={{
          content: activityStyles.workRawDialog,
          title: activityStyles.workRawDialogTitle,
          body: activityStyles.workRawDialogBody,
          close: activityStyles.workRawDialogClose,
        }}
      >
        <div className={`${activityStyles.executionCode} ${activityStyles.workRawCode}`}>
          <Suspense
            fallback={
              <pre className={activityStyles.consoleText} tabIndex={0}>
                {raw}
              </pre>
            }
          >
            <RawOutputCodeBlock
              language={workJsonLanguage(raw)}
              label="json"
              code={raw}
              showRun={false}
              autoFocusCopy
            />
          </Suspense>
        </div>
      </Modal>
    </>
  );
}

function WorkIcon({ row }: Readonly<{ row: WorkRow }>) {
  const mark = toolMark(row.name);
  if (row.state === 'error' && !row.recovered) return <AlertIcon size={16} />;
  if (row.kind === 'thought') return <BulbIcon size={16} />;
  if (mark)
    return (
      <img
        className={styles.toolMark}
        data-mono={toolMarkIsMono(row.name) || undefined}
        src={mark}
        alt=""
        width={16}
        height={16}
      />
    );
  const { Glyph } = glyphForTool(row.name, Boolean(row.web), Boolean(row.visual));
  return <Glyph size={16} />;
}

function ThinkingBody({ text, live }: Readonly<{ text: string; live: boolean }>) {
  const t = useLanguage();
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [edges, setEdges] = useState('');

  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box || !content.current) return;
    const measure = () => {
      const above = box.scrollTop > 1;
      const below = box.scrollHeight - box.clientHeight - box.scrollTop > 1;
      setEdges(above ? (below ? 'both' : 'top') : below ? 'bottom' : '');
      return !below;
    };
    let lastTop = box.scrollTop;
    const onScroll = () => {
      // A queued scroll event can arrive after the next token grew the box.
      // Only an actual move up should turn following off.
      if (measure()) follow.current = true;
      else if (box.scrollTop < lastTop) follow.current = false;
      lastTop = box.scrollTop;
    };
    // Markdown, math and line wrapping can change height after the text arrives.
    const observer = new ResizeObserver(() => {
      if (live && follow.current && box.scrollTop >= lastTop) {
        box.scrollTop = box.scrollHeight;
        lastTop = box.scrollTop;
      }
      measure();
    });
    observer.observe(box);
    observer.observe(content.current);
    box.addEventListener('scroll', onScroll);
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', onScroll);
    };
  }, [live]);

  return (
    <div
      ref={viewport}
      className={activityStyles.thinkingBody}
      data-fade={edges || undefined}
      role={edges ? 'region' : undefined}
      aria-label={edges ? t({ en: 'Thinking details', zh: '思考内容' }) : undefined}
      tabIndex={edges ? 0 : undefined}
      dir="auto"
    >
      <div ref={content}>
        <Suspense fallback={null}>
          <ThinkingBlock text={text} />
        </Suspense>
      </div>
    </div>
  );
}

function workPanel(row: WorkRow, viewed?: ReturnType<typeof useViewedImages>[number]) {
  if (row.thinking) return <ThinkingBody text={row.thinking} live={row.state === 'running'} />;
  if (row.execution) return <ExecutionPanel execution={row.execution} />;
  if (viewed) return <WorkImageDetail viewed={viewed} />;
  if (row.result) return <ConnectorOutput call={row.result} />;
  if (row.sources?.length) return <SourceBrowser pages={row.sources} />;
  return null;
}

/** Group only like actions. Counts describe actual calls, never search hits or
 * a parsed command string. Multiple edits of one file count once. */
function batchHeading(tools: WorkRow[], t: Translate) {
  if (
    tools.length < 2 ||
    tools.some((row) => row.state === 'stopped' || row.state === 'unreturned')
  )
    return;
  const count = tools.length;
  const live = tools.some((row) => row.state === 'running');
  if (tools.every((row) => row.name === 'web_search')) {
    return {
      Icon: ActivitySearchIcon,
      title: live
        ? t({ en: `Searching the web (${count})`, zh: `正在搜索网页（第 ${count} 次）` })
        : t({ en: `Searched the web ${count} times`, zh: `已搜索网页 ${count} 次` }),
    };
  }
  if (tools.every((row) => row.name === 'web_fetch' && row.state === 'done')) {
    const pages = new Set(tools.flatMap((row) => row.sources?.map((source) => source.url) ?? []));
    if (pages.size > 1)
      return {
        Icon: GlobeIcon,
        title: t({ en: `Read ${pages.size} pages`, zh: `已阅读 ${pages.size} 个网页` }),
      };
  }
  const files = new Set<string>();
  let commands = 0;
  for (const row of tools) {
    if (isCodeExecutionTool(row.name)) commands++;
    else if (row.filePath && row.state === 'done') files.add(row.filePath);
    else return;
  }
  const edits = files.size
    ? t({
        en: `Edited ${files.size} ${files.size === 1 ? 'file' : 'files'}`,
        zh: `已编辑 ${files.size} 个文件`,
      })
    : '';
  const unit = commands === 1 ? 'command' : 'commands';
  const runs = live
    ? t({ en: `Running ${commands} ${unit}`, zh: `正在执行 ${commands} 条命令` })
    : t({ en: `Ran ${commands} ${unit}`, zh: `已运行 ${commands} 条命令` });
  return {
    Icon: edits ? PencilIcon : ActivityTerminalIcon,
    title: [edits, commands ? runs : ''].filter(Boolean).join(t({ en: ' · ', zh: '，' })),
  };
}

function WorkActivityRow({ row, preview }: Readonly<{ row: WorkRow; preview: boolean }>) {
  const t = useLanguage();
  const [viewed] = useViewedImages([row.fileId]);
  const panel = workPanel(row, viewed);
  const command =
    preview &&
    !row.caption &&
    (row.liveCommand ?? row.execution?.code)?.trim().split(/\r?\n/, 1)[0];
  const time = formatDurationMs(row.durationMs);
  const action =
    row.state === 'running'
      ? t({ en: 'Running', zh: '正在执行' })
      : row.state === 'error'
        ? t({ en: 'Command failed', zh: '命令执行失败' })
        : time
          ? t({ en: `Ran in ${time}`, zh: `已在 ${time} 内运行` })
          : t({ en: 'Ran', zh: '已运行' });
  const title = command ? (
    <span className={activityStyles.commandPreview}>
      {action} <bdi dir="ltr">{command.slice(0, 240)}</bdi>
    </span>
  ) : (
    <span className={activityStyles.runStepTitle}>
      <bdi>{row.title}</bdi>
      {row.state === 'done' && !!row.sources?.length && <SiteStack sources={row.sources} />}
      {!!row.durationMs && (
        <span className={activityStyles.runStepMeta}>{formatDurationMs(row.durationMs)}</span>
      )}
    </span>
  );
  return (
    <li className={activityStyles.runStep} data-state={row.recovered ? 'recovered' : row.state}>
      <span className={activityStyles.runStepIcon} aria-hidden>
        <WorkIcon row={row} />
      </span>
      <div className={activityStyles.runStepText}>
        {panel ? (
          <WorkDisclosure nested heading={title} defaultOpen={row.state === 'running'}>
            {panel}
          </WorkDisclosure>
        ) : (
          title
        )}
        {row.detail && (
          <div className={activityStyles.runStepTarget} dir="auto">
            {row.detail}
          </div>
        )}
      </div>
    </li>
  );
}

function TurnWork({
  rows,
  durationMs,
  hasProse,
  running,
}: Readonly<{
  rows: WorkRow[];
  durationMs?: number;
  hasProse: boolean;
  running: boolean;
}>) {
  const t = useLanguage();
  const tools = rows.filter((row) => row.kind === 'tool');
  const thoughts = rows.filter((row) => row.kind === 'thought');
  const liveThinking = thoughts.some((row) => row.state === 'running');
  const active = [...rows].reverse().find((row) => row.state === 'running');
  const single = tools.length === 1 && !thoughts.length ? tools[0] : undefined;
  // Don't hide earlier thumbnails as the next read starts. Only a
  // completed read of an upload in this conversation may add a preview.
  const settled = tools.filter((row) => row.state !== 'running');
  const imageIds = settled.map((row) => row.fileId);
  const images = useViewedImages(imageIds);
  const gallery =
    images.length > 0 &&
    images.length === new Set(imageIds).size &&
    !thoughts.length &&
    tools.every((row) => row.name === 'read_attachment');
  const viewed = single ? images[0] : undefined;
  const lead = active ?? single ?? rows[0]!;
  const recordedTime = sumDurations(rows.map((row) => row.durationMs));
  // Parallel calls can overlap. Never report more than the turn's elapsed time.
  const time = formatDurationMs(
    durationMs && recordedTime != null
      ? Math.min(durationMs, recordedTime)
      : (recordedTime ?? (tools.length ? durationMs : undefined)),
  );
  const sites = new Set(tools.flatMap((row) => row.sources?.map((page) => page.host) ?? []));
  const siteCount = sites.size
    ? t({
        en: `${sites.size} ${sites.size === 1 ? 'site' : 'sites'}`,
        zh: `${sites.size} 个网站`,
      })
    : '';
  const thoughtOnly = tools.length === 0;
  const failed = tools.length > 0 && tools.every((row) => row.state === 'error' && !row.recovered);
  const caption = tools.find((row) => row.state === 'done' && row.caption)?.caption;
  const batch = batchHeading(tools, t);
  let title: string;
  if (batch && !failed && active?.kind !== 'thought') title = batch.title;
  else if (active) title = active.title;
  else if (gallery)
    title = t({
      en: `Viewed ${images.length} ${images.length === 1 ? 'image' : 'images'}`,
      zh: `已查看 ${images.length} 张图像`,
    });
  else if (thoughtOnly) title = lead.title;
  else if (failed) title = tools[0]!.title;
  else if (single) title = single.title;
  else if (caption) title = caption;
  else if (thoughts.length) title = t({ en: 'Finished analysis', zh: '已完成分析' });
  else title = t({ en: `Used ${tools.length} tools`, zh: `使用了 ${tools.length} 个工具` });

  const failures = tools.filter((row) => row.state === 'error' && !row.recovered).length;
  const detail =
    active || thoughtOnly
      ? ''
      : failures && !failed
        ? t({ en: `${failures} failed`, zh: `${failures} 次失败` })
        : batch || gallery
          ? ''
          : [siteCount, time].filter(Boolean).join(' · ');
  const visible = rows.filter((row) => row.kind === 'tool' || row.thinking || row.state !== 'done');
  const mixed = tools.length > 1 && !active && !caption;
  const panel = single && workPanel(single, viewed);
  const thinkingText = thoughts
    .map((row) => row.thinking)
    .filter(Boolean)
    .join('\n\n');
  const content = gallery ? (
    <div className={activityStyles.thumbnails}>
      {images.map((item) => (
        <WorkImageDetail key={item.image.key} viewed={item} />
      ))}
    </div>
  ) : single ? (
    panel || single.detail ? (
      <div className={activityStyles.singleDetail}>
        {single.detail && (
          <div className={activityStyles.runStepTarget} dir="auto">
            {single.detail}
          </div>
        )}
        {panel}
      </div>
    ) : null
  ) : thoughtOnly ? (
    thinkingText ? (
      <ThinkingBody text={thinkingText} live={liveThinking} />
    ) : null
  ) : visible.length > 1 ? (
    <ol className={activityStyles.runContent}>
      {visible.map((row) => (
        <WorkActivityRow key={row.key} row={row} preview={!!batch} />
      ))}
    </ol>
  ) : null;
  return (
    <ToolRunTrace
      title={title}
      detail={detail}
      liveId={active?.key}
      thought={thoughtOnly}
      defaultOpen={Boolean(
        gallery || liveThinking || (!running && !hasProse && single?.execution),
      )}
      icon={
        thoughtOnly ? (
          <span className={activityStyles.runIcon} aria-hidden>
            <BulbIcon size={16} />
          </span>
        ) : (
          <span className={activityStyles.runIcon} aria-hidden>
            {gallery ? (
              <PhotosIcon size={16} />
            ) : batch && !failed ? (
              <batch.Icon size={16} />
            ) : mixed ? (
              <StackIcon size={16} />
            ) : (
              <WorkIcon row={lead} />
            )}
          </span>
        )
      }
    >
      {content}
    </ToolRunTrace>
  );
}

const surfaceSources = new WeakMap<unknown[], string>();
function surfaceSource(nodes: unknown[]) {
  const cached = surfaceSources.get(nodes);
  if (cached) return cached;
  const source = JSON.stringify({ version: 1, nodes });
  surfaceSources.set(nodes, source);
  return source;
}

// Only local controls are interactive before the tool succeeds.
const localPreviewTypes = new Set([
  'ui-program',
  'panel',
  'stack',
  'grid',
  'text',
  'metric',
  'badge',
  'progress',
  'divider',
  'slider',
  'toggle',
  'choice',
]);
function localPreviewNode(value: unknown) {
  const node = inputOf(value);
  if (node?.type === 'image-gallery') {
    return (
      typeof node.photoQuery === 'string' &&
      Array.isArray(node.images) &&
      node.images.every((image: unknown) => {
        const src = inputOf(image)?.src;
        return typeof src === 'string' && src.startsWith('/api/v2/intelligent-ui/image?');
      })
    );
  }
  // Point lists render only native bars/lines. The plot itself stays
  // inert until commit, without freezing the local controls driving it.
  if (node?.type === 'chart')
    return (
      (node.kind === 'line' || node.kind === 'bar') &&
      Array.isArray(node.points) &&
      !node.payload &&
      !node.template
    );
  if (node?.type !== 'button') {
    return typeof node?.type === 'string' && localPreviewTypes.has(node.type);
  }
  const action = inputOf(node.action);
  // The read-only preview omits conversation actions from the DOM.
  return (
    action?.type === 'set' ||
    action?.type === 'increment' ||
    action?.type === 'prompt' ||
    action?.type === 'follow_up'
  );
}

function nodesHaveChart(nodes: unknown[]) {
  return nodes.some((node) => {
    const type = inputOf(node)?.type;
    return (
      type === 'visualization' || type === 'chart' || type === 'demonstration' || type === 'physics'
    );
  });
}

function ToolVisualDetails({
  preview,
  nodes,
  toolRecords,
  visualization,
  t,
}: Readonly<{
  preview: boolean;
  nodes: unknown[] | undefined;
  toolRecords: unknown[];
  visualization: NonNullable<ReturnType<typeof visualizationOf>> | null;
  t: Translate;
}>) {
  return (
    <>
      {nodes && (
        <Suspense
          fallback={
            <ToolCardSkeleton
              chart={nodesHaveChart(nodes)}
              label={t({ en: 'Rendering component…', zh: '正在渲染组件…' })}
            />
          }
        >
          <Surface source={surfaceSource(nodes)} tools={toolRecords} preview={preview} />
        </Suspense>
      )}
      {visualization && (
        <Suspense
          fallback={
            <ToolCardSkeleton chart label={t({ en: 'Rendering chart…', zh: '正在渲染图表…' })} />
          }
        >
          <Visualization {...visualization} showTitle />
        </Suspense>
      )}
    </>
  );
}

function ToolRow(props: Readonly<ToolCallMessagePartProps>) {
  // The trace is separate from the persistent result at this offset.
  if (isCodeExecutionTool(props.toolName)) return null;
  return <ToolResult {...props} />;
}

function codeExecution(
  name: string,
  input: Record<string, JsonValue> | undefined,
  result: unknown,
): CodeExecution | undefined {
  const code = typeof input?.code === 'string' ? input.code : recordText(input, 'command', 'cmd');
  const language =
    typeof input?.language === 'string' && input.language.trim()
      ? input.language.trim()
      : name === 'code_interpreter'
        ? 'python'
        : 'bash';
  const record = inputOf(result);
  const output = typeof result === 'string' ? result : record?.text;
  const text = typeof output === 'string' ? output : '';
  const error = typeof record?.message === 'string' ? record.message : '';
  const outputItems = normalizeExecutionOutputItems(record?.outputItems);
  return code || text || error || outputItems.length
    ? { language, code, text, error, output: outputItems }
    : undefined;
}

function PendingDrawing({
  input,
  label,
}: Readonly<{ input: Record<string, JsonValue> | undefined; label?: string }>) {
  const drawing = input?.drawing;
  const pending = <PendingFigure exercise={input?.exercise === true} />;
  if (typeof drawing !== 'string') {
    return label ? <FigureStatus>{label}</FigureStatus> : null;
  }
  if (!drawing) return input?.exercise === true ? pending : label ? <FigureStatus>{label}</FigureStatus> : null;
  return (
    <Suspense fallback={pending}>
      <Visualization template="svg_illustration" title="" payload={{ source: drawing }} streaming />
    </Suspense>
  );
}

function VisualToolResult({
  locked,
  nodes,
  toolRecords,
  visualization,
  readOnly,
  streamingSurface,
  t,
}: Readonly<{
  locked: boolean;
  nodes: unknown[] | undefined;
  toolRecords: unknown[];
  visualization: NonNullable<ReturnType<typeof visualizationOf>> | null;
  readOnly: boolean;
  streamingSurface: boolean;
  t: Translate;
}>) {
  return (
    <div className={styles.inlineResult} inert={locked} aria-busy={locked || undefined}>
      <TranscriptReadOnlyContext.Provider value={readOnly || streamingSurface}>
        <ToolVisualDetails
          preview={streamingSurface}
          nodes={nodes}
          toolRecords={toolRecords}
          visualization={streamingSurface ? null : visualization}
          t={t}
        />
      </TranscriptReadOnlyContext.Provider>
    </div>
  );
}

function ToolResultBody({
  toolName,
  input,
  t,
  readOnly,
  streamingSurface,
  showPendingDrawing,
  showVisual,
  locked,
  nodes,
  visualization,
  toolRecords,
  site,
  state,
}: Readonly<{
  toolName: string;
  input: Record<string, JsonValue> | undefined;
  t: Translate;
  readOnly: boolean;
  streamingSurface: boolean;
  showPendingDrawing: boolean;
  showVisual: boolean;
  locked: boolean;
  nodes: unknown[] | undefined;
  visualization: NonNullable<ReturnType<typeof visualizationOf>> | null;
  toolRecords: unknown[];
  site: ReturnType<typeof siteArtifact>;
  state: ActivityState;
}>): ReactNode {
  if (toolName === 'image_search' && state === 'done' && !nodes?.length) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'No images to display.', zh: '没有可展示的图片。' })}
      </Typography.Paragraph>
    );
  }
  if (site) return <SiteResult site={site} />;
  if (showPendingDrawing) {
    return (
      <PendingDrawing
        input={input}
        label={
          toolName === 'render_visualization'
            ? t({ en: 'Drawing the figure', zh: '正在绘制图形' })
            : t({ en: 'Creating interactive view', zh: '正在生成交互视图' })
        }
      />
    );
  }
  if (showVisual) {
    return (
      <VisualToolResult
        locked={locked}
        nodes={nodes}
        toolRecords={toolRecords}
        visualization={visualization}
        readOnly={readOnly}
        streamingSurface={streamingSurface}
        t={t}
      />
    );
  }
  return null;
}

function ToolResult({
  toolName,
  toolCallId,
  args,
  result,
  isError,
}: Readonly<ToolCallMessagePartProps>) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const { id, status } = useAuiState((state) => state.message);
  const key = stepKey(id, toolCallId);
  const nodes = useContext(SurfaceIndexContext).get(key);
  const readOnly = useContext(TranscriptReadOnlyContext);
  const ownsConversation = Boolean(useContext(MessageActionsContext));
  const streamingSurface = useContext(StreamingSurfaceContext).has(key);
  const timing = useContext(ToolTraceContext).get(key);
  const toolRecords = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const input = inputOf(args);
  const imageSearch = toolName === 'image_search';
  const visualTool =
    imageSearch || toolName === 'render_visualization' || toolName === 'render_intelligent_ui';
  const committedSurface = visualTool && !streamingSurface && Boolean(nodes?.length);
  const state = displayedToolState(
    toolName,
    args,
    result,
    isError,
    timing,
    status,
    committedSurface,
  );
  const running = state === 'running';
  const researchStart = toolName === 'start_deep_research';
  useEffect(() => {
    if (!researchStart || state !== 'done') return;
    const options = useChatOptions.getState();
    if (isResearchDirective(options.directive)) options.setDirective(null);
    void queryClient.invalidateQueries({ queryKey: ['research-jobs'] });
  }, [queryClient, researchStart, state, toolCallId]);
  const interrupted = state === 'error' || state === 'stopped' || state === 'unreturned';
  const visualization = toolVisualization({
    nodes,
    isError: interrupted,
    visualTool,
    toolRecords,
    toolCallId,
    toolName,
    input,
  });
  const site =
    ownsConversation && toolName === 'create_site' && state === 'done'
      ? siteArtifact(result)
      : null;
  const showPendingDrawing = !streamingSurface && running && visualTool;
  const showVisual =
    visualTool &&
    !interrupted &&
    (streamingSurface
      ? Boolean(nodes?.length)
      : state === 'done' && Boolean(visualization || nodes?.length));
  const locked = streamingSurface && !nodes?.every(localPreviewNode);
  return (
    <ToolResultBody
      toolName={toolName}
      input={input}
      t={t}
      readOnly={readOnly}
      streamingSurface={streamingSurface}
      showPendingDrawing={showPendingDrawing}
      showVisual={showVisual}
      locked={locked}
      nodes={nodes}
      visualization={visualization}
      toolRecords={toolRecords}
      site={site}
      state={state}
    />
  );
}

const parts = {
  Text: MarkdownPart,
  tools: { Fallback: ToolRow },
};

type MessageRating = 'up' | 'down' | 'none';

// The browser has one speech queue. Transfer ownership explicitly: engines need
// not fire onend for a cancelled utterance, and an old row must not stop the new one.
let activeReading: { utterance: SpeechSynthesisUtterance; settle: () => void } | null = null;

function useReadAloud(text: string) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  const [playing, setPlaying] = useState(false);
  const ownUtterance = useRef<SpeechSynthesisUtterance | null>(null);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  useEffect(
    () => () => {
      if (activeReading?.utterance === ownUtterance.current) {
        activeReading = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  const toggle = () => {
    if (activeReading) {
      const stopOnly = activeReading.utterance === ownUtterance.current;
      activeReading.settle();
      window.speechSynthesis.cancel();
      if (stopOnly) return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'zh' ? 'zh-CN' : 'en-US';
    const settle = () => {
      if (activeReading?.utterance !== utterance) return;
      activeReading = null;
      ownUtterance.current = null;
      setPlaying(false);
    };
    utterance.onend = settle;
    utterance.onerror = (event) => {
      if (activeReading?.utterance !== utterance) return;
      settle();
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      toast({
        tone: 'error',
        message: t({
          en: 'Read aloud is unavailable. Check your device speech settings and try again.',
          zh: '暂时无法朗读，请检查设备语音设置后重试。',
        }),
      });
    };
    activeReading = { utterance, settle };
    ownUtterance.current = utterance;
    setPlaying(true);
    window.speechSynthesis.speak(utterance);
  };
  const label = playing
    ? t({ en: 'Stop reading', zh: '停止朗读' })
    : t({ en: 'Read aloud', zh: '朗读' });
  return { available: supported && Boolean(text.trim()), playing, toggle, label };
}

function useMessageRating(id: string, save: MessageActionHandlers['saveFeedback']) {
  const persisted = useAuiState((state) => state.message.metadata.custom?.feedback);
  const current: MessageRating = persisted === 'up' || persisted === 'down' ? persisted : 'none';
  const [pending, setPending] = useState<MessageRating | null>(null);
  const [failed, setFailed] = useState(false);
  const inflight = useRef(false);
  const vote = async (input: 'up' | 'down') => {
    if (!save || inflight.current) return;
    const next = current === input ? 'none' : input;
    inflight.current = true;
    setFailed(false);
    setPending(next);
    try {
      await save(id, next);
    } catch {
      setFailed(true);
    } finally {
      inflight.current = false;
      setPending(null);
    }
  };
  return { accepted: pending ?? current, pending: pending !== null, failed, vote };
}

function TurnRecovery({ readOnly }: Readonly<{ readOnly?: boolean }>) {
  const t = useLanguage();
  const reason = useAuiState((state) =>
    state.message.status?.type === 'incomplete' ? state.message.status.reason : null,
  );
  const failure = useAuiState((state) => state.message.metadata.custom?.failure);
  const retryUnsafe = useAuiState((state) => state.message.metadata.custom?.retryUnsafe === true);
  if (reason !== 'error' && reason !== 'cancelled') return null;
  const failed = reason === 'error';
  let notice = t({ en: 'Stopped generating', zh: '已停止生成' });
  if (failed) {
    notice =
      !retryUnsafe && typeof failure === 'string' && failure
        ? failure
        : t({ en: 'The response did not finish.', zh: '未能完成回复。' });
  }
  return (
    <div className={styles.turnRecovery}>
      <Marker tone={failed ? 'error' : 'status'}>
        <MarkerContent>{notice}</MarkerContent>
      </Marker>
      {!readOnly && retryUnsafe && (
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'An action may have completed. Check the result before trying again.',
            zh: '操作可能已生效，请确认结果后再试。',
          })}
        </Typography.Paragraph>
      )}
      {!readOnly && !retryUnsafe && (
        <ActionBarPrimitive.Reload asChild>
          <HeroButton variant="secondary" size="sm" className={styles.turnRetry}>
            {t({ en: 'Try again', zh: '重试' })}
          </HeroButton>
        </ActionBarPrimitive.Reload>
      )}
    </div>
  );
}

const FreshMessagesContext = createContext<ReadonlySet<string>>(new Set());

// The edit composer replaces the whole message, including its focus target.
type EditOrigin = { id: string; top: number; fromMenu: boolean };
const EditOriginContext = createContext<{
  origin: RefObject<EditOrigin | null>;
  viewport?: RefObject<HTMLDivElement | null>;
} | null>(null);

function MessageMoreMenu({
  id,
  assistant,
  timeLabel,
  date,
  canRegenerate,
  retry,
  actions,
  reExplainLabel,
  branchLabel,
  deleteLabel,
  hasResponseSources,
  hasRevisionActions,
  onOpen,
  t,
}: Readonly<{
  id: string;
  assistant: boolean;
  timeLabel: string;
  date: Date | undefined;
  canRegenerate: boolean;
  retry: string;
  actions: MessageActionHandlers | null | undefined;
  reExplainLabel: string;
  branchLabel: string;
  deleteLabel: string;
  hasResponseSources: boolean;
  hasRevisionActions: boolean;
  onOpen: () => void;
  t: Translate;
}>) {
  const more = t({ en: 'More actions', zh: '更多操作' });
  const aui = useAui();
  const reloadDisabled = useAuiState(
    (s) => s.thread.isRunning || s.thread.isDisabled || s.thread.voice !== undefined || !s.thread.capabilities.reload,
  );
  const items = [
    canRegenerate && (
      <Dropdown.Item key="regenerate" id="regenerate" isDisabled={reloadDisabled}
        onAction={() => aui.message.reload()} data-menu-item>
        <ReloadIcon size={16} />
        <Label>{retry}</Label>
      </Dropdown.Item>
    ),
    assistant && actions?.reExplain && (
      <Dropdown.Item key="explain" id="explain" onAction={() => actions.reExplain?.(id)} data-menu-item>
        <BulbIcon size={16} />
        <Label>{reExplainLabel}</Label>
      </Dropdown.Item>
    ),
    !assistant && hasRevisionActions && actions?.branch && <Separator key="branch-separator" />,
    actions?.branch && (
      <Dropdown.Item key="branch" id="branch" onAction={() => actions.branch?.(id)} data-menu-item>
        <BranchIcon size={16} />
        <Label>{branchLabel}</Label>
      </Dropdown.Item>
    ),
    actions?.remove && (hasRevisionActions || actions.branch || hasResponseSources) && <Separator key="delete-separator" />,
    actions?.remove && (
      <Dropdown.Item key="delete" id="delete" variant={assistant ? undefined : 'danger'}
        className={assistant ? 'text-danger' : undefined} onAction={() => actions.remove?.(id)} data-menu-item>
        <TrashIcon size={16} />
        <Label>{deleteLabel}</Label>
      </Dropdown.Item>
    ),
  ];
  return (
    <Dropdown onOpenChange={(open) => { if (open) onOpen(); }}>
      <IconButton label={more} tooltip={more} compact className={styles.moreAction}>
        <EllipsisIcon size={18} data-no-autosize />
      </IconButton>
      <Dropdown.Popover
        placement={assistant ? 'bottom start' : 'bottom end'}
        className={`${styles.messageActionMenu} ${styles.turnMenu}`}
        data-conversation-menu={assistant || undefined}
        data-reply-menu={assistant || undefined}
      >
        <Dropdown.Menu aria-label={more}>
          {timeLabel ? (
            <Dropdown.Section>
              <Header className={assistant ? styles.replyMenuTime : undefined}>
                <time dateTime={date?.toISOString()}>{timeLabel}</time>
              </Header>
              {items}
            </Dropdown.Section>
          ) : items}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function MessageFeedbackMenu({
  rating,
  feedback,
  up,
  down,
}: Readonly<{
  rating: ReturnType<typeof useMessageRating>;
  feedback: string;
  up: string;
  down: string;
}>) {
  return (
    <Menu position="bottom-start">
      <Menu.Target>
        <IconButton label={feedback} tooltip={feedback} compact aria-pressed={rating.accepted !== 'none'}>
          {rating.accepted === 'down' ? (
            <ThumbsDownIcon size={18} data-no-autosize />
          ) : (
            <ThumbsUpIcon size={18} data-no-autosize />
          )}
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown className={`${styles.messageActionMenu} ${styles.turnMenu}`}>
        <Menu.CheckboxItem
          leftSection={<ThumbsUpIcon size={16} />}
          aria-disabled={rating.pending || undefined}
          checked={rating.accepted === 'up'}
          closeMenuOnClick
          onChange={() => void rating.vote('up')}
        >
          {up}
        </Menu.CheckboxItem>
        <Menu.CheckboxItem
          leftSection={<ThumbsDownIcon size={16} />}
          aria-disabled={rating.pending || undefined}
          checked={rating.accepted === 'down'}
          closeMenuOnClick
          onChange={() => void rating.vote('down')}
        >
          {down}
        </Menu.CheckboxItem>
      </Menu.Dropdown>
    </Menu>
  );
}

function copyStatusLabel(status: 'idle' | 'copied' | 'failed', t: Translate) {
  if (status === 'copied') return t({ en: 'Copied', zh: '已复制' });
  if (status === 'failed') return t({ en: 'Copy failed', zh: '复制失败' });
  return t({ en: 'Copy message', zh: '复制消息' });
}

function copyStatusGlyph(status: 'idle' | 'copied' | 'failed') {
  return status === 'copied' ? (
    <CheckIcon size={18} data-no-autosize data-drawn />
  ) : (
    <CopyIcon size={18} data-no-autosize />
  );
}

function MessageActions({
  text,
  variant,
  switchVariant,
  responsePages = [],
}: Readonly<{
  text: string;
  variant?: VariantInfo;
  switchVariant: (parentKey: string, direction: 1 | -1) => void;
  responsePages?: LinkedSource[];
}>) {
  const t = useLanguage();
  const showShare = useContext(ShareConversationContext);
  const actions = useContext(MessageActionsContext);
  const id = useAuiState((s) => s.message.id);
  const assistant = useAuiState((s) => s.message.role === 'assistant');
  const running = useAuiState((s) => s.message.status?.type === 'running');
  const recovery = useAuiState(
    (s) =>
      s.message.status?.type === 'incomplete' &&
      (s.message.status.reason === 'error' || s.message.status.reason === 'cancelled'),
  );
  const createdAtMs = useAuiState((s) => {
    if (s.message.role !== 'assistant') return s.message.createdAt?.getTime() ?? null;
    const storedTime = s.message.metadata.custom?.authoredAt;
    return typeof storedTime === 'number' ? storedTime : null;
  });
  const date = createdAtMs != null ? new Date(createdAtMs) : undefined;
  const todayPrefix = assistant ? t({ en: 'Today, ', zh: '今天，' }) : '';
  const timeLabel = formatMessageTime(date, t({ en: 'en', zh: 'zh' }), todayPrefix);
  const [sourcesOrigin, setSourcesOrigin] = useState<SourcesOrigin>(null);
  const hasResponseSources = assistant && responsePages.length > 0;
  const speech = useReadAloud(text);
  const incognito = useIncognito((state) => state.on);
  const rating = useMessageRating(id, actions?.saveFeedback);
  const { copy, status } = useCopyFeedback();
  const copyLabel = copyStatusLabel(status, t);
  const copyGlyph = copyStatusGlyph(status);
  const reading = assistant && speech.available;
  const hasMenu = assistant
    ? !recovery || Boolean(actions?.branch || actions?.reExplain || actions?.remove)
    : false;
  const editOrigin = useContext(EditOriginContext);
  const rememberEdit = (fromMenu: boolean) => {
    const viewport = editOrigin?.viewport?.current;
    if (editOrigin && viewport)
      editOrigin.origin.current = { id, top: viewport.scrollTop, fromMenu };
  };
  const edit = t({ en: 'Edit message', zh: '编辑消息' });
  const lastInThread = useAuiState((s) => s.thread.messages.at(-1)?.id === s.message.id);
  const canRegenerate = assistant && !recovery && (!incognito || lastInThread);
  const hasRevisionActions = !assistant || canRegenerate || Boolean(actions?.reExplain);
  const retry = lastInThread
    ? t({ en: 'Regenerate', zh: '重新生成' })
    : t({ en: 'Regenerate in new chat', zh: '在新对话中重新生成' });
  const up = t(
    rating.accepted === 'up'
      ? { en: 'Remove positive feedback', zh: '撤回有用评价' }
      : { en: 'Good response', zh: '回答有用' },
  );
  const down = t(
    rating.accepted === 'down'
      ? { en: 'Remove negative feedback', zh: '撤回负面评价' }
      : { en: 'Poor response', zh: '回答欠佳' },
  );
  const previous = t({ en: 'Previous version', zh: '上一个版本' });
  const next = t({ en: 'Next version', zh: '下一个版本' });
  const feedback = t({ en: 'Feedback', zh: '反馈' });
  const share = assistant
    ? t({ en: 'Share conversation', zh: '分享对话' })
    : t({ en: 'Share prompt', zh: '分享提示词' });
  const branchLabel = t({ en: 'Branch from here', zh: '从这里分支' });
  const reExplainLabel = t({ en: 'Explain another way', zh: '换个角度解释' });
  const deleteLabel = t({ en: 'Delete message', zh: '删除消息' });
  const bar = {
    className: styles.bottom,
    'data-turn-actions': true,
    'data-slot': 'message-footer',
  };
  if (running) return <ActionBarPrimitive.Root {...bar} data-pending inert />;
  const moreMenu = hasMenu && (
    <MessageMoreMenu
      id={id}
      assistant={assistant}
      timeLabel={timeLabel}
      date={date}
      canRegenerate={canRegenerate}
      retry={retry}
      actions={actions}
      reExplainLabel={reExplainLabel}
      branchLabel={branchLabel}
      deleteLabel={deleteLabel}
      hasResponseSources={hasResponseSources}
      hasRevisionActions={hasRevisionActions}
      onOpen={() => setSourcesOrigin(null)}
      t={t}
    />
  );
  const feedbackMenu = assistant && !incognito && actions?.saveFeedback && (
    <MessageFeedbackMenu feedback={feedback} rating={rating} up={up} down={down} />
  );
  return (
    <ActionBarPrimitive.Root
      {...bar}
      data-speaking={speech.playing || undefined}
      data-feedback-error={rating.failed || undefined}
    >
      {assistant && variant && (
        <fieldset
          className={styles.versionGroup}
          data-slot="message-branch"
          aria-label={t({ en: 'Reply versions', zh: '回复版本' })}
        >
          <TurnActionButton
            aria-label={previous}
            onClick={() => switchVariant(variant.parentKey, -1)}
          >
            <ChevronLeftIcon size={18} data-no-autosize />
          </TurnActionButton>
          <span aria-live="polite">
            {variant.index}/{variant.total}
          </span>
          <TurnActionButton aria-label={next} onClick={() => switchVariant(variant.parentKey, 1)}>
            <ChevronRightIcon size={18} data-no-autosize />
          </TurnActionButton>
        </fieldset>
      )}
      {text && (
        <TurnActionButton aria-label={copyLabel} onClick={() => void copy(text)}>
          {copyGlyph}
        </TurnActionButton>
      )}
      {text && (
        <output>
          <span className="sr-only">{status === 'idle' ? '' : copyLabel}</span>
        </output>
      )}
      {feedbackMenu}
      {reading && (
        <TurnActionButton
          aria-label={speech.label}
          aria-pressed={speech.playing || undefined}
          onClick={speech.toggle}
        >
          {speech.playing ? (
            <StopReadingIcon size={18} data-no-autosize />
          ) : (
            <ReadAloudIcon size={18} data-no-autosize />
          )}
        </TurnActionButton>
      )}
      {assistant && showShare && (
        <TurnActionButton aria-label={share} onClick={showShare}>
          <ShareIcon size={18} data-no-autosize />
        </TurnActionButton>
      )}
      {!assistant && showShare && (
        <TurnActionButton aria-label={share} onClick={showShare}>
          <ShareIcon size={18} data-no-autosize />
        </TurnActionButton>
      )}
      {!assistant && (
        <ActionBarPrimitive.Edit asChild>
          <TurnActionButton
            aria-label={edit}
            data-edit-trigger
            render={(attributes) => (
              <button {...attributes} onClickCapture={() => rememberEdit(false)} />
            )}
          >
            <PencilIcon size={18} data-no-autosize />
          </TurnActionButton>
        </ActionBarPrimitive.Edit>
      )}
      {assistant && moreMenu}
      {hasResponseSources && (
        <ResponseSources
          pages={responsePages}
          origin={sourcesOrigin}
          setOrigin={setSourcesOrigin}
          compact
        />
      )}
      {rating.failed && (
        <span role="alert" className={styles.feedbackError}>
          {t({ en: 'Feedback not saved. Try again.', zh: '反馈未保存，请重试。' })}
        </span>
      )}
    </ActionBarPrimitive.Root>
  );
}

function EditMessage() {
  const t = useLanguage();
  const editor = useRef<HTMLFormElement>(null);
  const editOrigin = useContext(EditOriginContext);
  const restoreOnCancel = () => {
    const viewport = editOrigin?.viewport?.current;
    const saved = editOrigin?.origin.current;
    if (!viewport || !saved) return;
    editOrigin.origin.current = null;
    requestAnimationFrame(() => {
      if (!viewport.isConnected) return;
      const message = viewport.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(saved.id)}"]`,
      );
      const target = message?.querySelector<HTMLElement>(
        saved.fromMenu ? '[data-slot="message-content"]' : '[data-edit-trigger]',
      );
      target?.focus({ preventScroll: true });
      viewport.scrollTop = saved.top;
    });
  };
  useEffect(() => {
    const form = editor.current;
    if (!form) return;
    const observer = new ResizeObserver(() => {
      if (form.contains(document.activeElement)) form.scrollIntoView({ block: 'nearest' });
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, []);
  return (
    <ComposerPrimitive.Root
      ref={editor}
      className={styles.edit}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) restoreOnCancel();
      }}
    >
      <ComposerPrimitive.Input
        autoFocus
        minRows={1}
        maxRows={12}
        className={styles.editInput}
        aria-label={t({ en: 'Edit message', zh: '编辑消息' })}
      />
      <div className="flex items-center flex-wrap" style={{ gap: 6, justifyContent: 'flex-end' }}>
        <ComposerPrimitive.Cancel asChild>
          <Button
            variant="tertiary"
            size="lg"
            render={(attributes) => <button {...attributes} onClickCapture={restoreOnCancel} />}
          >
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send asChild>
          <Button
            size="lg"
            render={(attributes) => (
              <button {...attributes} title={t({ en: 'Send in new branch', zh: '发送到新分支' })} />
            )}
          >
            {t({ en: 'Send', zh: '发送' })}
          </Button>
        </ComposerPrimitive.Send>
      </div>
    </ComposerPrimitive.Root>
  );
}

function formatMessageTime(value: Date | undefined, locale: string, todayPrefix: string): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  const now = new Date();
  const sameDay = value.toDateString() === now.toDateString();
  return sameDay
    ? todayPrefix +
        new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(value)
    : new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(value);
}

interface LinkPreviewResult {
  url?: string;
  title?: string;
  content?: string;
  ok?: boolean;
}

function trimLinkEnd(url: string) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1]!)) end -= 1;
  return url.slice(0, end);
}

/** Bare URLs in a user message unfurl into cards (title + excerpt) via the
 *  same fetch-batch endpoint the legacy client pre-reads for context.
 *  Capped at three links per message; failures degrade to the plain link. */
function LinkPreviews({ text }: Readonly<{ text: string }>) {
  const urls = [
    ...new Set((text.match(/https?:\/\/[^\s<>()[\]{}"']+/g) ?? []).map(trimLinkEnd)),
  ].slice(0, 3);
  const preview = useQuery({
    queryKey: ['link-previews', urls.join('\n')],
    queryFn: ({ signal }) =>
      api<{ results?: LinkPreviewResult[] }>('/api/v2/fetch-batch', {
        method: 'POST',
        signal,
        body: JSON.stringify({ urls }),
      }),
    enabled: urls.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  const byUrl = new Map(
    (preview.data?.results ?? []).flatMap((entry) =>
      entry?.ok && entry.url ? [[entry.url, entry] as const] : [],
    ),
  );
  const cards = urls.flatMap((url) => {
    const fetched = byUrl.get(url);
    const title = fetched?.title?.trim();
    const content = fetched?.content?.trim();
    if (!title && !content) return [];
    let host: string;
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return [];
    }
    return [{ url, title: title || host, content, host }];
  });
  // The original link in the message remains usable during loading or when
  // preview metadata is missing. Do not render a duplicate error card.
  if (!cards.length) return null;
  return (
    <div className="flex flex-col" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
      {cards.map(({ url, title, content, host }) => (
        <div key={url} className={styles.linkCard} data-slot="link-preview">
          <HeroLink
            className={['text-sm font-medium truncate', undefined].filter(Boolean).join(' ')}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {title}
          </HeroLink>
          {title !== host && (
            <Typography.Paragraph size="xs" color="muted">
              {host}
            </Typography.Paragraph>
          )}
          {content && (
            <Typography.Paragraph
              size="xs"
              color="muted"
              style={{
                display: '-webkit-box',
                overflow: 'hidden',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
              }}
            >
              {content.length > 220 ? content.slice(0, 220) + '…' : content}
            </Typography.Paragraph>
          )}
        </div>
      ))}
    </div>
  );
}

/* A centered divider stamps the turn's time over the first user message of
   a group — same day shows the clock, older groups get the date with it. */
function formatDividerTime(
  value: Date,
  locale: string,
  labels: { today: string; yesterday: string },
): { lead: string; time: string } {
  const now = new Date();
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
    value,
  );
  if (value.toDateString() === now.toDateString()) return { lead: labels.today, time };
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  if (value.toDateString() === yesterdayDate.toDateString()) {
    return { lead: labels.yesterday, time };
  }
  return {
    lead: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value),
    time,
  };
}

function useOrderedResponsePages() {
  const { content, status, id, metadata } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  return useMemo(() => {
    if (status?.type === 'running') return [];
    const byId = new Map(records.map((entry) => [toolId(entry), inputOf(entry)]));
    const pages = uniquePages(
      content.flatMap((part) => {
        if (part.type !== 'tool-call' || !webActivityKind(part.toolName)) return [];
        const record = byId.get(part.toolCallId);
        const timing = steps.get(stepKey(id, part.toolCallId));
        if (toolState(part.result, part.isError, timing, status) !== 'done') return [];
        if (isSearchTool(part.toolName)) return searchSources(part.result);
        return readSources(inputOf(part.args), record);
      }),
    );
    return prioritizeCitedSources(pages, metadata?.custom);
  }, [content, id, metadata?.custom, status, steps, records]);
}

function executionOutcome(
  state: ActivityState,
  misses: boolean,
  received: number,
  empty: boolean,
): ActivityState | 'empty' | 'partial' {
  if (state === 'done' && misses) return received ? 'partial' : 'error';
  return empty ? 'empty' : state;
}

function executionNotice({
  issues,
  hasResults,
  webOnly,
  t,
}: Readonly<{
  issues: Array<{ outcome: ActivityState | 'empty' | 'partial' }>;
  hasResults: boolean;
  webOnly: boolean;
  t: Translate;
}>): string {
  if (issues.every((item) => item.outcome === 'empty') && !hasResults) {
    return t({ en: 'No matches. Try different keywords.', zh: '没有找到匹配的资料，试试其他关键词。' });
  }
  if (hasResults) {
    return t({
      en: 'Some steps did not finish. Available results are shown.',
      zh: '部分步骤未完成，结果已保留。',
    });
  }
  if (issues.some((item) => item.outcome === 'stopped')) {
    return t({ en: 'Execution stopped.', zh: '执行已停止。' });
  }
  if (webOnly) {
    return t({
      en: 'Lookup incomplete. Sources could not be verified.',
      zh: '检索未完成，未能核实来源。',
    });
  }
  return t({
    en: 'Tool execution incomplete. Check the result before retrying.',
    zh: '工具执行未完成，请先检查结果再重试。',
  });
}

// Combine incomplete steps into one notice without exposing diagnostics.
function ExecutionHistory() {
  const t = useLanguage();
  const { content, id, status, metadata } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const readOnly = useContext(TranscriptReadOnlyContext);
  const last = useAuiState((state) => state.thread.messages.at(-1)?.id === state.message.id);
  const surfaces = useContext(SurfaceIndexContext);
  const previews = useContext(StreamingSurfaceContext);
  if (status?.type === 'running') return null;
  const byId = new Map(records.map((record) => [toolId(record), inputOf(record)]));
  const recovered = recoveredSearchCalls(content, id, steps, status);
  const completeWithProse = status?.type === 'complete' &&
    content.some((part) => part.type === 'text' && part.text.trim());
  const history = content.flatMap<{
    outcome: ActivityState | 'empty' | 'partial';
    web: ReturnType<typeof webActivityKind>;
    recovered: boolean;
    inlineLimitation: boolean;
  }>((part) => {
    if (part.type !== 'tool-call') return [];
    const name = part.toolName;
    if (INTERNAL_TOOLS.has(name)) return [];
    const key = stepKey(id, part.toolCallId);
    const state = displayedToolState(
      name,
      part.args,
      part.result,
      part.isError,
      steps.get(key),
      status,
      surfaces.has(key) && !previews.has(key),
    );
    const result = part.result;
    const web = webActivityKind(name);
    const record = byId.get(part.toolCallId);
    const pages = record?.pages ?? record?.results;
    const args = inputOf(part.args);
    const urls = args?.urls;
    const expected = Array.isArray(urls) ? new Set(urls).size : 0;
    const received = Array.isArray(pages)
      ? pages.filter((page) => inputOf(page)?.ok !== false).length
      : 0;
    const misses =
      web === 'read' && Array.isArray(pages) && received < Math.max(expected, pages.length);
    const empty = web === 'search' && state === 'done' && Array.isArray(result) && !result.length;
    const outcome = executionOutcome(state, Boolean(misses), received, Boolean(empty));
    // The precise PDF limitation is already visible in the inline trace.
    // A completed textual answer does not need a second generic warning.
    // Interrupted/empty turns and every other unresolved tool keep their notice.
    const inlineLimitation = completeWithProse && state === 'error' &&
      Boolean(pdfReadLimitationTitle(name, recordText(record, 'errorCode'), t));
    return [{ outcome, web, recovered: recovered.has(part.toolCallId), inlineLimitation }];
  });
  if (!history.length) return null;
  const issues = history.filter(
    (item) => item.outcome !== 'done' && item.outcome !== 'running' && !item.recovered && !item.inlineLimitation,
  );
  if (!issues.length) return null;
  const hasResults = history.some((item) => item.outcome === 'done' || item.outcome === 'partial');
  const webOnly = history.every((item) => item.web);
  const retry =
    webOnly &&
    last &&
    !readOnly &&
    status?.type === 'complete' &&
    !metadata?.custom?.retryUnsafe &&
    content.every((part) => part.type !== 'tool-call' || webActivityKind(part.toolName));
  const notice = executionNotice({ issues, hasResults, webOnly, t });
  return (
    <div className={activityStyles.history}>
      <output className={activityStyles.notice}>
        <AlertIcon size={16} aria-hidden className={activityStyles.noticeIcon} />
        <Typography.Paragraph size="sm" className={activityStyles.noticeText}>
          {notice}
        </Typography.Paragraph>
        {retry && (
          <ActionBarPrimitive.Reload asChild>
            <HeroButton variant="secondary" size="sm" className={activityStyles.noticeRetry}>
              {t({ en: 'Retry reply', zh: '重新生成回答' })}
            </HeroButton>
          </ActionBarPrimitive.Reload>
        )}
      </output>
    </div>
  );
}

function AssistantParts() {
  const { content, status } = useAuiState((state) => state.message);
  const running = status?.type === 'running';
  const work = useTurnWorkModel();
  // Public observations can arrive after the text. Keep prose identity
  // independent of the raw indices of any earlier observations.
  let textIndex = 0;
  const partsRoot = useRef<HTMLDivElement>(null);
  const outlineCandidate =
    !running && content.some((part) => part.type === 'text' && /^ {0,3}#{1,3}\s/m.test(part.text));
  return (
    <>
      {outlineCandidate && <AnswerOutline parts={partsRoot} />}
      <div ref={partsRoot} className={activityStyles.parts} data-assistant-parts>
        {content.flatMap((part, index) => {
          const rows = work.groups.get(index);
          const items: ReactNode[] = [];
          if (rows) {
            items.push(
              <TurnWork
                key={rows[0]?.key ?? `work:${index}`}
                rows={rows}
                running={work.running}
                hasProse={work.hasProse}
                durationMs={work.durationMs}
              />,
            );
          }
          if (part.type === 'data' && part.name === 'turn-activity') return items;
          const key =
            part.type === 'text'
              ? `text:${textIndex++}`
              : part.type === 'tool-call'
                ? `tool:${part.toolCallId}`
                : index;
          items.push(
            <MessagePrimitive.PartByIndex key={`part:${key}`} index={index} components={parts} />,
          );
          return items;
        })}
        <ExecutionHistory />
      </div>
    </>
  );
}

function MessageBody({ readOnly }: Readonly<{ readOnly?: boolean }>) {
  const t = useLanguage();
  const role = useAuiState((state) => state.message.role);
  const running = useAuiState((state) => state.message.status?.type === 'running');
  const completed = useAuiState((state) => state.message.status?.type === 'complete');
  const filteredMarkup = useAuiState(
    (state) => state.message.metadata?.custom?.filteredToolMarkup === true,
  );
  // A divider marks a date change between turns.
  const divider = useAuiState((state) => {
    if (state.message.role !== 'user') return '';
    const created = state.message.createdAt;
    if (!created) return '';
    const rows = state.thread.messages;
    const index = rows.findIndex((row) => row.id === state.message.id);
    if (index < 0) return '';
    if (index === rows.findIndex((row) => row.role === 'user')) return '';
    if (index <= 0) return '';
    const previous = rows[index - 1]!.createdAt;
    if (!previous) return '';
    const newDay = created.toDateString() !== previous.toDateString();
    return newDay ? created : '';
  });
  const pending = useAuiState(
    (state) => !state.message.content.some((part) => part.type !== 'text' || part.text.trim()),
  );
  const id = useAuiState((state) => state.message.id);
  const fresh = useContext(FreshMessagesContext).has(id);
  const variant = useContext(VariantContext).info.get(id);
  const onSwitchVariant = useContext(VariantContext).onSwitch;
  const text = useAuiState((state) =>
    state.message.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join(''),
  );
  const html = useAuiState((state) => {
    const value = state.message.metadata?.custom?.html;
    return typeof value === 'string' && value ? value : null;
  });
  const writing =
    !readOnly && role === 'assistant' && completed && Boolean(text.trim()) && isWritingReply(id);
  const responsePages = useOrderedResponsePages();
  const [sharedOrigin, setSharedOrigin] = useState<SourcesOrigin>(null);
  let messageParts: ReactNode;
  if (role !== 'assistant') {
    messageParts = <MessagePrimitive.Parts components={parts} />;
  } else if (writing) {
    messageParts = null;
  } else {
    messageParts = <AssistantParts key={id} />;
  }
  return (
    <TurnFilesProvider id={id}>
      <MessagePrimitive.Root
        className={styles.message}
        data-slot="message"
        data-align={role === 'user' ? 'end' : 'start'}
        data-author={role}
        data-message-id={id}
        data-running={running || undefined}
        data-fresh={fresh || undefined}
      >
        {divider && (
          <div className={styles.dayDivider}>
            <time dateTime={divider.toISOString()}>
              {(() => {
                const parts = formatDividerTime(divider, t({ en: 'en', zh: 'zh' }), {
                  today: t({ en: 'Today', zh: '今天' }),
                  yesterday: t({ en: 'Yesterday', zh: '昨天' }),
                });
                return (
                  <>
                    <span className={styles.dayDividerLead}>{parts.lead}</span> {parts.time}
                  </>
                );
              })()}
            </time>
          </div>
        )}
        {role === 'user' && <MessageFiles id={id} />}
        {(role !== 'user' || !pending) && (
          <div
            tabIndex={role === 'user' && !readOnly ? 0 : undefined}
            data-slot="message-content"
            data-slot-surface={role === 'user' ? 'bubble' : 'plain'}
            className={role === 'user' ? styles.userMessage : styles.assistantMessage}
          >
            {messageParts}
            {completed && filteredMarkup && (
              <Typography.Paragraph size="sm" color="muted">
                {t({
                  en: 'This reply contained an invalid tool request. No answer was returned.',
                  zh: '这条回复中的工具请求格式异常，未返回正文。',
                })}
              </Typography.Paragraph>
            )}
            {/* A formatted-HTML answer has no text part; render it in the same
            sandboxed frame as ```html fences instead of an empty bubble. */}
            {html && role === 'assistant' && (
              <Suspense
                fallback={<ToolCardSkeleton label={t({ en: 'Rendering…', zh: '正在渲染…' })} />}
              >
                <VizCard language="html" source={html} />
              </Suspense>
            )}

            {role === 'user' && text && <LinkPreviews text={text} />}
            {pending && running && !html && (
              <span
                role="status"
                className={styles.waiting}
                aria-label={t({ en: 'Waiting for a response', zh: '正在等待回复' })}
              />
            )}
          </div>
        )}
        {writing && (
          <Suspense fallback={null}>
            <WritingCard key={id} text={text} />
          </Suspense>
        )}
        {!readOnly &&
          role === 'assistant' &&
          !running &&
          text &&
          /^research-[0-9a-f-]{36}$/i.test(id) && <ResearchReportActions text={text} />}
        {role === 'assistant' && <MessageFiles id={id} html={Boolean(html)} />}
        {role === 'assistant' && <TurnRecovery readOnly={readOnly} />}
        {readOnly && role === 'assistant' && responsePages.length > 0 && (
          <ResponseSources
            pages={responsePages}
            origin={sharedOrigin}
            setOrigin={setSharedOrigin}
          />
        )}
        {!readOnly && (
          <MessageActions
            text={text}
            variant={variant}
            switchVariant={onSwitchVariant}
            responsePages={responsePages}
          />
        )}
      </MessagePrimitive.Root>
    </TurnFilesProvider>
  );
}

function ReadOnlyMessage() {
  return <MessageBody readOnly />;
}

const messages = { Message: MessageBody, EditComposer: EditMessage };
const sharedMessages = { Message: ReadOnlyMessage };

/** The surfaces a message's turn committed, keyed by the tool call that
 *  produced them. `turn_runtime` is the durable record, so a reopened
 *  conversation renders the same panels the live turn showed. */
const SurfaceIndexContext = createContext<Map<string, unknown[]>>(new Map());
const StreamingSurfaceContext = createContext<ReadonlySet<string>>(new Set());
const TurnRuntimeContext = createContext<Map<string, TurnRuntimeView | null>>(new Map());

/** In-session reply variants (legacy-authored sessions): the visible
 *  reply's position inside its sibling group plus the switch callback. */
const VariantContext = createContext<{
  info: Map<string, VariantInfo>;
  onSwitch: (parentKey: string, direction: 1 | -1) => void;
}>({ info: new Map(), onSwitch: () => {} });

function toolRecordsIndex(messages: StoredMessage[] | undefined): Map<string, unknown[]> {
  const index = new Map<string, unknown[]>();
  for (const message of messages ?? []) {
    if (message.role !== 'assistant' || !Array.isArray(message.toolCalls)) continue;
    index.set(messageId(message), message.toolCalls);
  }
  return index;
}

function turnRuntimeIndex(messages: StoredMessage[] | undefined) {
  const index = new Map<string, TurnRuntimeView | null>();
  for (const message of messages ?? []) {
    if (message.role !== 'assistant') continue;
    index.set(messageId(message), message.turnRuntime ?? null);
  }
  return index;
}

export function Transcript({
  readOnly,
  viewport,
  sessionId,
  storedMessages,
  freshIds,
  findOpen = false,
  onFindClose,
  hasEarlier = false,
  loadAllEarlier,
  variantInfo,
  onSwitchVariant,
  messageActions,
  onPreview,
}: Readonly<{
  readOnly?: boolean;
  viewport?: RefObject<HTMLDivElement | null>;
  sessionId?: string;
  storedMessages?: StoredMessage[];
  freshIds?: ReadonlySet<string>;
  findOpen?: boolean;
  onFindClose?: () => void;
  hasEarlier?: boolean;
  loadAllEarlier?: () => Promise<void>;
  variantInfo?: Map<string, VariantInfo>;
  onSwitchVariant?: (parentKey: string, direction: 1 | -1) => void;
  messageActions?: MessageActionHandlers | null;
  onPreview?: PreviewConversationFile;
}>) {
  const t = useLanguage();
  const count = useAuiState((state) => state.thread.messages.length);
  const origin = useRef<EditOrigin | null>(null);
  const editOrigin = useMemo(() => ({ origin, viewport }), [viewport]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [findQuery, setFindQuery] = useState('');
  const steps = useMemo(() => toolTraceIndex(storedMessages), [storedMessages]);
  const surfaces = useMemo(() => toolSurfaceIndex(storedMessages), [storedMessages]);
  const streamingSurfaces = useMemo(() => streamingSurfaceIds(storedMessages), [storedMessages]);
  const toolRecords = useMemo(() => toolRecordsIndex(storedMessages), [storedMessages]);
  const turnRuntimes = useMemo(() => turnRuntimeIndex(storedMessages), [storedMessages]);
  const finding = Boolean(findOpen && findQuery.trim());
  const variantContext = useMemo(
    () => ({
      info: variantInfo ?? new Map<string, VariantInfo>(),
      onSwitch: onSwitchVariant ?? (() => {}),
    }),
    [variantInfo, onSwitchVariant],
  );
  const freshMessages = useMemo(() => freshIds ?? new Set<string>(), [freshIds]);
  const messageComponents = readOnly ? sharedMessages : messages;
  useEffect(() => {
    if (!findOpen) setFindQuery('');
  }, [findOpen]);
  return (
    <SessionIdContext.Provider value={sessionId}>
      <MessageActionsContext.Provider value={messageActions ?? null}>
        <TranscriptReadOnlyContext.Provider value={Boolean(readOnly)}>
          <VariantContext.Provider value={variantContext}>
            <EditOriginContext.Provider value={editOrigin}>
              <FreshMessagesContext.Provider value={freshMessages}>
                <ToolTraceContext.Provider value={steps}>
                  <SurfaceIndexContext.Provider value={surfaces}>
                    <StreamingSurfaceContext.Provider value={streamingSurfaces}>
                      <MessageToolRecordsContext.Provider value={toolRecords}>
                        <TurnRuntimeContext.Provider value={turnRuntimes}>
                          <TranscriptFilesProvider messages={storedMessages} onPreview={onPreview}>
                          <div className={styles.transcript} data-chat-transcript ref={rootRef}>
                            {findOpen && onFindClose && (
                              <FindInConversation
                                open={findOpen}
                                query={findQuery}
                                onQueryChange={setFindQuery}
                                onClose={onFindClose}
                                rootRef={rootRef}
                                messages={storedMessages ?? []}
                                hasEarlier={hasEarlier}
                                loadAllEarlier={loadAllEarlier ?? (async () => {})}
                              />
                            )}
                            <AuiIf condition={(state) => state.thread.hasEarlier}>
                              <ThreadPrimitive.LoadEarlier asChild>
                                <HeroButton
                                  variant="ghost"
                                  size="sm"
                                  className={styles.earlierButton}
                                >
                                  {t({ en: 'Load earlier messages', zh: '加载较早消息' })}
                                </HeroButton>
                              </ThreadPrimitive.LoadEarlier>
                            </AuiIf>
                            {viewport && count >= 100 && !finding ? (
                              <VirtualTranscript viewport={viewport} readOnly={readOnly} />
                            ) : (
                              <ThreadPrimitive.Messages components={messageComponents} />
                            )}
                          </div>
                          </TranscriptFilesProvider>
                        </TurnRuntimeContext.Provider>
                      </MessageToolRecordsContext.Provider>
                    </StreamingSurfaceContext.Provider>
                  </SurfaceIndexContext.Provider>
                </ToolTraceContext.Provider>
              </FreshMessagesContext.Provider>
            </EditOriginContext.Provider>
          </VariantContext.Provider>
        </TranscriptReadOnlyContext.Provider>
      </MessageActionsContext.Provider>
    </SessionIdContext.Provider>
  );
}

function useStableThreadMessageIds() {
  const messages = useAuiState((state) => state.thread.messages);
  const previous = useRef<readonly string[]>([]);
  const ids = messages.map((message) => message.id);
  const same =
    previous.current.length === ids.length &&
    previous.current.every((id, index) => id === ids[index]);
  if (!same) previous.current = ids;
  return previous.current;
}

function VirtualTranscript({
  viewport,
  readOnly,
}: Readonly<{ viewport: RefObject<HTMLDivElement | null>; readOnly?: boolean }>) {
  const ids = useStableThreadMessageIds();
  const getScrollElement = useCallback(() => viewport.current, [viewport]);
  const getItemKey = useCallback((index: number) => ids[index], [ids]);
  const rows = useVirtualizer({
    getScrollElement,
    getItemKey,
    count: ids.length,
    estimateSize: () => 110,
    overscan: 8,
    gap: 0,
  });
  return (
    <div
      className={styles.virtualTranscript}
      style={{ height: rows.getTotalSize() }}
      data-virtual-transcript
    >
      {rows.getVirtualItems().map((row) => (
        <div
          className={styles.virtualRow}
          key={row.key}
          data-index={row.index}
          data-last={row.index === ids.length - 1 || undefined}
          ref={rows.measureElement}
          style={{ transform: `translateY(${row.start}px)` }}
        >
          <ThreadPrimitive.MessageByIndex
            index={row.index}
            components={readOnly ? sharedMessages : messages}
          />
        </div>
      ))}
    </div>
  );
}

export function ScrollToBottom() {
  const t = useLanguage();
  const allowMotion = !useMotionSuppressed();
  const atBottom = useThreadViewport((state) => state.isAtBottom);
  const viewportStore = useThreadViewportStore();
  return (
    <HeroButton
      type="button"
      variant="tertiary"
      size="sm"
      isIconOnly
      className={styles.scrollToBottom}
      aria-label={t({ en: 'Scroll to bottom', zh: '滚动到底部' })}
      aria-hidden={atBottom || undefined}
      isDisabled={atBottom}
      onPress={() =>
        viewportStore.getState().scrollToBottom({ behavior: allowMotion ? 'smooth' : 'instant' })
      }
      render={(attributes) => (
        <button {...attributes} tabIndex={atBottom ? -1 : undefined} />
      )}
    >
      <ScrollBottomIcon size={20} />
    </HeroButton>
  );
}
