import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
  type DataMessagePartProps,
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
import { Anchor, Group, Menu, Popover, Stack, Text, VisuallyHidden } from '@mantine/core';
import { Button, type ButtonProps } from '@openai/apps-sdk-ui/components/Button';
import { ShimmerText } from '@openai/apps-sdk-ui/components/ShimmerText';
import { ActionHint } from '../../ui/ActionHint';
import { api } from '../../lib/api';
import { actionMenuSize } from '../../lib/theme';
import { useMediaQuery } from '@mantine/hooks';
import type { VariantInfo } from './useConversation';
import {
  AlertIcon,
  ArrowDownIcon,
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
  ReadAloudIcon,
  ReloadIcon,
  ShareIcon,
  ShareNetworkIcon,
  StopReadingIcon,
  TerminalIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
  WrenchIcon,
  SearchIcon,
  ProjectsIcon,
  LibraryIcon,
  ResearchIcon,
  type UiIcon,
} from '../../ui/icons';
import {
  clipText,
  formatDurationMs,
  sourceCardsOf,
  sumDurations,
  toolTargetOf,
  type SourceCardView,
} from '@socrates/core/toolCardModel';
import { hasScaffoldMarkup } from '@socrates/core/learn';
import { toolInputPreview, toolLabel } from '@socrates/core/toolModel';
import type { JsonValue } from '@socrates/contracts';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage, usePreferences } from '../../lib/language';
import { Skeleton } from '../../ui/Skeleton';
import { useMotionSuppressed } from '../../lib/motionPreference';
import { toolMark } from '../plugins/connectorMarks';
import { PendingFigure } from './PendingFigure';
import { prioritizeCitedSources, stripCitationMarkers, webSourceKey } from './citations';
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
import { activityRuns, webActivityKind, webRun } from './activityRuns';
import {
  quietActivityClusters,
  quietActivityDetailItems,
  quietThoughtKey,
  quietToolKey,
  type QuietActivityCluster,
} from './quietActivity';
import { savedVisualization, streamingSurfaceIds, toolSurfaceIndex } from './surface/toolSurface';
import type { ExecutionResult } from './executionResult';
import type { PreviewConversationFile } from './conversationFiles';
import { MessageFiles, TranscriptFilesProvider, TurnFilesProvider } from './ExecutionArtifacts';
import { AnswerOutline } from './AnswerOutline';
import { FindInConversation } from './FindInConversation';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type TraceLineStatus,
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
import { BrandLoading } from '../../ui/BrandMark';
import styles from './chat.module.css';

const turnAction = {
  color: 'secondary',
  variant: 'ghost',
  size: 'sm',
  iconSize: 'sm',
  uniform: true,
  pill: true,
} as const;

function TurnActionButton({
  'aria-label': label,
  ...props
}: Omit<ButtonProps, keyof typeof turnAction> & { 'aria-label': string }) {
  return (
    <ActionHint
      label={label}
      disabled={props.disabled || props.loading || props['aria-expanded'] === true}
    >
      <Button {...turnAction} {...props} aria-label={label} />
    </ActionHint>
  );
}

const Markdown = lazy(() => import('./Markdown'));
const ScaffoldText = lazy(() => import('./ScaffoldText'));
const WritingCard = lazy(() => import('./WritingCard'));
const RichBlock = lazy(() => import('./RichBlock'));
const CodeBlock = lazy(() => import('../../ui/ai/CodeBlock'));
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
      <Suspense fallback={<Skeleton data-typesetting className={styles.proseSkeleton} />}>
        <ScaffoldText text={text} />
      </Suspense>
    );
  }
  /* Search markers are model noise in an answer; a user's own brackets stay. */
  return (
    <Suspense fallback={<Skeleton data-typesetting className={styles.proseSkeleton} />}>
      <Markdown preprocess={role === 'assistant' ? stripCitationMarkers : undefined} />
    </Suspense>
  );
}

type ActivityState = 'running' | 'done' | 'error' | 'stopped' | 'unreturned';

const InlineActivityContext = createContext<{
  runs: ReturnType<typeof activityRuns>;
  promotedSourceKeys?: ReadonlySet<string>;
  waitingFor?: string;
  inspections?: ReadonlyMap<string, boolean>;
}>({ runs: new Map() });

/* Quiet work (reasoning plus web evidence lookup) is one living process while
   it runs and one compact audit trail once the answer arrives. Artifact tools
   never enter this index: their output must remain at its own prose boundary. */
const QuietActivityContext = createContext<Map<string, QuietActivityCluster> | null>(null);
const ActivityInspectionContext = createContext<
  ((key: string, open: boolean | undefined, hasFocus?: boolean) => void) | null
>(null);

/* Connector results and model-written tool summaries often carry Markdown
   (headings, bullets, links or math) inside one plain string. Console output
   stays preformatted; only clear prose markup takes the rich path. */
const TOOL_MARKDOWN_HINT =
  /(?:^|\n)\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s)|\[[^\]\n]+\]\([^)\n]+\)|\|[^\n]+\||(?:\*\*|__|~~|\x60)/;
function markdownToolResult(text: string) {
  return MATH_HINT.test(text) || TOOL_MARKDOWN_HINT.test(text);
}

function InlineToolText({ text }: Readonly<{ text: string }>) {
  if (!markdownToolResult(text)) return <>{text}</>;
  return (
    <Suspense fallback={text}>
      <RichBlock inline text={text} />
    </Suspense>
  );
}

/** Trace reports the work a line stands for; a finished or stopped row says so in its title. */
function lineStatus(state: ActivityState): TraceLineStatus | undefined {
  if (state === 'running') return 'running';
  if (state === 'error') return 'error';
  return state === 'unreturned' ? 'pending' : undefined;
}

/** The same Trace line for a status, a summary and a tool. Only real details
 * add a trigger, so unfinished work doesn't expose an empty disclosure. */
function ActivityRow({
  id,
  state = 'done',
  icon,
  title,
  target,
  status,
  detail,
  quiet = false,
  inspectionKey,
}: Readonly<{
  id?: string;
  state?: ActivityState;
  icon: ReactNode;
  title: ReactNode;
  target?: string;
  status?: string;
  detail?: ReactNode;
  quiet?: boolean;
  inspectionKey?: string;
}>) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const inspection = useContext(ActivityInspectionContext);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!inspectionKey) return;
    const row = trigger.current?.closest('[data-activity-id]');
    inspection?.(inspectionKey, next, row?.contains(document.activeElement) ?? false);
  };
  const line = (
    <>
      <TraceIcon>{icon}</TraceIcon>
      <TraceTitle className={activityStyles.title}>
        {state === 'running' && typeof title === 'string' ? (
          <ShimmerText as="span" className={activityStyles.label}>
            {title}
          </ShimmerText>
        ) : (
          <span className={activityStyles.label}>{title}</span>
        )}
        {target && (
          <TraceDescription className={activityStyles.target} title={target}>
            {target}
          </TraceDescription>
        )}
      </TraceTitle>
      {status && <TraceDescription aria-live="polite">{status}</TraceDescription>}
    </>
  );
  return (
    <Trace
      className={activityStyles.entry}
      data-status={state}
      data-activity-id={id}
      data-quiet-cluster={quiet || undefined}
    >
      {detail ? (
        <TraceCollapsible
          open={open}
          onOpenChange={changeOpen}
          onBlur={(event) => {
            if (inspectionKey && !event.currentTarget.contains(event.relatedTarget))
              inspection?.(inspectionKey, undefined);
          }}
          onKeyDown={(event) => {
            if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
            event.stopPropagation();
            changeOpen(false);
            trigger.current?.focus({ preventScroll: true });
            trigger.current?.scrollIntoView({ block: 'nearest' });
          }}
        >
          <TraceCollapsibleTrigger ref={trigger}>
            <TraceLine status={lineStatus(state)}>{line}</TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent className={activityStyles.details}>
            <div className={activityStyles.detailFlow}>{detail}</div>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      ) : (
        <TraceLine status={lineStatus(state)}>{line}</TraceLine>
      )}
    </Trace>
  );
}

function reasoningState(data: TurnObservationPart['data']): ActivityState {
  return data.phase === 'failed'
    ? 'error'
    : data.phase === 'stopped' || data.phase === 'running'
      ? data.phase
      : 'done';
}

type ReasoningActivityProps = Pick<
  DataMessagePartProps<TurnObservationPart['data']>,
  'id' | 'data'
>;

