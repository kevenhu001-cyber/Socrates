import {
  Button as HeroButton,
  Button,
  type ButtonRootProps as ButtonProps,
} from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
  useThreadViewport,
  useThreadViewportStore,
  type DataMessagePartProps,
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
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { Drawer } from '../../ui/Drawer';
import { Menu } from '../../ui/Menu';
import { Popover } from '../../ui/Popover';

import { ActionHint } from '../../ui/ActionHint';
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
  CopyIcon,
  DiagramIcon,
  EllipsisIcon,
  GlobeIcon,
  PencilIcon,
  PhotosIcon,
  ReadAloudIcon,
  ReloadIcon,
  ShareIcon,
  StopReadingIcon,
  TerminalIcon,
  ThinkingIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
  WrenchIcon,
  ScrollBottomIcon,
  SearchIcon,
  ProjectsIcon,
  LibraryIcon,
  ResearchIcon,
  type UiIcon,
} from '../../ui/icons';
import {
  formatDurationMs,
  hostOf,
  sourceCardsOf,
  sumDurations,
  toolTargetOf,
  toolVerbOf,
  type SourceCardView,
} from '@socrates/core/toolCardModel';
import { hasScaffoldMarkup } from '@socrates/core/learn';
import type { JsonValue } from '@socrates/contracts';
import { useCopyFeedback } from '../../lib/clipboard';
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
  type StoredMessage,
  type TurnObservationPart,
} from './messages';
import { activityRuns, webActivityKind } from './activityRuns';
import { savedVisualization, streamingSurfaceIds, toolSurfaceIndex } from './surface/toolSurface';
import type { PreviewConversationFile } from './conversationFiles';
import { MessageFiles, TranscriptFilesProvider, TurnFilesProvider } from './ExecutionArtifacts';
import { AnswerOutline } from './AnswerOutline';
import { FindInConversation } from './FindInConversation';
import { visualizationRendererKind } from './viz/rendererKind';
import { ToolRunTrace, type ToolRunView } from './ToolRunTrace';
import {
  Trace,
  TraceOutput,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '../../ui/ai/Trace';
import { Marker, MarkerContent, MarkerIcon } from '../../ui/ai/Marker';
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
  if (formattedHtml) return null;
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

/* The load outcome of each favicon is shared through a tiny module-level map
   keyed by icon URL: the stacked trigger reorders itself so icons that
   actually loaded lead the stack, and repeat renders (same site cited again)
   skip straight to the known outcome instead of flashing the fallback. */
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

type SourcesOrigin = 'trigger' | 'menu' | null;

function ResponseSources({
  pages,
  origin,
  setOrigin,
  compact = false,
}: Readonly<{
  pages: LinkedSource[];
  origin: SourcesOrigin;
  setOrigin: (origin: SourcesOrigin) => void;
  /** Action-row form: favicon stack + bare count; the full label stays the
      accessible name and the popover title. Read-only shares keep the words. */
  compact?: boolean;
}>) {
  const t = useLanguage();
  const phone = useMediaQuery('(max-width: 47.999em)');
  const panelMode = phone && pages.length > 4;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function directSourceKeys(event: KeyboardEvent<HTMLElement>) {
    if (origin !== 'trigger' || event.nativeEvent.isComposing) return;
    const onTrigger = event.currentTarget === trigger.current;
    if (onTrigger && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOrigin(null);
      return;
    }
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    // The nonmodal list is portaled, so link its first item to the opener's tab order.
    const firstLink = panel.current?.querySelector<HTMLAnchorElement>('a[href]');
    if (!firstLink || (event.shiftKey ? event.target !== firstLink : !onTrigger)) return;
    event.preventDefault();
    if (event.shiftKey) trigger.current?.focus({ preventScroll: true });
    else firstLink.focus();
  }

  const sites = new Map<string, LinkedSource>();
  for (const page of pages) {
    if (!sites.has(page.host)) sites.set(page.host, page);
    if (sites.size === 3) break;
  }
  /* Subscribing here (not only inside each SiteMark) guarantees the stack
     re-sorts when an outcome lands even if every mark memoizes. */
  useFaviconVersion();
  const count =
    pages.length === 1
      ? t({ en: '1 source', zh: '1 个来源' })
      : t({ en: `${pages.length} sources`, zh: `${pages.length} 个来源` });
  const sourceButton = (
    <button
      ref={trigger}
      type="button"
      className={styles.responseSourcesTrigger}
      aria-label={count}
      onClick={() => setOrigin(origin === null ? 'trigger' : null)}
      aria-expanded={origin !== null}
      onKeyDown={panelMode ? undefined : directSourceKeys}
    >
      <span className={activityStyles.sites} aria-hidden>
        {/* Loaded icons lead the stack: a globe fallback in front would hide
            the real favicons behind it. Pending icons keep their place until
            the outcome arrives, then the stable sort settles the order. */}
        {[...sites.values()]
          .map((site, index) => ({ site, index }))
          .sort((a, b) => {
            const rank = (entry: { site: LinkedSource }) =>
              entry.site.favicon && faviconOutcomes.get(entry.site.favicon) === 'ok' ? 0 : 1;
            return rank(a) - rank(b) || a.index - b.index;
          })
          .map(({ site }) => (
            <SiteMark source={site} key={site.host} />
          ))}
      </span>
      <span aria-hidden={compact || undefined}>{compact ? pages.length : count}</span>
    </button>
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
      onChange={(opened) => setOrigin(opened ? 'trigger' : null)}
      width={320}
      offset={8}
    >
      <Popover.Target>{sourceButton}</Popover.Target>
      <Popover.Dropdown
        ref={panel}
        onKeyDown={directSourceKeys}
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

type ToolTrace = { phase?: string };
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
      if (!steps.has(key)) steps.set(key, { phase: entry.phase });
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
  if (toolName === 'image_search' || toolName === 'generate_image') return { Glyph: PhotosIcon };
  if (toolName === 'web_search') return { Glyph: SearchIcon };
  if (toolName === 'start_deep_research') return { Glyph: ResearchIcon };
  if (web) return { Glyph: GlobeIcon };
  if (visualTool) return { Glyph: DiagramIcon };
  if (/code_interpreter|bash|terminal|shell|execute/.test(toolName)) return { Glyph: TerminalIcon };
  if (/search|find/.test(toolName)) return { Glyph: SearchIcon };
  if (/file|directory|attachment/.test(toolName)) return { Glyph: ProjectsIcon };
  if (/read|library/.test(toolName)) return { Glyph: LibraryIcon };
  return { Glyph: WrenchIcon };
}

/** Tools whose result already occupies the answer surface keep only their
 *  rendered card; adding a process card beside it would describe the same work
 *  twice. Connector contracts and internal lookups never earn a card. */
const TOOL_RUN_CARD_EXCLUDED = new Set([
  'get_connector_spec',
  'get_ui_contract',
  'search_connectors',
  'read_tool_result',
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'render_visualization',
  'image_search',
  'create_document',
  'create_site',
  'start_deep_research',
  'update_knowledge_map',
]);

function isCodeTool(name: string) {
  return /code_interpreter|bash|terminal|shell|execute/.test(name);
}

function activityCaption(record: unknown) {
  const summary = inputOf(record)?.summary;
  return typeof summary === 'string' ? summary.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
}

function pastVerbForTool(name: string, t: Translate) {
  const key = toolVerbOf(name).key;
  if (key === 'tool.verb.search') return t({ en: 'Searched the web', zh: '已搜索网页' });
  if (key === 'tool.verb.fetch') return t({ en: 'Read a web page', zh: '已阅读网页' });
  if (key === 'tool.verb.code') return t({ en: 'Ran code', zh: '已运行代码' });
  if (key === 'tool.verb.command') return t({ en: 'Ran a command', zh: '已运行命令' });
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

/* The running label crossfades when the activity changes ("Thinking" ->
   "Drawing the chart") instead of hard-cutting on a key remount. The leaving
   layer is aria-hidden so the status region announces only the new label;
   reduced motion renders the label directly. */
function RunningTitle({ title }: Readonly<{ title: string }>) {
  const motionSuppressed = useMotionSuppressed();
  const [layers, setLayers] = useState(() => [{ id: 0, title }]);
  const nextId = useRef(1);
  useEffect(() => {
    if (motionSuppressed) {
      setLayers([{ id: nextId.current++, title }]);
      return;
    }
    setLayers((previous) => {
      if (previous.at(-1)?.title === title) return previous;
      return [...previous.slice(-1), { id: nextId.current++, title }];
    });
    const timer = setTimeout(() => {
      setLayers((previous) => previous.slice(-1));
    }, 200);
    return () => clearTimeout(timer);
  }, [title, motionSuppressed]);
  return (
    <TraceTitle className={activityStyles.runTitle} title={title}>
      <span className={activityStyles.runTitleStack}>
        {layers.map((layer, index) => (
          <span
            key={layer.id}
            aria-hidden={index < layers.length - 1 || undefined}
            className={
              index < layers.length - 1
                ? `${activityStyles.runTitleText} ${activityStyles.runTitleLeaving}`
                : activityStyles.runTitleText
            }
          >
            {layer.title}
          </span>
        ))}
      </span>
    </TraceTitle>
  );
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
  } else if (name === 'web_fetch') {
    const count = Array.isArray(input?.urls) ? input.urls.length : 1;
    title =
      count > 1
        ? t({ en: `Reading ${count} pages`, zh: `正在阅读 ${count} 个网页` })
        : t({ en: 'Reading a page', zh: '正在阅读网页' });
  }
  const caption = tool && activityCaption(records?.find((record) => toolId(record) === tool.toolCallId));
  return caption || title;
}

function liveActivityTarget({
  tool,
  name,
  input,
  records,
  content,
  t,
}: Readonly<{
  tool: ToolCallPart | undefined;
  name: string;
  input: Record<string, JsonValue> | undefined;
  records: unknown[] | undefined;
  content: MessageContent;
  t: Translate;
}>): string {
  if (name === 'read_attachment') {
    const attachment = inputOf(records?.find((record) => toolId(record) === tool?.toolCallId));
    return typeof attachment?.fileName === 'string'
      ? (attachment.fileName.split(/[\\/]/).pop() ?? '')
      : '';
  }
  if (name === 'web_fetch') {
    return typeof input?.url === 'string'
      ? (searchSources([{ url: input.url }])[0]?.host ?? '')
      : '';
  }
  if (tool && isSearchTool(name)) {
    const run = activityRuns(content).get(tool.toolCallId);
    const sites = new Set(
      run?.parts.flatMap((part) =>
        part.isError ? [] : searchSources(part.result).map((page) => page.host),
      ),
    );
    if (sites.size) {
      return t({
        en: sites.size === 1 ? '1 site found' : `${sites.size} sites found`,
        zh: `已找到 ${sites.size} 个网站`,
      });
    }
  }
  return '';
}

function liveActivityText({
  tool,
  name,
  input,
  nodeTypes,
  records,
  content,
  t,
}: Readonly<{
  tool: ToolCallPart | undefined;
  name: string;
  input: Record<string, JsonValue> | undefined;
  nodeTypes: unknown[];
  records: unknown[] | undefined;
  content: MessageContent;
  t: Translate;
}>): { title: string; target: string } {
  const title = liveActivityTitle({ tool, name, input, nodeTypes, records, t });
  const caption =
    tool && activityCaption(records?.find((record) => toolId(record) === tool.toolCallId));
  if (caption) return { title: caption, target: '' };
  const target = liveActivityTarget({ tool, name, input, records, content, t });
  return { title, target };
}

function ActivityMark({
  tool,
  mark,
  Glyph,
  name,
}: Readonly<{
  tool: ToolCallPart | undefined;
  mark: string | undefined;
  Glyph: UiIcon;
  name: string;
}>) {
  if (!tool) return <ThinkingIcon size={18} />;
  if (mark) {
    return (
      <img
        className={styles.toolMark}
        data-mono={toolMarkIsMono(name) || undefined}
        src={mark}
        alt=""
        width={16}
        height={16}
      />
    );
  }
  return <Glyph size={18} />;
}

// The transcript owns a single status line. Calls can overlap or finish out of
// order, so prefer the newest still-running call, never the last saved receipt.
function LiveActivity() {
  const t = useLanguage();
  const { id, content, status } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const surfaces = useContext(SurfaceIndexContext);
  const previews = useContext(StreamingSurfaceContext);
  const records = useContext(MessageToolRecordsContext).get(id);
  if (status?.type !== 'running') return null;
  const current = [...content].reverse().find((part) => {
    if (part.type !== 'tool-call') return false;
    const key = stepKey(id, part.toolCallId);
    return (
      displayedToolState(
        part.toolName,
        part.args,
        part.result,
        part.isError,
        steps.get(key),
        status,
        surfaces.has(key) && !previews.has(key),
      ) === 'running'
    );
  });
  const tail = content.at(-1);
  const thinking =
    tail?.type === 'data' &&
    tail.name === 'turn-activity' &&
    inputOf(tail.data)?.phase === 'running';
  if (current?.type !== 'tool-call' && !thinking) return null;
  const tool = current?.type === 'tool-call' ? current : undefined;
  const name = tool?.toolName ?? '';
  const input = inputOf(tool?.args);
  const visual =
    name === 'get_ui_contract' ||
    name === 'render_intelligent_ui' ||
    name === 'patch_intelligent_ui' ||
    name === 'render_visualization';
  const { Glyph } = glyphForTool(name, name === 'web_fetch', visual);
  const mark = tool && toolMark(name);
  const inputNodes = Array.isArray(input?.nodes) ? input.nodes : undefined;
  const documentNodes = tool
    ? (surfaces.get(stepKey(id, tool.toolCallId)) ?? inputNodes)
    : undefined;
  const nodeTypes = Array.isArray(documentNodes)
    ? documentNodes.map((node) => inputOf(node)?.type)
    : [];
  const { title, target } = liveActivityText({
    tool,
    name,
    input,
    nodeTypes,
    records,
    content,
    t,
  });
  const line = (
    <TraceLine status="running" className={activityStyles.runHeader}>
      <TraceIcon className={activityStyles.runIcon}>
        <ActivityMark tool={tool} mark={mark} Glyph={Glyph} name={name} />
      </TraceIcon>
      <RunningTitle title={title} />
      {target && (
        <>
          <span className={activityStyles.runDot} aria-hidden>
            ·
          </span>
          <TraceDescription className={`${activityStyles.target} ${activityStyles.runDetail}`}>
            {target}
          </TraceDescription>
        </>
      )}
    </TraceLine>
  );
  // Running work uses the same quiet inline line as its settled form, so
  // completion never introduces a separate surface above the answer.
  return (
    <TraceOutput
      className={`${activityStyles.entry} ${activityStyles.runTrace}`}
      data-status="running"
      data-activity-id="current"
      aria-atomic="true"
    >
      {line}
    </TraceOutput>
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
  if (node?.type !== 'button') {
    return typeof node?.type === 'string' && localPreviewTypes.has(node.type);
  }
  const action = inputOf(node.action);
  return action?.type === 'set' || action?.type === 'increment';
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
  nodes,
  toolRecords,
  visualization,
  t,
}: Readonly<{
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
          <Surface source={surfaceSource(nodes)} tools={toolRecords} />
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
  const run = useContext(ToolRuns).get(props.toolCallId);
  return (
    <>
      {run && (
        <ToolRunTrace
          run={run}
          fileId={props.toolName === 'read_attachment' ? inputOf(props.args)?.fileId : undefined}
        />
      )}
      <ToolResult {...props} />
    </>
  );
}

/* A finished interpreter run reads as one canvas card: a slim header naming
   the runtime, the source on the card plane, then the console output on an
   inset wash — the same three-band shape the reference execution card uses. */
function executionResultRecord(result: unknown): Record<string, unknown> | null {
  return result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
}

function executionResultText(
  result: unknown,
  record: Record<string, unknown> | null,
): string {
  if (typeof result === 'string') return result;
  return typeof record?.text === 'string' ? record.text : '';
}

function ExecutionResultCard({
  result,
  input,
}: Readonly<{
  result: unknown;
  input: Record<string, JsonValue> | undefined;
}>) {
  const code = typeof input?.code === 'string' ? input.code : '';
  const language =
    typeof input?.language === 'string' && input.language.trim() ? input.language.trim() : 'python';
  const record = executionResultRecord(result);
  const text = executionResultText(result, record);
  const message = record && typeof record.message === 'string' ? record.message : '';
  if (!code && !text && !message) return null;
  return (
    <div className={styles.executionCard}>
      <div className={styles.executionHeader}>
        <TerminalIcon size={20} aria-hidden />
        <span className={styles.executionTitle}>{language}</span>
      </div>
      {code ? <pre className={styles.executionCode}>{code}</pre> : null}
      {message ? <p className={styles.executionMessage}>{message}</p> : null}
      {text ? <pre className={styles.executionOutput}>{text}</pre> : null}
    </div>
  );
}

function PendingDrawing({
  input,
}: Readonly<{ input: Record<string, JsonValue> | undefined }>) {
  const drawing = input?.drawing;
  if (typeof drawing !== 'string') return null;
  if (!drawing && input?.exercise !== true) return null;
  const pending = <PendingFigure exercise={input?.exercise === true} />;
  if (!drawing) return pending;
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
  result,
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
  result: unknown;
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
  if (toolName === 'code_interpreter' && state === 'done' && result !== undefined) {
    return <ExecutionResultCard result={result} input={input} />;
  }
  if (showPendingDrawing) return <PendingDrawing input={input} />;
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

function isStandaloneCodeResult(
  toolName: string,
  status: ThreadMessage['status'],
  content: MessageContent,
  toolCallId: string,
): boolean {
  let lastToolCallId: string | undefined;
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const part = content[index];
    if (part?.type === 'tool-call') {
      lastToolCallId = part.toolCallId;
      break;
    }
  }
  return (
    toolName === 'code_interpreter' &&
    status?.type === 'complete' &&
    !content.some((part) => part.type === 'text' && part.text.trim()) &&
    lastToolCallId === toolCallId
  );
}

function standaloneCodeOutput({
  toolName,
  state,
  resultView,
  toolRecords,
  toolCallId,
}: Readonly<{
  toolName: string;
  state: ActivityState;
  resultView: ReactNode;
  toolRecords: unknown[];
  toolCallId: string;
}>): ReactNode {
  if (toolName !== 'code_interpreter' || state !== 'done' || resultView) return null;
  const record = inputOf(toolRecords.find((entry) => toolId(entry) === toolCallId));
  const output = record?.output;
  if (typeof output !== 'string' || !output.trim()) return null;
  if (Array.isArray(record?.artifacts) && record.artifacts.length) return null;
  return <pre className={styles.vizFallback}>{output}</pre>;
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
  const { id, status, content } = useAuiState((state) => state.message);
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
  const resultView = (
    <ToolResultBody
      toolName={toolName}
      result={result}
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
  if (isStandaloneCodeResult(toolName, status, content, toolCallId)) {
    return standaloneCodeOutput({ toolName, state, resultView, toolRecords, toolCallId }) ?? resultView;
  }
  return resultView;
}

type TurnActivityProps = Pick<DataMessagePartProps<TurnObservationPart['data']>, 'id' | 'data'>;

function TurnActivity({ data }: Readonly<TurnActivityProps>) {
  const t = useLanguage();
  const running = useAuiState((state) => state.message.status?.type === 'running');
  const hasToolActivity = useAuiState((state) =>
    state.message.content.some((part) => part.type === 'tool-call'),
  );
  const toolFailed = useAuiState((state) =>
    state.message.content.some((part) => part.type === 'tool-call' && part.isError),
  );
  const sourceEvidence = useOrderedResponsePages().length > 0;
  const summary = data.summary?.trim();
  if (running || data.kind !== 'reasoning' || data.phase === 'running') return null;
  // Sources and tool rows already explain turns with successful web evidence.
  if (hasToolActivity && (!summary || sourceEvidence)) return null;
  const duration = formatDurationMs(data.durationMs);
  const interrupted = data.phase === 'stopped' || data.phase === 'failed';
  if (!summary && !duration && !interrupted) return null;
  let title: string;
  if (data.phase === 'stopped') title = t({ en: 'Thinking stopped', zh: '思考已停止' });
  else if (data.phase === 'failed') title = t({ en: 'Thinking incomplete', zh: '思考未完成' });
  else if (duration) title = t({ en: `Thought for ${duration}`, zh: `思考用时 ${duration}` });
  else title = t({ en: 'Thinking summary', zh: '思考摘要' });
  const line = (
    <TraceLine className={activityStyles.runHeader}>
      <TraceIcon className={activityStyles.runIcon}>
        <ThinkingIcon size={18} />
      </TraceIcon>
      <TraceTitle className={activityStyles.runTitle}>{title}</TraceTitle>
    </TraceLine>
  );
  if (!summary)
    return (
      <Trace className={activityStyles.runTrace} data-turn-summary>
        {line}
      </Trace>
    );
  if (toolFailed)
    return (
      <Trace className={activityStyles.runTrace} data-turn-summary>
        {line}
        <p className={activityStyles.thinkingSummary} dir="auto">
          {summary}
        </p>
      </Trace>
    );
  return (
    <TraceCollapsible className={activityStyles.runTrace} data-turn-summary>
      <TraceCollapsibleTrigger className={activityStyles.runTrigger}>
        {line}
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className={activityStyles.thinkingSummary} dir="auto">
        {summary}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

const parts = {
  Text: MarkdownPart,
  data: { by_name: { 'turn-activity': TurnActivity } },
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
    utterance.onerror = settle;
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
  reading,
  showShare,
  onOpen,
  onShowSources,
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
  reading: boolean;
  showShare: (() => void) | undefined;
  onOpen: () => void;
  onShowSources: () => void;
  t: Translate;
}>) {
  return (
    <Menu position={assistant ? 'bottom-start' : 'bottom-end'} onOpen={onOpen}>
      <Menu.Target>
        <TurnActionButton aria-label={t({ en: 'More actions', zh: '更多操作' })} className={styles.moreAction}>
          <EllipsisIcon size={18} data-no-autosize />
        </TurnActionButton>
      </Menu.Target>
      <Menu.Dropdown
        className={`${styles.messageActionMenu} ${styles.turnMenu}`}
        data-conversation-menu={assistant || undefined}
        data-reply-menu={assistant || undefined}
      >
        {timeLabel && (
          <Menu.Label className={assistant ? styles.replyMenuTime : undefined}>
            <time dateTime={date?.toISOString()}>{timeLabel}</time>
          </Menu.Label>
        )}
        {canRegenerate && (
          <ActionBarPrimitive.Reload asChild>
            <Menu.Item leftSection={<ReloadIcon size={16} />}>{retry}</Menu.Item>
          </ActionBarPrimitive.Reload>
        )}
        {assistant && actions?.reExplain && (
          <Menu.Item leftSection={<BulbIcon size={16} />} onClick={() => actions.reExplain?.(id)}>
            {reExplainLabel}
          </Menu.Item>
        )}
        {!assistant && hasRevisionActions && actions?.branch && <Menu.Divider />}
        {actions?.branch && (
          <Menu.Item leftSection={<BranchIcon size={16} />} onClick={() => actions.branch?.(id)}>
            {branchLabel}
          </Menu.Item>
        )}
        {hasResponseSources && (
          <Menu.Item leftSection={<LibraryIcon size={16} />} onClick={onShowSources}>
            {t({ en: 'View sources', zh: '查看来源' })}
          </Menu.Item>
        )}
        {actions?.remove && (
          <>
            {(hasRevisionActions ||
              actions.branch ||
              hasResponseSources ||
              reading ||
              showShare) && <Menu.Divider />}
            <Menu.Item
              leftSection={<TrashIcon size={16} />}
              color={assistant ? undefined : 'red'}
              className={assistant ? 'text-danger' : undefined}
              onClick={() => actions.remove?.(id)}
            >
              {deleteLabel}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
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
        <TurnActionButton aria-label={feedback} aria-pressed={rating.accepted !== 'none'}>
          {rating.accepted === 'down' ? (
            <ThumbsDownIcon size={18} data-no-autosize />
          ) : (
            <ThumbsUpIcon size={18} data-no-autosize />
          )}
        </TurnActionButton>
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

function readingGlyph(playing: boolean) {
  return playing ? (
    <StopReadingIcon size={18} data-no-autosize />
  ) : (
    <ReadAloudIcon size={18} data-no-autosize />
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
  const speechGlyph = readingGlyph(speech.playing);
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
      reading={reading}
      showShare={showShare}
      onOpen={() => setSourcesOrigin(null)}
      onShowSources={() => setSourcesOrigin('menu')}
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
          aria-pressed={speech.playing}
          onClick={speech.toggle}
        >
          {speechGlyph}
        </TurnActionButton>
      )}
      {showShare && (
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
        const input = inputOf(part.args);
        const saved = Array.isArray(record?.pages) ? record.pages : record?.results;
        const urls = Array.isArray(input?.urls) ? input.urls : [input?.url];
        let metadata: unknown;
        if (Array.isArray(saved)) {
          metadata = saved.filter((page) => inputOf(page)?.ok !== false);
        } else if (record?.url) {
          metadata = [record];
        } else {
          metadata = urls.map((url) => ({ url }));
        }
        return searchSources(metadata);
      }),
    );
    return prioritizeCitedSources(pages, metadata?.custom);
  }, [content, id, metadata?.custom, status, steps, records]);
}

type TraceCall = {
  id: string;
  name: string;
  web: ReturnType<typeof webActivityKind>;
  sites: Set<string>;
  pageCount: number;
  caption: string;
  target: string;
  durationMs: number | undefined;
};

function runTitle(calls: TraceCall[], t: Translate): string {
  const allWeb = calls.every((call) => call.web);
  if (allWeb) {
    const searches = calls.some((call) => call.web === 'search');
    const reads = calls.some((call) => call.web === 'read');
    if (searches) {
      return reads
        ? t({ en: 'Researched the web', zh: '已检索并阅读网页' })
        : t({ en: 'Searched the web', zh: '已搜索网页' });
    }
    const pages = calls.reduce((total, call) => total + call.pageCount, 0);
    return pages <= 1
      ? t({ en: 'Read a web page', zh: '已阅读网页' })
      : t({ en: `Read ${pages} pages`, zh: `已阅读 ${pages} 个网页` });
  }
  if (calls.every((call) => isCodeTool(call.name))) {
    return t({ en: 'Ran code', zh: '已运行代码' });
  }
  if (calls.length === 1) return pastVerbForTool(calls[0].name, t);
  return t({ en: `Used ${calls.length} tools`, zh: `使用了 ${calls.length} 个工具` });
}

function describeRun(calls: TraceCall[], t: Translate): ToolRunView {
  const siteCount = new Set(calls.flatMap((call) => [...call.sites])).size;
  const title = runTitle(calls, t);
  const detailParts: string[] = [];
  if (siteCount) {
    detailParts.push(
      t({
        en: `${siteCount} ${siteCount === 1 ? 'site' : 'sites'}`,
        zh: `${siteCount} 个网站`,
      }),
    );
  } else if (calls.length > 1) {
    detailParts.push(t({ en: `${calls.length} steps`, zh: `${calls.length} 个步骤` }));
  }
  const duration = formatDurationMs(sumDurations(calls.map((call) => call.durationMs)));
  if (duration) detailParts.push(duration);
  return {
    title: calls[0].caption || title,
    detail: detailParts.join(' · '),
    steps: calls.map((call) => {
      const meta: string[] = [];
      if (call.web === 'search' && call.sites.size) {
        meta.push(
          t({
            en: `${call.sites.size} ${call.sites.size === 1 ? 'site' : 'sites'}`,
            zh: `${call.sites.size} 个网站`,
          }),
        );
      }
      const stepDuration = formatDurationMs(call.durationMs);
      if (stepDuration) meta.push(stepDuration);
      return {
        id: call.id,
        Icon: glyphForTool(call.name, Boolean(call.web), false).Glyph,
        title:
          call.caption ||
          (call.web === 'read' && call.pageCount > 1
            ? t({ en: `Read ${call.pageCount} pages`, zh: `已阅读 ${call.pageCount} 个网页` })
            : pastVerbForTool(call.name, t)),
        target: call.caption === call.target ? '' : call.target,
        meta: meta.join(' · '),
      };
    }),
  };
}

const ToolRuns = createContext<ReadonlyMap<string, ToolRunView>>(new Map());

function traceReadData(input: Record<string, JsonValue> | undefined): {
  sites: Set<string>;
  pageCount: number;
} {
  const sites = new Set<string>();
  const urls = Array.isArray(input?.urls) ? input.urls : [input?.url];
  let pageCount = 0;
  for (const url of urls) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue;
    const host = hostOf(url);
    if (host) sites.add(host);
    pageCount += 1;
  }
  return { sites, pageCount: Math.max(pageCount, 1) };
}

function traceWebData(
  web: ReturnType<typeof webActivityKind>,
  result: unknown,
  input: Record<string, JsonValue> | undefined,
): { sites: Set<string>; pageCount: number } | null {
  if (web === 'search') {
    const sites = new Set<string>();
    for (const page of searchSources(result)) if (page.host) sites.add(page.host);
    return sites.size ? { sites, pageCount: 0 } : null;
  }
  if (web === 'read') return traceReadData(input);
  return { sites: new Set<string>(), pageCount: 0 };
}

function traceCallForPart({
  part,
  id,
  status,
  steps,
  surfaces,
  previews,
  recordsById,
}: Readonly<{
  part: ToolCallPart;
  id: string;
  status: ThreadMessage['status'];
  steps: ReadonlyMap<string, ToolTrace>;
  surfaces: ReadonlyMap<string, unknown[]>;
  previews: ReadonlySet<string>;
  recordsById: ReadonlyMap<string, Record<string, JsonValue> | undefined>;
}>): TraceCall | 'break' | null {
  const name = part.toolName;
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
  if (state !== 'done') return 'break';
  const record = recordsById.get(part.toolCallId);
  const input = inputOf(part.args) ?? record;
  const web = webActivityKind(name);
  const webData = traceWebData(web, part.result, input);
  if (!webData) return null;
  const target =
    web || name === 'read_attachment' || name === 'Read' || name === 'read_file'
      ? toolTargetOf(name, input)
      : '';
  const durationMs = typeof record?.durationMs === 'number' ? record.durationMs : undefined;
  return {
    id: part.toolCallId,
    name,
    web,
    sites: webData.sites,
    pageCount: webData.pageCount,
    target,
    durationMs,
    caption: activityCaption(record),
  };
}

type TraceStep = 'flush' | 'skip' | { call: TraceCall; standalone: boolean };

function traceStepForPart({
  part,
  ...context
}: Readonly<{
  part: MessageContent[number];
  id: string;
  status: ThreadMessage['status'];
  steps: ReadonlyMap<string, ToolTrace>;
  surfaces: ReadonlyMap<string, unknown[]>;
  previews: ReadonlySet<string>;
  recordsById: ReadonlyMap<string, Record<string, JsonValue> | undefined>;
}>): TraceStep {
  if (part.type !== 'tool-call') {
    return part.type === 'text' && part.text.trim() ? 'flush' : 'skip';
  }
  if (TOOL_RUN_CARD_EXCLUDED.has(part.toolName)) return 'flush';
  const standalone = part.toolName === 'read_attachment';
  const call = traceCallForPart({ part, ...context });
  if (call === 'break') return 'flush';
  if (!call) return standalone ? 'flush' : 'skip';
  return { call, standalone };
}

// Use the Markdown-safe order from messages.ts. Only adjacent calls share a
// disclosure. Prose, media and individual attachment reads keep their positions.
function useToolRuns() {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const { content, id, status } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const surfaces = useContext(SurfaceIndexContext);
  const previews = useContext(StreamingSurfaceContext);
  return useMemo(() => {
    const runs = new Map<string, ToolRunView>();
    if (readOnly || status?.type === 'incomplete') return runs;
    let calls: TraceCall[] = [];
    const flush = () => {
      if (calls.length) runs.set(calls[0].id, describeRun(calls, t));
      calls = [];
    };
    const recordsById = new Map(records.map((record) => [toolId(record), inputOf(record)]));
    const context = { id, status, steps, surfaces, previews, recordsById };
    for (const part of content) {
      const step = traceStepForPart({ part, ...context });
      if (step === 'flush') {
        flush();
        continue;
      }
      if (step === 'skip') continue;
      if (step.standalone) {
        flush();
        runs.set(step.call.id, describeRun([step.call], t));
        continue;
      }
      calls.push(step.call);
    }
    flush();
    return runs;
  }, [content, id, previews, readOnly, records, status, steps, surfaces, t]);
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
      zh: '部分步骤未完成，已保留可用结果。',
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

// Keep execution metadata local to this answer. Only an incomplete-work notice
// and retry action stay public; step names, arguments, diagnostics and raw
// output are never listed in the transcript.
function ExecutionHistory() {
  const t = useLanguage();
  const { content, id, status, metadata } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const readOnly = useContext(TranscriptReadOnlyContext);
  const last = useAuiState((state) => state.thread.messages.at(-1)?.id === state.message.id);
  const surfaces = useContext(SurfaceIndexContext);
  const previews = useContext(StreamingSurfaceContext);
  const running = status?.type === 'running';
  const byId = new Map(records.map((record) => [toolId(record), inputOf(record)]));
  const history = content.flatMap<{
    outcome: ActivityState | 'empty' | 'partial';
    web: ReturnType<typeof webActivityKind>;
  }>((part) => {
    if (part.type !== 'tool-call') return [];
    const name = part.toolName;
    if (
      ['get_connector_spec', 'get_ui_contract', 'search_connectors', 'read_tool_result'].includes(
        name,
      )
    )
      return [];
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
    const urls = inputOf(part.args)?.urls;
    const expected = Array.isArray(urls) ? new Set(urls).size : 0;
    const received = Array.isArray(pages)
      ? pages.filter((page) => inputOf(page)?.ok !== false).length
      : 0;
    const misses =
      web === 'read' && Array.isArray(pages) && received < Math.max(expected, pages.length);
    const empty = web === 'search' && state === 'done' && Array.isArray(result) && !result.length;
    const outcome = executionOutcome(state, Boolean(misses), received, Boolean(empty));
    return [{ outcome, web }];
  });
  if (!history.length) return null;
  const issues = history.filter((item) => item.outcome !== 'done' && item.outcome !== 'running');
  if (running || !issues.length) return null;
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
  const runs = useToolRuns();
  const partsRoot = useRef<HTMLDivElement>(null);
  const outlineCandidate =
    !running && content.some((part) => part.type === 'text' && /^ {0,3}#{1,3}\s/m.test(part.text));
  return (
    <>
      {outlineCandidate && <AnswerOutline parts={partsRoot} />}
      <div ref={partsRoot} className={activityStyles.parts} data-assistant-parts>
        <ToolRuns.Provider value={runs}>
          <MessagePrimitive.Parts components={parts} />
          {running && <LiveActivity />}
        </ToolRuns.Provider>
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
  // Keep the reading flow uninterrupted within a day; the first user turn
  // always carries a stamp, matching the reference transcript.
  const divider = useAuiState((state) => {
    if (state.message.role !== 'user') return '';
    const created = state.message.createdAt;
    if (!created) return '';
    const rows = state.thread.messages;
    const index = rows.findIndex((row) => row.id === state.message.id);
    if (index < 0) return '';
    if (index === rows.findIndex((row) => row.role === 'user')) return created;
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
              <Marker
                className={styles.waiting}
                label={t({ en: 'Waiting for a response', zh: '正在等待回复' })}
              >
                <MarkerIcon>
                  <ThinkingIcon size={18} />
                </MarkerIcon>
                <MarkerContent className={styles.waitingText} aria-hidden>
                  {t({ en: 'Thinking', zh: '正在思考' })}
                </MarkerContent>
              </Marker>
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