function ReasoningRow({ id, data }: Readonly<ReasoningActivityProps>) {
  const t = useLanguage();
  const { durationMs, summary, kind } = data;
  const state = reasoningState(data);
  let label: string;
  if (kind === 'synthesis') {
    label =
      state === 'running'
        ? t({ en: 'Preparing the response', zh: '正在整理回复' })
        : t({ en: 'Preparing the response', zh: '整理回复' });
  } else {
    label =
      state === 'running'
        ? t({ en: 'Thinking', zh: '正在思考' })
        : t({ en: 'Thoughts', zh: '思考' });
    const duration = elapsedLabel(durationMs, t);
    if (state === 'done' && duration)
      label = t({ en: `Thought for ${duration}`, zh: `思考了 ${duration}` });
  }
  return (
    <ActivityRow
      id={id}
      inspectionKey={typeof id === 'string' ? quietThoughtKey(id) : undefined}
      state={state}
      title={label}
      icon={
        <BulbIcon
          size={16}
          className={state === 'running' ? styles.toolGlyphRunning : undefined}
          aria-hidden
        />
      }
      status={state === 'running' || state === 'done' ? undefined : toolCaption(state, t)}
      detail={
        summary && (
          <div className={styles.reasoningBody}>
            <Suspense fallback={<Skeleton className={styles.proseSkeleton} />}>
              <RichBlock text={summary} />
            </Suspense>
          </div>
        )
      }
    />
  );
}

function Reasoning(props: Readonly<ReasoningActivityProps>) {
  const clusters = useContext(QuietActivityContext);
  const key = typeof props.id === 'string' ? quietThoughtKey(props.id) : '';
  const cluster = key ? clusters?.get(key) : undefined;
  if (cluster) return <QuietActivityClusterEntry cluster={cluster} ownerKey={key} />;
  return <ReasoningRow {...props} />;
}

const toolNames = {
  github_list_repos: { en: 'Search GitHub repositories', zh: '搜索 GitHub 仓库' },
  notion_search_pages: { en: 'Search Notion pages', zh: '搜索 Notion 页面' },
  zotero_search: { en: 'Search Zotero library', zh: '检索 Zotero 文献库' },
  search_connectors: { en: 'Find available tools', zh: '查找可用工具' },
  get_connector_spec: { en: 'Read tool instructions', zh: '读取工具说明' },
  get_ui_contract: { en: 'Read component requirements', zh: '读取组件规范' },
  read_tool_result: { en: 'Read previous result', zh: '读取先前结果' },
  create_site: { en: 'Create website', zh: '创建网站' },
  schedule_task: { en: 'Schedule task', zh: '设置定时任务' },
  start_deep_research: { en: 'Deep research', zh: '深度调研' },
  save_memory: { en: 'Save memory', zh: '保存记忆' },
  image_search: { en: 'Search images', zh: '搜索图片' },
  gitee_list_repos: { en: 'Search Gitee repositories', zh: '搜索 Gitee 仓库' },
  web_search: { en: 'Web search', zh: '搜索网页' },
  web_fetch: { en: 'Read page', zh: '阅读网页' },
  read_attachment: { en: 'Read file', zh: '读取文件' },
  code_interpreter: { en: 'Run code', zh: '运行代码' },
  create_document: { en: 'Draft document', zh: '创建文档' },
  arxiv_search: { en: 'Search arXiv', zh: '搜索 arXiv' },
  render_intelligent_ui: { en: 'Create interactive view', zh: '创建交互视图' },
  patch_intelligent_ui: { en: 'Update interactive view', zh: '更新交互视图' },
  render_visualization: { en: 'Visualization', zh: '可视化' },
  update_knowledge_map: { en: 'Updating knowledge network', zh: '更新知识网络' },
} as const;

function knownTool(name: string) {
  return Object.hasOwn(toolNames, name) ? toolNames[name as keyof typeof toolNames] : undefined;
}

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

function unpromotedPages(
  sources: readonly LinkedSource[],
  promotedSourceKeys: ReadonlySet<string> | undefined,
) {
  if (!promotedSourceKeys) return [...sources];
  return sources.filter((source) => !promotedSourceKeys.has(sourcePageKey(source.url)));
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

function SiteMark({ source }: Readonly<{ source: SourceCardView }>) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={styles.siteMark} aria-hidden>
      {failed || !source.favicon ? (
        source.monogram
      ) : (
        <img
          src={source.favicon}
          loading="lazy"
          decoding="async"
          alt=""
          onError={() => setFailed(true)}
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
    <div className={styles.sourceScroll}>
      <SourceList sources={pages} />
    </div>
  );
}

type SourcesOrigin = 'trigger' | 'menu' | null;

function ResponseSources({
  pages,
  origin,
  setOrigin,
}: Readonly<{
  pages: LinkedSource[];
  origin: SourcesOrigin;
  setOrigin: (origin: SourcesOrigin) => void;
}>) {
  const t = useLanguage();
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
  const count =
    pages.length === 1
      ? t({ en: '1 source', zh: '1 个来源' })
      : t({ en: `${pages.length} sources`, zh: `${pages.length} 个来源` });
  return (
    <Popover
      position="top-end"
      opened={origin !== null}
      onChange={(opened) => setOrigin(opened ? 'trigger' : null)}
      trapFocus={origin === 'menu'}
      returnFocus={origin === 'menu'}
      width={320}
      offset={8}
      floatingStrategy="fixed"
      middlewares={{ shift: { padding: 12 }, flip: { padding: 8 }, size: { padding: 8 } }}
    >
      <Popover.Target>
        <button
          ref={trigger}
          type="button"
          className={styles.responseSourcesTrigger}
          aria-label={count}
          onClick={() => setOrigin(origin === null ? 'trigger' : null)}
          onKeyDown={directSourceKeys}
        >
          <span className={activityStyles.sites} aria-hidden>
            {[...sites.values()].map((site) => (
              <SiteMark source={site} key={site.host} />
            ))}
          </span>
          <span>{t({ en: 'Sources', zh: '来源' })}</span>
        </button>
      </Popover.Target>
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

function prettyArgs(args: unknown, argsText: string | undefined) {
  /* A row that only kept the raw argument text shows that text, not the
     escaped string wrapped around it. */
  if (args && typeof args === 'object' && Object.keys(args).length === 1) {
    const raw = (args as Record<string, unknown>).__raw;
    if (typeof raw === 'string' && raw.trim()) return raw;
  }
  if (args && typeof args === 'object' && Object.keys(args).length > 0) {
    try {
      return JSON.stringify(args, null, 2);
    } catch {
      // empty-catch: intentional — a cyclic or otherwise unserialisable preview falls back to raw text.
    }
  }
  return argsText && argsText !== '{}' ? argsText : '';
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
      className={styles.toolSkeleton}
      data-compact={compact || undefined}
      aria-label={label}
    >
      <VisuallyHidden>{label}</VisuallyHidden>
      <Skeleton className={styles.toolSkeletonTitle} aria-hidden />
      {chart ? <Skeleton className={styles.toolSkeletonStage} aria-hidden /> : null}
      <Skeleton className={styles.toolSkeletonLine} data-width="86" aria-hidden />
      {!compact && <Skeleton className={styles.toolSkeletonLine} data-width="64" aria-hidden />}
    </output>
  );
}

type ToolTrace = { phase?: string; startedAt?: number; endedAt?: number; durationMs?: number };
const ToolTraceContext = createContext(new Map<string, ToolTrace>());
const toolActivityId = (toolCallId: string) => 'activity:tool:' + toolCallId;

function toolTraceIndex(messages?: StoredMessage[]) {
  const steps = new Map<string, ToolTrace>();
  for (const message of messages ?? []) {
    if (message.role !== 'assistant') continue;
    const id = messageId(message);
    for (const call of message.toolCalls ?? []) {
      const record = inputOf(call);
      if (!record) continue;
      const phase =
        record.status === 'cancelled' || record.status === 'stopped' ? 'stopped' : undefined;
      const durationMs = typeof record.durationMs === 'number' ? record.durationMs : undefined;
      if (phase || durationMs != null) steps.set(stepKey(id, toolId(call)), { phase, durationMs });
    }
    for (const entry of message.turnRuntime?.activities ?? []) {
      if (entry.kind !== 'tool' || !entry.toolCallId) continue;
      const { startedAt, endedAt } = entry;
      const key = stepKey(id, entry.toolCallId);
      const previous = steps.get(key);
      const durationMs =
        startedAt != null && endedAt != null && endedAt > startedAt
          ? endedAt - startedAt
          : previous?.durationMs;
      steps.set(key, { phase: previous?.phase ?? entry.phase, startedAt, endedAt, durationMs });
    }
  }
  return steps;
}

function Tool(props: ToolCallMessagePartProps) {
  const kind = webActivityKind(props.toolName);
  if (kind === 'search') return <SearchActivity toolCallId={props.toolCallId} />;
  if (kind === 'read') return <ReadActivity toolCallId={props.toolCallId} />;
  return <ToolRow {...props} />;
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
  github_list_repos: { en: 'Searching GitHub', zh: '正在搜索 GitHub' },
  gitee_list_repos: { en: 'Searching Gitee', zh: '正在搜索 Gitee' },
  render_visualization: { en: 'Drawing the figure', zh: '正在绘制图形' },
  code_interpreter: { en: 'Running code', zh: '正在运行代码' },
  read_attachment: { en: 'Reading file', zh: '正在读取文件' },
  image_search: { en: 'Searching for images', zh: '正在搜索图片' },
  render_intelligent_ui: { en: 'Creating interactive view', zh: '正在生成交互视图' },
  patch_intelligent_ui: { en: 'Updating interactive view', zh: '正在更新交互视图' },
  start_deep_research: { en: 'Starting deep research', zh: '正在启动深度调研' },
  update_knowledge_map: { en: 'Updating knowledge network', zh: '正在更新知识网络' },
} as const;

const DONE_TITLES = {
  github_list_repos: { en: 'Searched GitHub', zh: '已搜索 GitHub' },
  gitee_list_repos: { en: 'Searched Gitee', zh: '已搜索 Gitee' },
  render_visualization: { en: 'Drew the figure', zh: '已绘制图形' },
  code_interpreter: { en: 'Ran code', zh: '已运行代码' },
  read_attachment: { en: 'Read file', zh: '已读取文件' },
  save_memory: { en: 'Memory saved', zh: '已保存记忆' },
  schedule_task: { en: 'Task scheduled', zh: '已设置定时任务' },
  create_document: { en: 'Document drafted', zh: '已起草文档' },
  image_search: { en: 'Image search', zh: '已搜索图片' },
  render_intelligent_ui: { en: 'Created interactive view', zh: '已创建交互视图' },
  patch_intelligent_ui: { en: 'Updated interactive view', zh: '已更新交互视图' },
  get_ui_contract: { en: 'Component requirements loaded', zh: '已读取组件规范' },
  web_fetch: { en: 'Read page', zh: '已阅读网页' },
} as const;

function toolTitle({
  state,
  descriptiveName,
  toolName,
  t,
}: Readonly<{
  state?: ActivityState;
  descriptiveName: { en: string; zh: string } | undefined;
  toolName: string;
  t: Translate;
}>) {
  if (state === 'done' && Object.hasOwn(DONE_TITLES, toolName)) {
    return t(DONE_TITLES[toolName as keyof typeof DONE_TITLES]);
  }
  if (toolName === 'update_knowledge_map') {
    if (state === 'error')
      return t({ en: 'Knowledge network update failed', zh: '知识网络更新失败' });
    if (state === 'stopped')
      return t({ en: 'Knowledge network update stopped', zh: '已停止更新知识网络' });
    if (state === 'done') return t({ en: 'Knowledge network updated', zh: '知识网络已更新' });
    return t({ en: 'Knowledge network update', zh: '更新知识网络' });
  }
  if (descriptiveName) return t(descriptiveName);
  if (
    !toolName ||
    toolName === 'Tool' ||
    toolName === 'unknown_tool' ||
    Object.hasOwn(Object.prototype, toolName)
  ) {
    return t({ en: 'Tool request', zh: '工具请求' });
  }
  return toolLabel(toolName);
}

function glyphForTool(toolName: string, web: boolean, visualTool: boolean): { Glyph: UiIcon } {
  if (toolName === 'start_deep_research') return { Glyph: ResearchIcon };
  if (web) return { Glyph: GlobeIcon };
  if (visualTool) return { Glyph: DiagramIcon };
  if (/code_interpreter|bash|terminal|shell|execute/.test(toolName)) return { Glyph: TerminalIcon };
  if (/search|find/.test(toolName)) return { Glyph: SearchIcon };
  if (/file|directory|attachment/.test(toolName)) return { Glyph: ProjectsIcon };
  if (/read|library/.test(toolName)) return { Glyph: LibraryIcon };
  return { Glyph: WrenchIcon };
}

function toolCaption(state: ActivityState, t: Translate) {
  if (state === 'error') return t({ en: 'Failed', zh: '失败' });
  if (state === 'stopped') return t({ en: 'Stopped', zh: '已停止' });
  if (state === 'unreturned') return t({ en: 'No result', zh: '未返回结果' });
  if (state === 'running') return t({ en: 'Running', zh: '执行中' });
  return '';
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

function elapsedLabel(ms: number | undefined, t: Translate) {
  if (!ms || ms < 1000) return '';
  const time = formatDurationMs(ms);
  return t({ en: time, zh: time.replace('m', ' 分').replace('s', ' 秒') });
}

/** `12.4k` for compact char counts in a tool summary. */
function compactChars(n: number) {
  return n >= 10_000
    ? `${Math.round(n / 1000)}k`
    : n >= 1000
      ? `${(n / 1000).toFixed(1)}k`
      : String(n);
}

/** schedule_task's result output is a JSON string {id,title,frequency,…}. */
function scheduledTaskTarget(result: unknown) {
  const output =
    result && typeof result === 'object' ? (result as { output?: unknown }).output : null;
  if (typeof output !== 'string' || !output) return '';
  try {
    const parsed = JSON.parse(output) as { title?: unknown; frequency?: unknown };
    const title = typeof parsed?.title === 'string' ? clipText(parsed.title, 32) : '';
    const frequency = typeof parsed?.frequency === 'string' ? parsed.frequency : '';
    return [title, frequency].filter(Boolean).join(' · ');
  } catch {
    return '';
  }
}

// Adjacent requests may run concurrently. Show their wall-clock span, not a
// sum or the duration of the entire answer. No complete ranges, no estimate.
function searchDuration(steps: (ToolTrace | undefined)[]) {
  if (steps.length === 1) return steps[0]?.durationMs;
  let start = Infinity;
  let end = -Infinity;
  for (const step of steps) {
    if (step?.startedAt == null || step.endedAt == null || step.endedAt < step.startedAt) return;
    start = Math.min(start, step.startedAt);
    end = Math.max(end, step.endedAt);
  }
  return end - start;
}

/** Web errors are inputs to recovery, not conversation history. A user-requested stop is not an error. */
function visibleWebState(state: ActivityState) {
  return state === 'done' || state === 'running' || state === 'stopped';
}

function SearchActivity({ toolCallId }: Readonly<{ toolCallId: string }>) {
  const t = useLanguage();
  const steps = useContext(ToolTraceContext);
  const { id, status } = useAuiState((state) => state.message);
  const { runs, promotedSourceKeys, waitingFor, inspections } = useContext(InlineActivityContext);
  const alreadyReading = inspections?.get(quietToolKey(toolCallId));
  const cluster = useContext(QuietActivityContext)?.get(quietToolKey(toolCallId));

  const run = webRun(runs, toolCallId, 'search');
  if (!run.length) return null;
  if (cluster) {
    return <QuietActivityClusterEntry cluster={cluster} ownerKey={quietToolKey(toolCallId)} />;
  }
  const searches = run
    .map((part) => {
      const timing = steps.get(stepKey(id, part.toolCallId));
      const input = inputOf(part.args);
      return {
        id: part.toolCallId,
        timing,
        sources: searchSources(part.result),
        query:
          toolInputPreview(part.toolName, input) ||
          toolTargetOf(part.toolName, input) ||
          t(part.toolName === 'arxiv_search' ? toolNames.arxiv_search : toolNames.web_search),
        state: toolState(part.result, part.isError, timing, status),
      };
    })
    .filter(({ state }) => visibleWebState(state));
  // A retry can arrive after the failed attempt. Keep the same trigger and
  // focus until the next part arrives, without surfacing server diagnostics.
  const waiting = !searches.length && run.at(-1)?.toolCallId === waitingFor;
  if (!searches.length && !waiting) return null;

  const pages = uniquePages(
    searches.flatMap((search) => (search.state === 'done' ? search.sources : [])),
  );
  const visiblePages = unpromotedPages(pages, alreadyReading ? undefined : promotedSourceKeys);
  const pending = waiting || searches.some(({ state }) => state === 'running');
  const stopped = !pending && searches.every(({ state }) => state === 'stopped');
  const state = pending ? 'running' : stopped ? 'stopped' : 'done';
  const title = waiting
    ? t({ en: 'Waiting for results', zh: '正在等待结果' })
    : pending
      ? t({ en: 'Searching the web', zh: '正在搜索网页' })
      : stopped
        ? t({ en: 'Search stopped', zh: '搜索已停止' })
        : t({ en: 'Web search', zh: '网页搜索' });
  return (
    <ActivityRow
      id={toolActivityId(toolCallId)}
      inspectionKey={quietToolKey(toolCallId)}
      state={state}
      title={title}
      status={
        pending || stopped
          ? undefined
          : elapsedLabel(searchDuration(searches.map(({ timing }) => timing)), t)
      }
      icon={<ToolSummaryIcon isError={false} running={pending} Glyph={SearchIcon} />}
      detail={
        !stopped && (
          <div className={styles.searchStep}>
            {waiting && (
              <TraceLine>{t({ en: 'No pages returned yet.', zh: '暂未返回网页。' })}</TraceLine>
            )}
            {visiblePages.length > 0 && <SourceList sources={visiblePages} />}
            {searches
              .filter(
                (search) =>
                  search.state === 'running' ||
                  (((!alreadyReading && promotedSourceKeys) || !pages.length) && search.state === 'done'),
              )
              .map((search) => (
                <TraceLine key={search.id}>
                  <TraceTitle>{search.query}</TraceTitle>
                </TraceLine>
              ))}
          </div>
        )
      }
    />
  );
}

function ReadActivity({ toolCallId }: Readonly<{ toolCallId: string }>) {
  const t = useLanguage();
  const { id, status } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  const records = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const { runs, promotedSourceKeys, waitingFor, inspections } = useContext(InlineActivityContext);
  const alreadyReading = inspections?.get(quietToolKey(toolCallId));
  const cluster = useContext(QuietActivityContext)?.get(quietToolKey(toolCallId));
  const run = webRun(runs, toolCallId, 'read');
  if (!run.length) return null;
  if (cluster) {
    return <QuietActivityClusterEntry cluster={cluster} ownerKey={quietToolKey(toolCallId)} />;
  }

  const pages = new Map<string, LinkedSource>();
  const visibleStates: ActivityState[] = [];
  for (const part of run) {
    const record = inputOf(records.find((entry) => toolId(entry) === part.toolCallId));
    const state = toolState(
      part.result,
      part.isError,
      steps.get(stepKey(id, part.toolCallId)),
      status,
    );
    if (!visibleWebState(state)) continue;
    visibleStates.push(state);
    if (state !== 'done') continue;
    const input = inputOf(part.args);
    const fallbackUrls = Array.isArray(input?.urls) ? input.urls : [input?.url];
    const savedPages = Array.isArray(record?.pages) ? record.pages : record?.results;
    const metadata =
      Array.isArray(savedPages) && savedPages.length
        ? savedPages.map(inputOf)
        : typeof record?.url === 'string' && state === 'done'
          ? [record]
          : fallbackUrls.map((url) => ({ url, title: undefined, ok: undefined }));
    for (const page of metadata) {
      // Reuse the search source projection for safe links and theme-aware favicons.
      const [source] = searchSources(page && page.ok !== false ? [page] : []);
      if (!source) continue;
      const key = new URL(source.url);
      key.hash = '';
      pages.set(key.href, source);
    }
  }
  const waiting = !visibleStates.length && run.at(-1)?.toolCallId === waitingFor;
  if (!visibleStates.length && !waiting) return null;
  const sources = [...pages.values()];
  const visibleSources = unpromotedPages(sources, alreadyReading ? undefined : promotedSourceKeys);
  const pending = waiting || visibleStates.includes('running');
  const stopped = !pending && visibleStates.every((state) => state === 'stopped');
  const count = sources.length;
  const title = waiting
    ? t({ en: 'Waiting for results', zh: '正在等待结果' })
    : pending
      ? t({ en: 'Reading pages', zh: '正在阅读网页' })
      : stopped
        ? t({ en: 'Reading stopped', zh: '已停止阅读' })
        : count
          ? t({
              en: `Read ${count} ${count === 1 ? 'page' : 'pages'}`,
              zh: `已阅读 ${count} 个网页`,
            })
          : t({ en: 'Read pages', zh: '阅读网页' });
  return (
    <ActivityRow
      id={toolActivityId(toolCallId)}
      inspectionKey={quietToolKey(toolCallId)}
      state={pending ? 'running' : stopped ? 'stopped' : 'done'}
      title={title}
      icon={<ToolSummaryIcon isError={false} running={pending} Glyph={GlobeIcon} />}
      detail={visibleSources.length > 0 && <SourceList sources={visibleSources} />}
    />
  );
}

function QuietActivityClusterEntry({
  cluster,
  ownerKey,
}: Readonly<{ cluster: QuietActivityCluster; ownerKey: string }>) {
  if (ownerKey !== cluster.firstKey) return null;
  return <QuietActivityClusterView cluster={cluster} />;
}

/* The collapsed row names the current act while work is live. Once the answer
   owns the reading surface, the same row becomes a durable time-and-evidence
   audit instead of a row of implementation fragments. */
function QuietActivityClusterView({ cluster }: Readonly<{ cluster: QuietActivityCluster }>) {
  const t = useLanguage();
  const steps = useContext(ToolTraceContext);
  const { id, status } = useAuiState((state) => state.message);
  const { runs } = useContext(InlineActivityContext);
  const metrics = cluster.items.map((item) => {
    if (item.kind === 'thought' && item.part.type === 'data') {
      const data = item.part.data as TurnObservationPart['data'];
      return { item, state: reasoningState(data), durationMs: data.durationMs };
    }
    if (item.part.type !== 'tool-call') {
      return { item, state: 'unreturned' as ActivityState, durationMs: undefined };
    }
    const kind = item.kind === 'read' ? 'read' : 'search';
    const run = webRun(runs, item.part.toolCallId, kind);
    const entries = run.map((part) => {
      const timing = steps.get(stepKey(id, part.toolCallId));
      return {
        timing,
        state: toolState(part.result, part.isError, timing, status),
      };
    });
    const visible = entries.filter(({ state }) => visibleWebState(state));
    const pending = visible.some(({ state }) => state === 'running');
    const stopped = visible.length > 0 && visible.every(({ state }) => state === 'stopped');
    return {
      item,
      state: visible.length
        ? pending
          ? ('running' as ActivityState)
          : stopped
            ? ('stopped' as ActivityState)
            : ('done' as ActivityState)
        : null,
      durationMs: searchDuration(entries.map(({ timing }) => timing)),
    };
  });
  const visibleMetrics = metrics.filter((metric) => metric.state !== null);
  if (!visibleMetrics.length) return null;
  const running = visibleMetrics.find(({ state }) => state === 'running');
  const state: ActivityState = running
    ? 'running'
    : visibleMetrics.some(({ state }) => state === 'error')
      ? 'error'
      : visibleMetrics.every(({ state }) => state === 'stopped')
        ? 'stopped'
        : 'done';
  const totalMs = sumDurations(metrics.map(({ durationMs }) => durationMs)) ?? undefined;
  const elapsed = elapsedLabel(totalMs, t);
  const detailItems = quietActivityDetailItems(cluster.items);
  const kinds = new Set(metrics.map(({ item }) => item.kind));
  const onlyKind = kinds.size === 1 ? metrics[0]?.item.kind : undefined;
  let title: string;
  if (state === 'running') {
    if (running?.item.kind === 'search') {
      title = t({ en: 'Searching the web', zh: '正在搜索网页' });
    } else if (running?.item.kind === 'read') {
      title = t({ en: 'Reading pages', zh: '正在阅读网页' });
    } else if (
      running?.item.part.type === 'data' &&
      (running.item.part.data as TurnObservationPart['data']).kind === 'synthesis'
    ) {
      title = t({ en: 'Preparing the response', zh: '正在整理回复' });
    } else {
      title = t({ en: 'Thinking', zh: '正在思考' });
    }
  } else if (state === 'error') {
    title = t({ en: 'Work interrupted', zh: '工作中断' });
  } else if (state === 'stopped') {
    title = t({ en: 'Work stopped', zh: '工作已停止' });
  } else if (elapsed) {
    title = t({ en: `Worked for ${elapsed}`, zh: `工作了 ${elapsed}` });
  } else {
    title = t({ en: 'Work details', zh: '工作过程' });
  }
  return (
    <ActivityRow
      quiet
      id={`activity:quiet:${cluster.firstKey}`}
      state={state}
      title={title}
      icon={
        onlyKind === 'thought' ? (
          <BulbIcon
            size={16}
            className={state === 'running' ? styles.toolGlyphRunning : undefined}
            aria-hidden
          />
        ) : onlyKind === 'search' || onlyKind === 'read' ? (
          <ToolSummaryIcon
            isError={false}
            running={state === 'running'}
            Glyph={onlyKind === 'search' ? SearchIcon : GlobeIcon}
          />
        ) : (
          <SearchIcon
            size={16}
            className={state === 'running' ? styles.toolGlyphRunning : undefined}
            aria-hidden
          />
        )
      }
      status={state === 'done' || state === 'running' ? undefined : toolCaption(state, t)}
      detail={
        <div className={activityStyles.clusterSteps}>
          <QuietActivityContext.Provider value={null}>
            {detailItems.map((item) => {
              if (item.kind === 'thought' && item.part.type === 'data') {
                const partId = typeof item.part.id === 'string' ? item.part.id : item.key;
                return (
                  <Reasoning
                    key={item.key}
                    id={partId}
                    data={item.part.data as TurnObservationPart['data']}
                  />
                );
              }
              if (item.part.type !== 'tool-call') return null;
              return item.kind === 'read' ? (
                <ReadActivity key={item.key} toolCallId={item.part.toolCallId} />
              ) : (
                <SearchActivity key={item.key} toolCallId={item.part.toolCallId} />
              );
            })}
          </QuietActivityContext.Provider>
        </div>
      }
    />
  );
}

/** The drill-down a single call exposes inside its row — a rejection
 *  explanation, the discovery matches, or the input/output blocks. Shared by
 *  the standalone row and the run-group steps so folding calls into one
 *  segment never costs the audit trail the row used to carry. */
function toolDetailView({
  toolName,
  args,
  argsText,
  input,
  result,
  state,
  record,
  detailsSuppressed,
  t,
}: Readonly<{
  toolName: string;
  args: unknown;
  argsText?: string;
  input: Record<string, JsonValue> | undefined;
  result: unknown;
  state: ActivityState;
  record: Record<string, JsonValue> | undefined;
  detailsSuppressed?: boolean;
  t: Translate;
}>): ReactNode {
  const executionTool = toolName === 'code_interpreter';
  const execution = executionTool ? (result as ExecutionResult | undefined) : undefined;
  const spec = toolName === 'get_connector_spec';
  const discovery = toolName === 'search_connectors';
  const knowledgeMapUpdate = toolName === 'update_knowledge_map';
  const unknown = (record?.errorCode ?? record?.error) === 'unknown_tool';
  const rejection = state === 'error' && rejectionNote(record, t);
  const matches = discovery && state === 'done' ? discoveryMatches(result) : undefined;
  const hasInput = Boolean(
    (input && Object.keys(input).length) || (argsText?.trim() && argsText !== '{}'),
  );
  const hasOutput = execution
    ? Boolean(execution.text || execution.message)
    : result != null && result !== '';
  const note =
    rejection ||
    (toolName === 'image_search' && state === 'error'
      ? t({ en: 'Image search is unavailable.', zh: '暂时无法搜索图片。' })
      : state === 'error' && !hasOutput && typeof record?.userMessage === 'string'
        ? record.userMessage
        : '');
  if (note)
    return (
      <>
        <Text size="sm">{note}</Text>
        {unknown && toolName !== 'unknown_tool' && (
          <Text size="xs" c="dimmed" className={activityStyles.outcome}>
            {t({ en: 'Requested name', zh: '请求的工具名' })} · {toolName}
          </Text>
        )}
      </>
    );
  if (matches?.length)
    return (
      <ul className={activityStyles.matches}>
        {matches.map((name) => {
          const { Glyph } = glyphForTool(
            name,
            false,
            name === 'render_intelligent_ui' || name === 'patch_intelligent_ui',
          );
          return (
            <li key={name}>
              <Glyph size={16} aria-hidden />
              {toolTitle({ descriptiveName: knownTool(name), toolName: name, t })}
            </li>
          );
        })}
      </ul>
    );
  const hasDetails =
    toolName !== 'start_deep_research' &&
    (knowledgeMapUpdate ||
      (!detailsSuppressed && Boolean(hasOutput || (hasInput && executionTool))));
  if (hasDetails && !spec && !discovery) {
    return (
      <ToolDetails
        args={args}
        argsText={argsText}
        input={input}
        result={result}
        execution={execution}
        state={state}
        knowledgeMapUpdate={knowledgeMapUpdate}
        executionTool={executionTool}
      />
    );
  }
  return null;
}

const surfaceSources = new WeakMap<unknown[], string>();
function surfaceSource(nodes: unknown[]) {
  const cached = surfaceSources.get(nodes);
  if (cached) return cached;
  const source = JSON.stringify({ version: 1, nodes });
  surfaceSources.set(nodes, source);
  return source;
}

function StreamingToolPreview({
  nodes,
  toolRecords,
}: Readonly<{ nodes: unknown[]; toolRecords: unknown[] }>) {
  return (
    <div inert aria-busy="true" className={styles.surfacePreview}>
      <TranscriptReadOnlyContext.Provider value>
        <Suspense fallback={<PendingFigure />}>
          <Surface source={surfaceSource(nodes)} tools={toolRecords} />
        </Suspense>
      </TranscriptReadOnlyContext.Provider>
    </div>
  );
}

function ToolSummaryIcon({
  isError,
  running,
  markUrl,
  Glyph,
}: Readonly<{
  isError: boolean | undefined;
  running: boolean;
  markUrl?: string;
  Glyph: UiIcon;
}>) {
  if (isError) return <AlertIcon size={18} aria-hidden />;
  if (markUrl)
    return <img className={styles.toolMark} src={markUrl} alt="" width={20} height={20} />;
  return <Glyph size={18} className={running ? styles.toolGlyphRunning : undefined} aria-hidden />;
}

function KnowledgeMapNote({ state }: Readonly<{ state: ActivityState }>) {
  const t = useLanguage();
  let text: string;
  if (state === 'error' || state === 'stopped') {
    text = t({
      en: 'The knowledge network was not updated. The conversation is still available.',
      zh: '知识网络未能更新，对话内容仍然保留。',
    });
  } else if (state === 'unreturned') {
    text = t({
      en: 'No update was confirmed. The conversation is still available.',
      zh: '未确认知识网络已更新，对话内容仍然保留。',
    });
  } else if (state === 'running') {
    text = t({
      en: 'Saving concepts, evidence and relationships from this Tutor session.',
      zh: '正在保存本次导师对话中的概念、依据与关系。',
    });
  } else {
    text = t({
      en: 'Concepts, evidence and relationships were saved for this Tutor session.',
      zh: '本次导师对话中的概念、依据与关系已保存到知识网络。',
    });
  }
  return (
    <Text size="sm" c="dimmed">
      {text}
    </Text>
  );
}

function nodesHaveChart(nodes: unknown[]) {
  return nodes.some((node) => {
    const type = inputOf(node)?.type;
    return type === 'visualization' || type === 'chart' || type === 'demonstration';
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

function ToolDetails({
  args,
  argsText,
  input,
  result,
  execution,
  state,
  knowledgeMapUpdate,
  executionTool,
}: Readonly<{
  args: unknown;
  argsText?: string;
  input?: Record<string, JsonValue>;
  result: unknown;
  execution?: ExecutionResult;
  state: ActivityState;
  knowledgeMapUpdate: boolean;
  executionTool: boolean;
}>) {
  const t = useLanguage();
  if (knowledgeMapUpdate) return <KnowledgeMapNote state={state} />;
  const code = executionTool ? input?.code : undefined;
  const hasCode = typeof code === 'string' && Boolean(code);
  const inputText = hasCode ? code : executionTool ? prettyArgs(input ?? args, argsText) : '';
  const language = hasCode
    ? typeof input?.language === 'string'
      ? input.language
      : 'python'
    : 'json';
  const output =
    execution?.text ??
    (result == null ? '' : typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  const error = state === 'error' && !execution;
  if (
    !executionTool &&
    typeof result === 'string' &&
    result.length <= 20_000 &&
    !/^\s*[[{]/.test(result)
  ) {
    if (!markdownToolResult(result))
      return (
        <Text size="sm" className={activityStyles.outcome}>
          {result}
        </Text>
      );
    return (
      <div className={activityStyles.outcome}>
        <Suspense fallback={<Skeleton className={styles.proseSkeleton} />}>
          <RichBlock text={result} />
        </Suspense>
      </div>
    );
  }
  return (
    <Suspense fallback={<Skeleton className={styles.proseSkeleton} />}>
      {inputText && (
        <CodeBlock
          code={inputText}
          language={language}
          label={hasCode ? t({ en: 'Code', zh: '代码' }) : t({ en: 'Input', zh: '输入' })}
        />
      )}
      {execution?.message && (
        <Text size="sm" c="dimmed">
          {execution.message}
        </Text>
      )}
      {output && (
        <div className={executionTool ? activityStyles.console : undefined}>
          <CodeBlock
            code={output}
            language={typeof result === 'object' && !execution ? 'json' : undefined}
            label={error ? t({ en: 'Error', zh: '错误' }) : t({ en: 'Output', zh: '输出' })}
          />
        </div>
      )}
    </Suspense>
  );
}

function rejectionNote(record: Record<string, JsonValue> | undefined, t: Translate) {
  const code = record?.errorCode || record?.error;
  switch (code) {
    case 'unknown_tool':
    case 'unknown_connector_tool':
      return t({
        en: 'No available tool matched this name. Nothing ran.',
        zh: '没有匹配此名称的可用工具，本次请求未执行。',
      });
    case 'tool_not_available':
      return record?.retryable
        ? t({
            en: 'This tool needs its instructions loaded first.',
            zh: '需要先读取工具说明，才能执行这一步。',
          })
        : t({ en: 'This tool is unavailable for this request.', zh: '当前请求无法使用此工具。' });
    case 'arguments_schema_failed':
    case 'arguments_parse_failed':
    case 'arguments_too_large':
      return t({
        en: 'The input did not meet the tool requirements. Nothing ran.',
        zh: '输入不符合工具要求，本次请求未执行。',
      });
    case 'duplicate_tool_call':
      return t({
        en: 'This request was already made. The duplicate was skipped.',
        zh: '已跳过重复请求。',
      });
    default:
      return '';
  }
}

// Older sessions only carry the discovery executor's text. Project names
// from its numbered header lines without rendering model-facing instructions.
function discoveryMatches(result: unknown) {
  if (typeof result !== 'string') return;
  if (result.startsWith('No connector matched ')) return [];
  if (!result.startsWith('Matching connector tools (')) return;
  const names = Array.from(result.matchAll(/^\d+\. ([\w-]+) \(/gm), (match) => match[1]!);
  return names.length ? names : undefined;
}

function ToolRow({
  toolName,
  toolCallId,
  args,
  argsText,
  result,
  isError,
}: ToolCallMessagePartProps) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const { id, status } = useAuiState((state) => state.message);
  const key = stepKey(id, toolCallId);
  const nodes = useContext(SurfaceIndexContext).get(key);
  const ownsConversation = Boolean(useContext(MessageActionsContext));
  const streamingSurface = useContext(StreamingSurfaceContext).has(key);
  const timing = useContext(ToolTraceContext).get(key);
  const toolRecords = useContext(MessageToolRecordsContext).get(id) ?? emptyToolRecords;
  const executionTool = toolName === 'code_interpreter';
  const execution = executionTool ? (result as ExecutionResult | undefined) : undefined;
  const input = inputOf(args);
  const imageSearch = toolName === 'image_search';
  const visualTool =
    imageSearch || toolName === 'render_visualization' || toolName === 'render_intelligent_ui';
  // An edit changes the original card in place. Its success receipt contains
  // internal surface/node IDs, not another result to render or expand.
  const surfaceUpdate = toolName === 'patch_intelligent_ui';
  const committedSurface = visualTool && !streamingSurface && Boolean(nodes?.length);
  // In older completed turns the visualization arguments were the entire
  // result. Do not treat a missing return value as an interrupted drawing.
  const legacyFigure =
    toolName === 'render_visualization' &&
    status?.type === 'complete' &&
    result === undefined &&
    visualizationOf(input);
  const state = toolState(
    committedSurface || legacyFigure ? null : result,
    isError,
    timing,
    status,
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

  // Keep the result immediately after its status, at the original paragraph break.
  let resultView: ReactNode = null;
  if (imageSearch && state === 'done' && !nodes?.length) {
    resultView = (
      <Text size="sm" c="dimmed">
        {t({ en: 'No images to display.', zh: '没有可展示的图片。' })}
      </Text>
    );
  } else if (site) resultView = <SiteResult site={site} />;
  else if (streamingSurface && running && visualTool && nodes?.length) {
    resultView = <StreamingToolPreview nodes={nodes} toolRecords={toolRecords} />;
  } else if (
    running &&
    visualTool &&
    typeof input?.drawing === 'string' &&
    (input.drawing || input.exercise === true)
  ) {
    // A tool-call prefix alone does not tell us the shape of the result.
    // Let the activity row carry that wait; reserve space for typed output.
    const pending = <PendingFigure exercise={input.exercise === true} />;
    resultView = input.drawing ? (
      <Suspense fallback={pending}>
        <Visualization
          template="svg_illustration"
          title=""
          payload={{ source: input.drawing }}
          streaming
        />
      </Suspense>
    ) : (
      pending
    );
  } else if (visualTool && !interrupted && (visualization || nodes?.length)) {
    resultView = (
      <div className={styles.inlineResult}>
        <ToolVisualDetails
          nodes={nodes}
          toolRecords={toolRecords}
          visualization={visualization}
          t={t}
        />
      </div>
    );
  }

  const knowledgeMapUpdate = toolName === 'update_knowledge_map';
  const record =
    state === 'error' || state === 'done' || toolName === 'read_attachment'
      ? inputOf(toolRecords.find((entry) => toolId(entry) === toolCallId))
      : undefined;
  const rejection = state === 'error' && rejectionNote(record, t);
  const spec = toolName === 'get_connector_spec';
  const discovery = toolName === 'search_connectors';
  const matches = discovery && state === 'done' ? discoveryMatches(result) : undefined;
  const unknown = (record?.errorCode ?? record?.error) === 'unknown_tool';
  let title: ReactNode = toolTitle({ state, descriptiveName: knownTool(toolName), toolName, t });
  const activeVerb = running && Object.hasOwn(RUNNING_TITLES, toolName);
  if (activeVerb) title = t(RUNNING_TITLES[toolName as keyof typeof RUNNING_TITLES]);
  else if (researchStart && state === 'done')
    title = t({ en: 'Deep research started', zh: '深度调研已启动' });
  else if (unknown) title = t({ en: 'Tool not found', zh: '未找到对应工具' });
  /* The model writes the settled caption itself — a `tool_summary` patch
     carries what the call actually did (not its request). Deterministic
     titles below are the fallback until it lands or if it never does. */
  else if (state === 'done' && typeof record?.summary === 'string' && record.summary.trim()) {
    title = <InlineToolText text={record.summary.trim()} />;
  } else if (matches) {
    title = matches.length
      ? t({
          en: `Found ${matches.length} tool${matches.length === 1 ? '' : 's'}`,
          zh: `找到 ${matches.length} 个工具`,
        })
      : t({ en: 'No matching tools', zh: '未找到匹配的工具' });
  } else if (spec && state === 'done')
    title = t({ en: 'Tool instructions loaded', zh: '已读取工具说明' });
  const fileCount = execution?.artifacts.length ?? 0;
  let target = '';
  if (researchStart && typeof input?.query === 'string') {
    target = input.query.split('\n')[0]!.trim();
  } else if (toolName === 'read_attachment' && typeof record?.fileName === 'string') {
    /* The record carries what actually happened: which file, whether the
       call was a search or a page read, and how much text came back. */
    target = record.fileName;
    if (state === 'done') {
      const query = typeof record.searchQuery === 'string' ? record.searchQuery.trim() : '';
      const hits = typeof record.searchHits === 'number' ? record.searchHits : 0;
      const got = typeof record.returnedChars === 'number' ? record.returnedChars : 0;
      const total = typeof record.totalChars === 'number' ? record.totalChars : 0;
      if (query) {
        target += t({
          en: ` · "${clipText(query, 24)}" · ${hits} hit${hits === 1 ? '' : 's'}`,
          zh: ` · “${clipText(query, 24)}” · ${hits} 处命中`,
        });
      } else if (total) {
        target += t({
          en: ` · ${compactChars(got)} of ${compactChars(total)} chars`,
          zh: ` · ${compactChars(got)}/${compactChars(total)} 字`,
        });
      }
    }
  } else if (spec && typeof input?.tool === 'string') {
    target = toolTitle({ descriptiveName: knownTool(input.tool), toolName: input.tool, t });
  } else if (executionTool) {
    if (fileCount)
      target = t({
        en: `${fileCount} file${fileCount === 1 ? '' : 's'}`,
        zh: `${fileCount} 个文件`,
      });
    else if (running) target = toolInputPreview(toolName, input);
  } else if (toolName === 'schedule_task' && state === 'done') {
    target = scheduledTaskTarget(result);
  } else if (imageSearch && state === 'done' && nodes?.length) {
    target = t({
      en: `${nodes.length} image${nodes.length === 1 ? '' : 's'}`,
      zh: `${nodes.length} 张图片`,
    });
  } else if (!unknown && !surfaceUpdate && (!visualTool || imageSearch) && !knowledgeMapUpdate) {
    const preview = toolInputPreview(toolName, input);
    target = toolTargetOf(toolName, input) || (preview.startsWith('{') ? '' : preview);
  }
  const caption = rejection ? t({ en: 'Skipped', zh: '未执行' }) : toolCaption(state, t);
  const detail = toolDetailView({
    toolName,
    args,
    argsText,
    input,
    result,
    state,
    record,
    detailsSuppressed: Boolean(resultView) || (surfaceUpdate && state === 'done'),
    t,
  });
  return (
    <>
      <ActivityRow
        id={toolActivityId(toolCallId)}
        state={state}
        title={title}
        target={target}
        status={activeVerb ? undefined : caption || elapsedLabel(timing?.durationMs, t)}
        icon={
          <ToolSummaryIcon
            isError={state === 'error'}
            running={running}
            markUrl={toolMark(toolName)}
            {...glyphForTool(toolName, toolName === 'web_fetch', visualTool || surfaceUpdate)}
          />
        }
        detail={detail}
      />
      {resultView}
    </>
  );
}

const parts = {
  Text: MarkdownPart,
  data: { by_name: { 'turn-activity': Reasoning } },
  tools: { Fallback: Tool },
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
        <Text size="sm" c="dimmed">
          {t({
            en: 'Review the tool activity before asking a follow-up.',
            zh: '请先查看工具活动，再继续追问。',
          })}
        </Text>
      )}
      {!readOnly && !retryUnsafe && (
        <ActionBarPrimitive.Reload asChild>
          <Button color="secondary" variant="soft" pill size="sm" className={styles.turnRetry}>
            {t({ en: 'Try again', zh: '重试' })}
          </Button>
        </ActionBarPrimitive.Reload>
      )}
    </div>
  );
}

/* Touch history has no hover. Keep a discoverable More target instead of a
   permanent toolbar under every bubble; its actions use the same handlers. */
const TouchActions = createContext(false);
const FreshMessagesContext = createContext<ReadonlySet<string>>(new Set());

// The edit composer replaces the whole message, including its focus target.
type EditOrigin = { id: string; top: number; fromMenu: boolean };
const EditOriginContext = createContext<{
  origin: RefObject<EditOrigin | null>;
  viewport?: RefObject<HTMLDivElement | null>;
} | null>(null);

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
  const touch = useContext(TouchActions);
  const id = useAuiState((s) => s.message.id);
  const assistant = useAuiState((s) => s.message.role === 'assistant');
  const latest = useAuiState((s) => {
    const rows = s.thread.messages;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].role === s.message.role) return rows[i].id === s.message.id;
    }
    return false;
  });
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
  let copyLabel = t({ en: 'Copy message', zh: '复制消息' });
  if (status === 'copied') copyLabel = t({ en: 'Copied', zh: '已复制' });
  else if (status === 'failed') copyLabel = t({ en: 'Copy failed', zh: '复制失败' });
  const copyGlyph =
    status === 'copied' ? (
      <CheckIcon size={16} data-no-autosize />
    ) : (
      <CopyIcon size={16} data-no-autosize />
    );
  const speechGlyph = speech.playing ? (
    <StopReadingIcon size={16} data-no-autosize />
  ) : (
    <ReadAloudIcon size={16} data-no-autosize />
  );
  const reading = assistant && speech.available;
  const history = !assistant && touch && !latest;
  const hasMenu = assistant
    ? !recovery || Boolean(actions?.branch || actions?.reExplain || actions?.remove)
    : touch || Boolean(actions?.branch || actions?.remove);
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
  const more = t({ en: 'More actions', zh: '更多操作' });
  const share = t({ en: 'Share conversation', zh: '分享对话' });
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
    <Menu
      position={assistant ? 'bottom-start' : 'bottom-end'}
      radius={assistant ? 'var(--sc-radius-dialog)' : undefined}
      shadow="md"
      withinPortal
      onOpen={() => setSourcesOrigin(null)}
      middlewares={{ shift: { padding: 12 }, size: actionMenuSize }}
    >
      <Menu.Target>
        <TurnActionButton aria-label={more}>
          <EllipsisIcon size={16} data-no-autosize />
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
        {!assistant && history && text && (
          <Menu.Item leftSection={copyGlyph} onClick={() => void copy(text)}>
            {copyLabel}
          </Menu.Item>
        )}
        {!assistant && (
          <ActionBarPrimitive.Edit asChild>
            <Menu.Item
              onClickCapture={() => rememberEdit(true)}
              leftSection={<PencilIcon size={16} />}
            >
              {edit}
            </Menu.Item>
          </ActionBarPrimitive.Edit>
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
          <Menu.Item leftSection={<LibraryIcon size={16} />} onClick={() => setSourcesOrigin('menu')}>
            {t({ en: 'View sources', zh: '查看来源' })}
          </Menu.Item>
        )}
        {actions?.remove && (
          <>
            {(hasRevisionActions || actions.branch || hasResponseSources) && <Menu.Divider />}
            <Menu.Item
              leftSection={<TrashIcon size={16} />}
              color={assistant ? undefined : 'red'}
              className={assistant ? 'scTextDanger' : undefined}
              onClick={() => actions.remove?.(id)}
            >
              {deleteLabel}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
  return (
    <ActionBarPrimitive.Root
      {...bar}
      data-speaking={speech.playing || undefined}
      data-feedback-error={rating.failed || undefined}
    >
      {assistant && variant && (
        <div
          className={styles.versionGroup}
          role="group"
          data-slot="message-branch"
          aria-label={t({ en: 'Reply versions', zh: '回复版本' })}
        >
          <TurnActionButton
            aria-label={previous}
            onClick={() => switchVariant(variant.parentKey, -1)}
          >
            <ChevronLeftIcon size={16} data-no-autosize />
          </TurnActionButton>
          <span aria-live="polite">
            {variant.index}/{variant.total}
          </span>
          <TurnActionButton aria-label={next} onClick={() => switchVariant(variant.parentKey, 1)}>
            <ChevronRightIcon size={16} data-no-autosize />
          </TurnActionButton>
        </div>
      )}
      {!assistant && moreMenu}
      {text && (
        <TurnActionButton aria-label={copyLabel} onClick={() => void copy(text)}>
          {copyGlyph}
        </TurnActionButton>
      )}
      {text && (
        <output>
          <VisuallyHidden>{status === 'idle' ? '' : copyLabel}</VisuallyHidden>
        </output>
      )}
      {!assistant && showShare && (
        <TurnActionButton aria-label={share} onClick={showShare}>
          <ShareIcon size={16} data-no-autosize />
        </TurnActionButton>
      )}
      {assistant && !incognito && actions?.saveFeedback && (
        <div
          className={styles.ratingGroup}
          role="group"
          aria-label={t({ en: 'Response feedback', zh: '回复评价' })}
        >
          <TurnActionButton
            aria-label={up}
            aria-disabled={rating.pending}
            selected={rating.accepted === 'up'}
            aria-pressed={rating.accepted === 'up'}
            onClick={() => void rating.vote('up')}
          >
            <ThumbsUpIcon size={16} data-no-autosize />
          </TurnActionButton>
          <TurnActionButton
            aria-label={down}
            aria-disabled={rating.pending}
            selected={rating.accepted === 'down'}
            aria-pressed={rating.accepted === 'down'}
            onClick={() => void rating.vote('down')}
          >
            <ThumbsDownIcon size={16} data-no-autosize />
          </TurnActionButton>
        </div>
      )}
      {reading && (
        <TurnActionButton
          selected={speech.playing}
          aria-pressed={speech.playing}
          aria-label={speech.label}
          onClick={speech.toggle}
        >
          {speechGlyph}
        </TurnActionButton>
      )}
      {assistant && showShare && (
        <TurnActionButton className={styles.inlineTurnShare} aria-label={share} onClick={showShare}>
          <ShareNetworkIcon size={16} data-no-autosize />
        </TurnActionButton>
      )}
      {!assistant && (
        <ActionBarPrimitive.Edit asChild>
          <TurnActionButton
            aria-label={edit}
            data-edit-trigger
            onClickCapture={() => rememberEdit(false)}
          >
            <PencilIcon size={16} data-no-autosize />
          </TurnActionButton>
        </ActionBarPrimitive.Edit>
      )}
      {assistant && moreMenu}
      {hasResponseSources && (
        <ResponseSources pages={responsePages} origin={sourcesOrigin} setOrigin={setSourcesOrigin} />
      )}
      {!touch && !assistant && !hasMenu && timeLabel && (
        <Text component="time" size="xs" c="dimmed" dateTime={date?.toISOString()}>
          {timeLabel}
        </Text>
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
      <Group justify="flex-end" gap={6}>
        <ComposerPrimitive.Cancel asChild>
          <Button
            onClickCapture={restoreOnCancel}
            color="secondary"
            variant="soft"
            size="lg"
            pill
          >
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send asChild>
          <Button
            color="primary"
            size="lg"
            pill
            title={t({ en: 'Send in new branch', zh: '发送到新分支' })}
          >
            {t({ en: 'Send', zh: '发送' })}
          </Button>
        </ComposerPrimitive.Send>
      </Group>
    </ComposerPrimitive.Root>
  );
}

function formatMessageTime(value: Date | undefined, locale: string, todayPrefix: string): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  const now = new Date();
  const sameDay = value.toDateString() === now.toDateString();
  return sameDay
    ? todayPrefix + new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(value)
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
    <Stack gap="xs" mt="xs">
      {cards.map(({ url, title, content, host }) => (
        <div key={url} className={styles.linkCard} data-slot="link-preview">
          <Anchor
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            size="sm"
            fw={500}
            lineClamp={1}
          >
            {title}
          </Anchor>
          {title !== host && (
            <Text size="xs" c="dimmed">
              {host}
            </Text>
          )}
          {content && (
            <Text size="xs" c="dimmed" lineClamp={2}>
              {content.length > 220 ? content.slice(0, 220) + '…' : content}
            </Text>
          )}
        </div>
      ))}
    </Stack>
  );
}

/* A centered divider stamps the turn's time over the first user message of
   a group — same day shows the clock, older groups get the date with it. */
function formatDividerTime(value: Date, locale: string, yesterday: string): string {
  const now = new Date();
  const sameDay = value.toDateString() === now.toDateString();
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(
    value,
  );
  if (sameDay) return time;
  if (value.toDateString() === yesterdayDate.toDateString()) return `${yesterday} ${time}`;
  return `${new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value)} ${time}`;
}

function useOrderedResponsePages() {
  const { content, status, id, metadata } = useAuiState((state) => state.message);
  const steps = useContext(ToolTraceContext);
  return useMemo(() => {
    const hasAnswer =
      status?.type !== 'running' && content.some((part) => part.type === 'text' && part.text.trim());
    if (!hasAnswer) return [];
    const pages = uniquePages(
      content.flatMap((part) => {
        if (part.type !== 'tool-call' || !isSearchTool(part.toolName)) return [];
        const timing = steps.get(stepKey(id, part.toolCallId));
        return toolState(part.result, part.isError, timing, status) === 'done'
          ? searchSources(part.result)
          : [];
      }),
    );
    return prioritizeCitedSources(pages, metadata?.custom);
  }, [content, id, metadata?.custom, status, steps]);
}

// Keep each operation at its original message boundary throughout streaming,
// completion and replay. Completed reasoning/web-evidence bursts fold into one
// quiet audit; artifact tools and prose boundaries stay exactly where they happened.
function AssistantParts({ orderedPages }: Readonly<{ orderedPages: LinkedSource[] }>) {
  const { content, status } = useAuiState((state) => state.message);
  const running = status?.type === 'running';
  const partsRoot = useRef<HTMLDivElement>(null);
  const runs = useMemo(() => activityRuns(content), [content]);
  const quiet = useMemo(() => quietActivityClusters(content, runs), [content, runs]);
  // Hold the live row tree while the user reads it. A keyboard close leaves
  // the trigger in place until focus moves out of this part of the transcript.
  const [inspections, setInspections] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const inspect = useCallback((key: string, open: boolean | undefined, hasFocus?: boolean) => {
    setInspections((current) => {
      // Focus leaving a closed row releases its hold; open rows stay in place.
      if (open === undefined && current.get(key) !== false) return current;
      // Completed work details must not create a new live inspection.
      if (!running && !current.has(key)) return current;
      const value = open || hasFocus ? open : undefined;
      if (current.get(key) === value) return current;
      const next = new Map(current);
      if (value === undefined) next.delete(key);
      else next.set(key, value);
      return next;
    });
  }, [running]);
  const quietByKey = useMemo(() => {
    if (running) return null;
    if (!inspections.size) return quiet.byKey;
    const next = new Map(quiet.byKey);
    for (const key of inspections.keys()) {
      const cluster = quiet.byKey.get(key);
      if (cluster) {
        for (const member of cluster.keys) next.delete(member);
      }
    }
    return next;
  }, [inspections, quiet, running]);
  const tail = content.at(-1);
  const waitingFor = running && tail?.type === 'tool-call' ? tail.toolCallId : undefined;
  const hasAnswer = !running && content.some((part) => part.type === 'text' && part.text.trim());
  const outlineCandidate =
    hasAnswer && content.some((part) => part.type === 'text' && /^ {0,3}#{1,3}\s/m.test(part.text));
  const promotedSourceKeys = orderedPages.length
    ? new Set(orderedPages.map((source) => sourcePageKey(source.url)))
    : undefined;
  return (
    <InlineActivityContext.Provider value={{ runs, promotedSourceKeys, waitingFor, inspections }}>
      <ActivityInspectionContext.Provider value={inspect}>
        <QuietActivityContext.Provider value={quietByKey}>
          {outlineCandidate && <AnswerOutline parts={partsRoot} />}
          <div ref={partsRoot} className={activityStyles.parts}>
            <MessagePrimitive.Parts components={parts} />
          </div>
        </QuietActivityContext.Provider>
      </ActivityInspectionContext.Provider>
    </InlineActivityContext.Provider>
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
  // Keep the reading flow uninterrupted within a day.
  const divider = useAuiState((state) => {
    if (state.message.role !== 'user') return '';
    const created = state.message.createdAt;
    if (!created) return '';
    const rows = state.thread.messages;
    const index = rows.findIndex((row) => row.id === state.message.id);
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
  const responsePages = useOrderedResponsePages();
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
              {formatDividerTime(
                divider,
                t({ en: 'en', zh: 'zh' }),
                t({ en: 'Yesterday', zh: '昨天' }),
              )}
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
            {role === 'assistant' ? (
              <AssistantParts key={id} orderedPages={responsePages} />
            ) : (
              <MessagePrimitive.Parts components={parts} />
            )}
            {completed && filteredMarkup && (
              <Text size="sm" c="dimmed">
                {t({
                  en: 'This reply contained an invalid tool request. No answer was returned.',
                  zh: '这条回复中的工具请求格式异常，未返回正文。',
                })}
              </Text>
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
                  <BrandLoading
                    delayed
                    size={18}
                    label={t({ en: 'Waiting for a response', zh: '正在等待回复' })}
                  />
                </MarkerIcon>
              </Marker>
            )}
          </div>
        )}
        {!readOnly && role === 'assistant' && completed && text.trim() && isWritingReply(id) && (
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
  const touch = useMediaQuery('(hover: none), (pointer: coarse)');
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
              <TouchActions.Provider value={Boolean(touch)}>
                <FreshMessagesContext.Provider value={freshMessages}>
                  <ToolTraceContext.Provider value={steps}>
                    <SurfaceIndexContext.Provider value={surfaces}>
                      <StreamingSurfaceContext.Provider value={streamingSurfaces}>
                        <MessageToolRecordsContext.Provider value={toolRecords}>
                          <TranscriptFilesProvider messages={storedMessages} onPreview={onPreview}>
                            <div className={styles.transcript} ref={rootRef}>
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
                                  <Button
                                    color="secondary"
                                    variant="ghost"
                                    size="sm"
                                    pill
                                    className={styles.earlierButton}
                                  >
                                    {t({ en: 'Load earlier messages', zh: '加载较早消息' })}
                                  </Button>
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
              </TouchActions.Provider>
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
    gap: 20,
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
  return (
    <ThreadPrimitive.ScrollToBottom asChild behavior={allowMotion ? 'smooth' : 'instant'}>
      <Button
        color="secondary"
        variant="soft"
        size="lg"
        uniform
        pill
        className={styles.scrollToBottom}
        aria-label={t({ en: 'Jump to latest message', zh: '跳转到最新消息' })}
      >
        <ArrowDownIcon size={17} />
      </Button>
    </ThreadPrimitive.ScrollToBottom>
  );
}
