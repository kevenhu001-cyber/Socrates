import {
  ActionBarPrimitive, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, type ToolCallMessagePartProps,
} from '@assistant-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQuery } from '@tanstack/react-query';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Anchor, Group, Menu, Stack, Text, Textarea, VisuallyHidden } from '@mantine/core';
import { Button, type ButtonProps } from '@openai/apps-sdk-ui/components/Button';
import { ActionHint } from '../../ui/ActionHint';
import { api } from '../../lib/api';
import { useMediaQuery } from '@mantine/hooks';
import type { VariantInfo } from './useConversation';
import {
  AlertIcon, ArrowDownIcon, BranchIcon, BulbIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, DiagramIcon, EllipsisIcon, GlobeIcon,
  PencilIcon, ReadAloudIcon, ReloadIcon, ShareIcon, StopReadingIcon, TerminalIcon, ThumbsDownIcon, ThumbsUpIcon, TrashIcon,
  WrenchIcon, SearchIcon, ProjectsIcon, LibraryIcon, type UiIcon,
} from '../../ui/icons';
import { formatDurationMs, sourceCardsOf, toolTargetOf, type SourceCardView } from '@socrates/core/toolCardModel';
import { hasScaffoldMarkup } from '@socrates/core/learn';
import { toolInputPreview, toolLabel } from '@socrates/core/toolModel';
import type { JsonValue } from '@socrates/contracts';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage, usePreferences } from '../../lib/language';
import { useMotionSuppressed } from '../../lib/motionPreference';
import { toolMark } from '../plugins/connectorMarks';
import { isStaticDrawing } from './drawingPreview';
import { PendingFigure } from './PendingFigure';
import { stripCitationMarkers } from './citations';
import { ResearchReportActions } from './ResearchExperience';
import { isWritingReply } from './writing';
import { SiteResult, siteArtifact } from './SiteResult';
import { isSearchTool, messageId, toolId, type StoredMessage } from './messages';
import { savedVisualization, streamingSurfaceIds, toolSurfaceIndex } from './surface/toolSurface';
import type { ExecutionResult } from './executionResult';
import type { PreviewConversationFile } from './conversationFiles';
import { MessageFiles, TranscriptFilesProvider, TurnFilesProvider } from './ExecutionArtifacts';
import fileStyles from './transcriptFiles.module.css';
import { FindInConversation } from './FindInConversation';
import { MessageActionsContext, emptyToolRecords, MessageToolRecordsContext, SessionIdContext, ShareConversationContext, TranscriptReadOnlyContext, type MessageActionHandlers } from './sessionContext';
import { useIncognito } from './incognito';
import { MATH_HINT, preloadKatexPlugins } from './mathHint';
import { BrandLoading } from '../../ui/BrandMark';
import styles from './chat.module.css';

const turnAction = { color: 'secondary', variant: 'ghost', size: 'sm', iconSize: 'sm', uniform: true, pill: true } as const;

function TurnActionButton({ 'aria-label': label, ...props }: Omit<ButtonProps, keyof typeof turnAction> & { 'aria-label': string }) {
  return <ActionHint label={label} disabled={props.disabled || props.loading || props['aria-expanded'] === true}>
    <Button {...turnAction} {...props} aria-label={label} />
  </ActionHint>;
}

const LiveFigure = lazy(() => import('./LiveFigure'));
const Markdown = lazy(() => import('./Markdown'));
const ScaffoldText = lazy(() => import('./ScaffoldText'));
const WritingCard = lazy(() => import('./WritingCard'));
const RichBlock = lazy(() => import('./RichBlock'));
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
    return <Suspense fallback={<span data-typesetting className={`scSkeletonLine ${styles.proseSkeleton}`} />}>
      <ScaffoldText text={text} />
    </Suspense>;
  }
  /* Search markers are model noise in an answer; a user's own brackets stay. */
  return <Suspense fallback={<span data-typesetting className={`scSkeletonLine ${styles.proseSkeleton}`} />}>
    <Markdown preprocess={role === 'assistant' ? stripCitationMarkers : undefined} />
  </Suspense>;
}

function Reasoning({ text }: Readonly<{ text: string }>) {
  const t = useLanguage();
  const thinking = useAuiState((state) => state.message.status?.type === 'running'
    && !state.message.content.some((part) => part.type === 'tool-call' || (part.type === 'text' && part.text.trim())));
  const finished = useAuiState((state) => state.message.status?.type === 'complete');
  const seconds = useAuiState((state) => state.message.metadata.custom?.reasoningDurationSec);
  const settledSeconds = typeof seconds === 'number' && Number.isFinite(seconds)
    ? Math.max(1, Math.round(seconds)) : 0;
  const [expanded, setExpanded] = useState(false);
  const wasThinking = useRef(false);
  const [completed, setCompleted] = useState(false);
  useEffect(() => {
    if (thinking) wasThinking.current = true;
    else if (wasThinking.current && finished) setCompleted(true);
  }, [finished, thinking]);
  let label = t({ en: 'Thoughts', zh: '思考' });
  if (thinking) label = t({ en: 'Thinking', zh: '正在思考' });
  else if (settledSeconds) {
    const minutes = Math.floor(settledSeconds / 60);
    const time = minutes ? `${minutes}m ${settledSeconds % 60}s` : `${settledSeconds}s`;
    label = t({ en: `Thought for ${time}`, zh: `思考了 ${time}` });
  }
  return <>
    <details className={styles.activity} onToggle={(event) => setExpanded(event.currentTarget.open)} data-running={thinking || undefined}>
      <summary className={styles.activityToggle}>
        <span className={styles.toolLabel}>{label}</span>
        <ChevronRightIcon size={13} className={styles.chevron} aria-hidden />
      </summary>
      <div className={styles.activityBody}><div className={styles.reasoningBody}>
        {expanded && <Suspense fallback={<span className={`scSkeletonLine ${styles.proseSkeleton}`} />}><RichBlock text={text} /></Suspense>}
      </div></div>
    </details>
    <VisuallyHidden aria-live="polite">
      {completed ? t({ en: 'Thinking finished', zh: '思考完成' }) : ''}
    </VisuallyHidden>
  </>;
}

const toolNames = {
  github_list_repos: { en: 'Search GitHub repositories', zh: '搜索 GitHub 仓库' },
  notion_search_pages: { en: 'Search Notion pages', zh: '搜索 Notion 页面' },
  zotero_search: { en: 'Search Zotero library', zh: '检索 Zotero 文献库' },
  search_connectors: { en: 'Find connected apps', zh: '查找已连接的应用' },
  get_connector_spec: { en: 'Read app capabilities', zh: '读取应用功能' },
  web_search: { en: 'Web search', zh: '搜索网页' }, web_fetch: { en: 'Read page', zh: '阅读网页' },
  read_attachment: { en: 'Read file', zh: '读取文件' }, code_interpreter: { en: 'Run code', zh: '运行代码' },
  create_document: { en: 'Draft document', zh: '创建文档' }, arxiv_search: { en: 'Search arXiv', zh: '搜索 arXiv' },
  render_intelligent_ui: { en: 'Interactive component', zh: '交互组件' },
  patch_intelligent_ui: { en: 'Interactive component', zh: '交互组件' },
  render_visualization: { en: 'Visualization', zh: '可视化' },
  update_knowledge_map: { en: 'Updating knowledge network', zh: '更新知识网络' },
} as const;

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
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, JsonValue>;
    } catch {
      // A snapshot cut off mid-write is not arguments; keep the wrapper.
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
    accessibilitySummary: typeof input.accessibilitySummary === 'string' ? input.accessibilitySummary : undefined,
  };
}

type LinkedSource = SourceCardView & { url: string };

function uniquePages(sources: SourceCardView[]): LinkedSource[] {
  const seen = new Set<string>();
  return sources.filter((source): source is LinkedSource => {
    if (!source.url || seen.has(source.url)) return false;
    seen.add(source.url);
    return true;
  });
}

type SearchResultItem = { url?: unknown; title?: unknown };

function searchResultItems(result: unknown): SearchResultItem[] {
  if (Array.isArray(result)) return result as SearchResultItem[];
  if (result && typeof result === 'object' && 'results' in result && Array.isArray(result.results)) {
    return result.results as SearchResultItem[];
  }
  return [];
}

function searchSources(result: unknown) {
  const items = searchResultItems(result);
  return uniquePages(sourceCardsOf(items.flatMap((item) => {
    if (!item || typeof item !== 'object' || typeof item.url !== 'string') return [];
    let url: URL;
    try { url = new URL(item.url); } catch { return []; }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return [];
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    // A missing title must not make two different pages on one site look identical.
    return [{ url: url.href, title: title || url.href.replace(/^https?:\/\/(?:www\.)?/i, '') }];
  })));
}

function SiteMark({ source }: Readonly<{ source: SourceCardView }>) {
  const [failed, setFailed] = useState(false);
  return <span className={styles.siteMark} aria-hidden>
    {failed || !source.favicon ? source.monogram :
      <img src={source.favicon} loading="lazy" decoding="async" alt="" onError={() => setFailed(true)} />}
  </span>;
}

/** The closed summary counts sites; the expanded evidence lists pages. */
function uniqueHosts(sources: LinkedSource[]) {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = source.host || source.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function SourceList({ sources, showTitles = false }: Readonly<{ sources: LinkedSource[]; showTitles?: boolean }>) {
  const counts = new Map<string, number>();
  for (const source of sources) counts.set(source.host, (counts.get(source.host) ?? 0) + 1);
  return <ul className={styles.sourceList}>
    {sources.map((source) => {
      const fullLabel = `${source.title} — ${source.host}`;
      const repeatedHost = (counts.get(source.host) ?? 0) > 1;
      return <li key={source.url}>
        <a href={source.url} target="_blank" rel="noopener noreferrer" className={styles.sourceLink}
          title={fullLabel} aria-label={fullLabel}>
          <SiteMark source={source} />
          <span className={styles.sourceCopy}>
            <span className={styles.sourceHost}>{source.host}</span>
            {(showTitles || repeatedHost) && <span className={styles.sourceTitle}>{source.title}</span>}
          </span>
        </a>
      </li>;
    })}
  </ul>;
}

function ResponseSources() {
  const t = useLanguage();
  const parts = useAuiState((state) => state.message.content);
  const running = useAuiState((state) => state.message.status?.type === 'running');
  if (running) return null;
  const pages = uniquePages(parts.flatMap((part) => part.type === 'tool-call'
    && !part.isError && isSearchTool(part.toolName) ? searchSources(part.result) : []));
  if (!pages.length) return null;
  return <details className={styles.responseSources}>
    <summary>
      <GlobeIcon size={16} />
      {t({ en: 'Search sources', zh: '检索来源' })}
      <span>{pages.length}</span>
      <ChevronDownIcon size={14} />
    </summary>
    <SourceList sources={pages} showTitles />
  </details>;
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
      // A cyclic or otherwise unserialisable preview falls back to raw text.
    }
  }
  return argsText && argsText !== '{}' ? argsText : '';
}

function ToolCardSkeleton({ label, chart = false, compact = false, waiting = false }: Readonly<{
  label: string;
  chart?: boolean;
  compact?: boolean;
  waiting?: boolean;
}>) {
  return <output data-typesetting={!waiting || undefined} className={styles.toolSkeleton} data-compact={compact || undefined} aria-label={label}>
    <VisuallyHidden>{label}</VisuallyHidden>
    <span className={`scSkeletonLine ${styles.toolSkeletonTitle}`} aria-hidden />
    {chart ? <span className={`scSkeletonLine ${styles.toolSkeletonStage}`} aria-hidden /> : null}
    <span className={`scSkeletonLine ${styles.toolSkeletonLine}`} data-width="86" aria-hidden />
    {!compact && <span className={`scSkeletonLine ${styles.toolSkeletonLine}`} data-width="64" aria-hidden />}
  </output>;
}

// Only model-provided public summaries belong in the timeline.
type PublicStep = { notes: string[]; startedAt?: number; endedAt?: number; durationMs?: number };
const StepContext = createContext(new Map<string, PublicStep>());

function collectPublicSteps(message: StoredMessage, steps: Map<string, PublicStep>) {
  // Replayed tool records can retain their timing even without a full timeline.
  for (const call of message.toolCalls ?? []) {
    if (call && typeof call === 'object' && 'durationMs' in call && typeof call.durationMs === 'number') {
      steps.set(JSON.stringify([messageId(message), toolId(call)]), { notes: [], durationMs: call.durationMs });
    }
  }
  let pending: string[] = [];
  for (const entry of message.turnRuntime?.activities ?? []) {
    if (entry.kind === 'reasoning_summary' && entry.text?.trim()) pending.push(entry.text.trim());
    if (entry.kind === 'tool' && entry.toolCallId) {
      const { startedAt, endedAt } = entry;
      const key = JSON.stringify([messageId(message), entry.toolCallId]);
      const durationMs = startedAt != null && endedAt != null && endedAt > startedAt
        ? endedAt - startedAt : steps.get(key)?.durationMs;
      steps.set(key, { notes: pending, startedAt, endedAt, durationMs });
      pending = [];
    }
  }
  if (pending.length && message.state === 'working') steps.set(messageId(message), { notes: pending });
}

function publicSteps(messages?: StoredMessage[]) {
  const steps = new Map<string, PublicStep>();
  for (const message of messages ?? []) {
    if (message.role === 'assistant') collectPublicSteps(message, steps);
  }
  return steps;
}

function StepNotes({ step, running }: Readonly<{ step: string; running?: boolean }>) {
  const notes = useContext(StepContext).get(step)?.notes;
  if (!notes?.length) return null;
  const visible = running ? notes.slice(-1) : notes;
  return <div className={styles.stepNotes} data-running={running}>{visible.map((note, i) => <p key={i}>{note}</p>)}</div>;
}

function Tool(props: ToolCallMessagePartProps) {
  if (isSearchTool(props.toolName)) return <SearchActivity toolCallId={props.toolCallId} />;
  return <ToolRow {...props} />;
}

type Translate = ReturnType<typeof useLanguage>;

function toolVisualization({ nodes, isError, visualTool, toolRecords, toolCallId, toolName, input }: Readonly<{
  nodes: unknown[] | undefined;
  isError: boolean | undefined;
  visualTool: boolean;
  toolRecords: unknown[];
  toolCallId: string;
  toolName: string;
  input: Record<string, JsonValue> | undefined;
}>) {
  if (nodes?.length || isError || !visualTool) return null;
  const saved = visualizationOf(savedVisualization(toolRecords.find((call) => toolId(call) === toolCallId)));
  if (saved) return saved;
  if (toolName !== 'render_visualization') return null;
  return visualizationOf(input);
}

function toolTitle({ knowledgeMapUpdate, isError, running, descriptiveName, toolName, t }: Readonly<{
  knowledgeMapUpdate: boolean;
  isError: boolean | undefined;
  running: boolean;
  descriptiveName: { en: string; zh: string } | undefined;
  toolName: string;
  t: Translate;
}>) {
  if (knowledgeMapUpdate) {
    if (isError) return t({ en: 'Knowledge network update failed', zh: '知识网络更新失败' });
    if (running) return t({ en: 'Updating knowledge network', zh: '正在更新知识网络' });
    return t({ en: 'Knowledge network updated', zh: '知识网络已更新' });
  }
  if (descriptiveName) return t(descriptiveName);
  return toolLabel(toolName);
}

function glyphForTool(toolName: string, web: boolean, visualTool: boolean): UiIcon {
  if (web) return GlobeIcon;
  if (visualTool) return DiagramIcon;
  if (/code_interpreter|bash|terminal|shell|execute/.test(toolName)) return TerminalIcon;
  if (/search|find/.test(toolName)) return SearchIcon;
  if (/file|directory|attachment/.test(toolName)) return ProjectsIcon;
  if (/read|library/.test(toolName)) return LibraryIcon;
  return WrenchIcon;
}

function toolCaption(isError: boolean | undefined, stopped: boolean, t: Translate) {
  if (isError) return t({ en: 'Failed', zh: '失败' });
  if (stopped) return t({ en: 'Stopped', zh: '已停止' });
  return '';
}

function rawToolOutput({ nodes, visualization, execution, showDetails, result }: Readonly<{
  nodes: unknown[] | undefined;
  visualization: unknown;
  execution: ExecutionResult | undefined;
  showDetails: boolean;
  result: unknown;
}>) {
  if (nodes || visualization || execution || !showDetails || result == null) return '';
  if (typeof result === 'string') return result;
  return JSON.stringify(result, null, 2);
}

function elapsedLabel(ms: number | undefined, t: Translate) {
  if (!ms || ms < 0) return '';
  const time = formatDurationMs(ms);
  return t({ en: time, zh: time.replace('m', ' 分').replace('s', ' 秒') });
}

// Adjacent requests may run concurrently. Show their wall-clock span, not a
// sum or the duration of the entire answer. No complete ranges, no estimate.
function searchDuration(steps: (PublicStep | undefined)[]) {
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

function SearchActivity({ toolCallId }: Readonly<{ toolCallId: string }>) {
  const t = useLanguage();
  const steps = useContext(StepContext);
  const { id, content, status } = useAuiState((state) => state.message);
  const [expanded, setExpanded] = useState(false);

  // Keep the first disclosure mounted as the run grows. Text, figures and
  // other tools always break a run, preserving the order of the answer.
  const first = content.findIndex((part) => part.type === 'tool-call' && part.toolCallId === toolCallId);
  const previous = content[first - 1];
  if (first < 0 || (previous?.type === 'tool-call' && isSearchTool(previous.toolName))) return null;
  const searches = [];
  for (let i = first; i < content.length; i++) {
    const part = content[i];
    if (part.type !== 'tool-call' || !isSearchTool(part.toolName)) break;
    const step = JSON.stringify([id, part.toolCallId]);
    const input = inputOf(part.args);
    searches.push({
      step, timing: steps.get(step), sources: searchSources(part.result),
      query: toolInputPreview(part.toolName, input) || toolTargetOf(part.toolName, input)
        || t(part.toolName === 'arxiv_search' ? toolNames.arxiv_search : toolNames.web_search),
      running: toolIsRunning(part.result, part.isError, status?.type),
      stopped: toolStopped(part.result, part.isError, status?.type),
      failed: part.isError,
      error: part.isError && typeof part.result === 'string' ? part.result : '',
    });
  }
  const sites = uniqueHosts(searches.flatMap((search) => search.sources));
  const pending = searches.filter((search) => search.running).length;
  const failed = searches.some((search) => search.failed);
  const stopped = searches.some((search) => search.stopped);
  const count = sites.length;
  let title = t({ en: 'Search finished', zh: '搜索完成' });
  let caption = elapsedLabel(searchDuration(searches.map((search) => search.timing)), t);
  if (pending) {
    title = t({ en: 'Searching the web', zh: '正在搜索网页' });
    caption = searches.length > 1 ? (searches.length - pending) + '/' + searches.length : '';
  } else if (count) {
    title = t({ en: `Searched ${count} site${count === 1 ? '' : 's'}`, zh: `已搜索 ${count} 个网站` });
    if (failed || stopped) caption = t({ en: 'Partial results', zh: '部分结果' });
  } else if (failed) title = t({ en: 'Search failed', zh: '搜索失败' });
  else if (stopped) title = t({ en: 'Search stopped', zh: '搜索已停止' });

  return <details className={styles.activity} data-running={pending > 0 || undefined} data-error={(!pending && failed) || undefined}
    onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <ToolSummary isError={failed && !count && !pending} running={pending > 0} sites={sites} Glyph={GlobeIcon}
      title={title} caption={caption} />
    {expanded && <div className={styles.activityBody}>
      {searches.map((search) => <div key={search.step} className={styles.searchStep}>
        <StepNotes step={search.step} />
        <div className={styles.searchQuery}>
          <span>{search.query}</span>
          {searches.length > 1 && <span className={styles.toolStatus}>{elapsedLabel(search.timing?.durationMs, t)}</span>}
        </div>
        {search.sources.length > 0 && <SourceList sources={search.sources} showTitles />}
        {search.running && <ToolCardSkeleton waiting compact label={title} />}
        {(search.failed || search.stopped) && <Text size="sm" className={search.failed ? styles.searchError : undefined}>
          {search.error || toolCaption(search.failed, search.stopped, t)}
        </Text>}
        {!search.running && !search.failed && !search.stopped && !search.sources.length
          && <Text size="sm" c="dimmed">{t({ en: 'No source links available.', zh: '暂无可查看的来源。' })}</Text>}
      </div>)}
    </div>}
  </details>;
}

const surfaceSources = new WeakMap<unknown[], string>();
function surfaceSource(nodes: unknown[]) {
  const cached = surfaceSources.get(nodes);
  if (cached) return cached;
  const source = JSON.stringify({ version: 1, nodes });
  surfaceSources.set(nodes, source);
  return source;
}

function StreamingToolPreview({ nodes, toolRecords }: Readonly<{ nodes: unknown[]; toolRecords: unknown[] }>) {
  return <div inert aria-busy="true" className={styles.surfacePreview}>
    <TranscriptReadOnlyContext.Provider value>
      <Suspense fallback={<PendingFigure />}>
        <Surface source={surfaceSource(nodes)} tools={toolRecords} />
      </Suspense>
    </TranscriptReadOnlyContext.Provider>
  </div>;
}

function ToolDrawing({ input, visualization, running }: Readonly<{
  input: Record<string, JsonValue> | undefined;
  visualization: VisualizationData | null;
  running: boolean;
}>) {
  const pending = <PendingFigure exercise={input?.exercise === true} />;
  const drawing = visualization?.payload.source ?? input?.drawing;
  if (typeof drawing !== 'string' || !drawing) return pending;
  return <Suspense fallback={pending}>
    <LiveFigure source={drawing} streaming={running} title={visualization?.title}
      description={visualization?.accessibilitySummary} caption={visualization?.caption} />
  </Suspense>;
}

function ToolSummaryIcon({ isError, running, sites, markUrl, Glyph }: Readonly<{
  isError: boolean | undefined;
  running: boolean;
  sites?: LinkedSource[];
  markUrl?: string;
  Glyph: UiIcon;
}>) {
  if (isError) return <AlertIcon size={18} aria-hidden />;
  if (!running && sites?.length) {
    return <span className={styles.siteStack}>{sites.slice(0, 3).map((site) => <SiteMark key={site.host} source={site} />)}</span>;
  }
  if (markUrl) return <img className={styles.toolMark} src={markUrl} alt="" width={20} height={20} />;
  return <Glyph size={18} className={running ? styles.toolGlyphRunning : undefined} aria-hidden />;
}

function ToolSummary({ isError, running, sites, markUrl, Glyph, title, target, caption }: Readonly<{
  isError: boolean | undefined;
  running: boolean;
  sites?: LinkedSource[];
  markUrl?: string;
  Glyph: UiIcon;
  title: string;
  target?: string;
  caption: string;
}>) {
  return <summary className={styles.activityToggle} aria-live="polite" aria-atomic="true">
    <ToolSummaryIcon isError={isError} running={running} sites={sites} markUrl={markUrl} Glyph={Glyph} />
    <span className={styles.toolLabel}>
      {title}
      {target && <span title={target} className={styles.toolTarget}>{target}</span>}
    </span>
    {caption && <span className={styles.toolStatus}>{caption}</span>}
    <ChevronRightIcon size={14} className={styles.chevron} aria-hidden />
  </summary>;
}

function KnowledgeMapNote({ isError, stopped, running }: Readonly<{
  isError: boolean | undefined;
  stopped: boolean;
  running: boolean;
}>) {
  const t = useLanguage();
  let text: string;
  if (isError || stopped) {
    text = t({ en: 'The knowledge network was not updated. The conversation is still available.', zh: '知识网络未能更新，对话内容仍然保留。' });
  } else if (running) {
    text = t({ en: 'Saving concepts, evidence and relationships from this Tutor session.', zh: '正在保存本次导师对话中的概念、依据与关系。' });
  } else {
    text = t({ en: 'Concepts, evidence and relationships were saved for this Tutor session.', zh: '本次导师对话中的概念、依据与关系已保存到知识网络。' });
  }
  return <Text size="sm" c="dimmed">{text}</Text>;
}

function nodesHaveChart(nodes: unknown[]) {
  return nodes.some((node) => {
    const type = inputOf(node)?.type;
    return type === 'visualization' || type === 'chart' || type === 'demonstration';
  });
}

function ToolVisualDetails({ nodes, toolRecords, visualization, t }: Readonly<{
  nodes: unknown[] | undefined;
  toolRecords: unknown[];
  visualization: NonNullable<ReturnType<typeof visualizationOf>> | null;
  t: Translate;
}>) {
  return <>
    {nodes && <Suspense fallback={<ToolCardSkeleton chart={nodesHaveChart(nodes)}
      label={t({ en: 'Rendering component…', zh: '正在渲染组件…' })} />}>
      <Surface source={surfaceSource(nodes)} tools={toolRecords} />
    </Suspense>}
    {visualization && <Suspense fallback={<ToolCardSkeleton chart
      label={t({ en: 'Rendering chart…', zh: '正在渲染图表…' })} />}>
      <Visualization {...visualization} showTitle />
    </Suspense>}
  </>;
}

function ToolTextDetails({ showArgs, codeText, argsJson, execution, showOutput, output }: Readonly<{
  showArgs: boolean;
  codeText: string;
  argsJson: string;
  execution: ExecutionResult | undefined;
  showOutput: boolean;
  output: string;
}>) {
  const toolJsonClass = codeText ? `${styles.toolJson} ${styles.toolCodeSheet}` : styles.toolJson;
  return <>
    {showArgs && <pre className={toolJsonClass}>{codeText || argsJson}</pre>}
    {execution?.message && <Text size="sm" c="dimmed">{execution.message}</Text>}
    {showOutput && <pre className={styles.toolJson}>{execution?.text || output}</pre>}
  </>;
}

function ToolDetails({ open, step, nodes, toolRecords, visualization, knowledgeMapUpdate, isError, stopped, running,
  codeText, argsJson, execution, output, t }: Readonly<{
  open: boolean;
  step: string;
  nodes: unknown[] | undefined;
  toolRecords: unknown[];
  visualization: VisualizationData | null;
  knowledgeMapUpdate: boolean;
  isError: boolean | undefined;
  stopped: boolean;
  running: boolean;
  codeText: string;
  argsJson: string;
  execution: ExecutionResult | undefined;
  output: string;
  t: Translate;
}>) {
  // A committed surface is its own result; do not repeat its JSON envelope.
  const plain = !nodes && !visualization && !knowledgeMapUpdate;
  const showArgs = plain && Boolean(codeText || argsJson);
  const showOutput = plain && Boolean(execution?.text || output);
  const empty = plain && !showArgs && !showOutput && !execution?.message;
  return <div className={styles.toolBody} inert={!open}>
    <StepNotes step={step} />
    <ToolVisualDetails nodes={nodes} toolRecords={toolRecords} visualization={visualization} t={t} />
    {knowledgeMapUpdate && <KnowledgeMapNote isError={isError} stopped={stopped} running={running} />}
    <ToolTextDetails showArgs={showArgs} codeText={codeText} argsJson={argsJson} execution={execution}
      showOutput={showOutput} output={output} />
    {empty && (running
      ? <ToolCardSkeleton waiting compact label={t({ en: 'Waiting for a result…', zh: '正在等待结果…' })} />
      : <Text size="sm" c="dimmed">{t({ en: 'No further details.', zh: '没有更多详情。' })}</Text>)}
  </div>;
}

type VisualizationData = NonNullable<ReturnType<typeof visualizationOf>>;

function staticSvgVisualization(visualization: VisualizationData | null, stopped: boolean): VisualizationData | null {
  if (stopped || visualization?.template !== 'svg_illustration') return null;
  return isStaticDrawing(visualization.payload.source) ? visualization : null;
}

function executionForTool(toolName: string, result: unknown) {
  return toolName === 'code_interpreter' ? result as ExecutionResult | undefined : undefined;
}

function visualToolName(toolName: string) {
  return toolName === 'render_visualization' || toolName === 'render_intelligent_ui';
}

function toolIsRunning(result: unknown, isError: boolean | undefined, phase: string | undefined) {
  return result === undefined && !isError && phase === 'running';
}

function toolStopped(result: unknown, isError: boolean | undefined, phase: string | undefined) {
  return !isError && result === undefined && phase === 'incomplete';
}

function codeTextForTool(toolName: string, input: Record<string, JsonValue> | undefined) {
  if (toolName !== 'code_interpreter') return '';
  return typeof input?.code === 'string' ? input.code : '';
}

function booleanData(value: boolean) {
  return value || undefined;
}

function updateToolOpen(event: { currentTarget: HTMLDetailsElement }, open: boolean,
  setOpenOverride: (value: boolean) => void, setOpenedOnce: (value: boolean) => void) {
  const expanded = event.currentTarget.open;
  if (expanded !== open) setOpenOverride(expanded);
  if (expanded) setOpenedOnce(true);
}

function ToolRow({ toolName, toolCallId, args, argsText, result, isError }: ToolCallMessagePartProps) {
  const t = useLanguage();
  const nodes = useContext(SurfaceIndexContext).get(toolCallId);
  const ownsConversation = Boolean(useContext(MessageActionsContext));
  const streamingSurface = useContext(StreamingSurfaceContext).has(toolCallId);
  const currentMessageId = useAuiState((state) => state.message.id);
  const step = JSON.stringify([currentMessageId, toolCallId]);
  const durationMs = useContext(StepContext).get(step)?.durationMs;
  const notes = <StepNotes step={step} />;
  const toolRecords = useContext(MessageToolRecordsContext).get(currentMessageId) ?? emptyToolRecords;
  const execution = executionForTool(toolName, result);
  const input = inputOf(args);
  const visualTool = visualToolName(toolName);
  const visualization = toolVisualization({ nodes, isError, visualTool, toolRecords, toolCallId, toolName, input });
  const phase = useAuiState((state) => state.message.status?.type);
  const running = toolIsRunning(result, isError, phase);
  const stopped = toolStopped(result, isError, phase);
  // Late visual output opens by default, but never overrides the reader's choice.
  const [openOverride, setOpenOverride] = useState<boolean>();
  const open = openOverride ?? Boolean(nodes?.length || visualization);
  const [openedOnce, setOpenedOnce] = useState(open);
  const showDetails = open || openedOnce;
  const site = ownsConversation && toolName === 'create_site' && !running && !isError && !stopped ? siteArtifact(result) : null;
  if (site) return <>{notes}<SiteResult site={site} /></>;
  /* A visualization still streaming shows its drawing as it grows instead of
     a skeleton; the committed card takes over as soon as its surface commits. */
  if (streamingSurface && running && visualTool && nodes?.length) return <>{notes}<StreamingToolPreview nodes={nodes} toolRecords={toolRecords} /></>;
  // Keep static SVG in the same responsive, scriptless frame after streaming.
  // Rich embeds retain the dedicated visualization renderer.
  const staticSvg = staticSvgVisualization(visualization, stopped);
  const streamingDrawing = typeof input?.drawing === 'string';
  if (staticSvg || (running && visualTool && streamingDrawing)) {
    return <>{notes}<ToolDrawing input={input} visualization={staticSvg} running={running} /></>;
  }

  // A single visual is part of the answer at its text offset. Keep the
  // disclosure for mixed tool output and for stopped or failed calls.
  if (visualTool && !isError && !stopped && (visualization || (nodes?.length === 1 && nodesHaveChart(nodes)))) {
    return <>{notes}<div className={styles.inlineResult}>
      <ToolVisualDetails nodes={nodes} toolRecords={toolRecords} visualization={visualization} t={t} />
    </div></>;
  }

  const descriptiveName = toolNames[toolName as keyof typeof toolNames];
  const knowledgeMapUpdate = toolName === 'update_knowledge_map';
  const title = toolTitle({ knowledgeMapUpdate, isError, running, descriptiveName, toolName, t });
  // Results belong in the headline, not the first line of a script or raw JSON.
  const fileCount = execution?.artifacts.length ?? 0;
  let target = '';
  if (toolName === 'code_interpreter') {
    if (fileCount) target = t({ en: `· ${fileCount} file${fileCount === 1 ? '' : 's'}`, zh: `· ${fileCount} 个文件` });
  } else if (!visualTool && !knowledgeMapUpdate) {
    const preview = toolInputPreview(toolName, input);
    target = toolTargetOf(toolName, input) || (preview.startsWith('{') ? '' : preview);
  }
  const markUrl = toolMark(toolName);
  const Glyph = glyphForTool(toolName, toolName === 'web_fetch', visualTool);
  const caption = toolCaption(isError, stopped, t) || (running ? '' : elapsedLabel(durationMs, t));
  const codeText = codeTextForTool(toolName, input);
  const argsJson = showDetails && !codeText && !nodes && !visualization && !(visualTool && running)
    ? prettyArgs(input, argsText) : '';
  const output = rawToolOutput({ nodes, visualization, execution, showDetails, result });
  return (
    <details className={styles.activity} open={open} data-error={isError || undefined} data-running={booleanData(running)} data-visual-tool={booleanData(visualTool)}
      onToggle={(event) => updateToolOpen(event, open, setOpenOverride, setOpenedOnce)}>
      <ToolSummary isError={isError} running={running} markUrl={markUrl} Glyph={Glyph}
        title={title} target={target} caption={caption} />
      {showDetails && <ToolDetails open={open} step={step} nodes={nodes} toolRecords={toolRecords} visualization={visualization}
        knowledgeMapUpdate={knowledgeMapUpdate} isError={isError} stopped={stopped} running={running}
        codeText={codeText} argsJson={argsJson} execution={execution} output={output} t={t} />}
    </details>
  );
}

const parts = { Text: MarkdownPart, Reasoning, tools: { Fallback: Tool } };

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
  useEffect(() => () => {
    if (activeReading?.utterance === ownUtterance.current) {
      activeReading = null;
      window.speechSynthesis.cancel();
    }
  }, []);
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
  const label = playing ? t({ en: 'Stop reading', zh: '停止朗读' }) : t({ en: 'Read aloud', zh: '朗读' });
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
  const reason = useAuiState((state) => state.message.status?.type === 'incomplete' ? state.message.status.reason : null);
  const failure = useAuiState((state) => state.message.metadata.custom?.failure);
  if (reason !== 'error' && reason !== 'cancelled') return null;
  const failed = reason === 'error';
  let notice = t({ en: 'Stopped generating', zh: '已停止生成' });
  if (failed) {
    notice = typeof failure === 'string' && failure ? failure : t({ en: 'The response did not finish.', zh: '未能完成回复。' });
  }
  return <div className={styles.turnRecovery}>
    {failed ? <span role="alert">{notice}</span> : <output>{notice}</output>}
    {!readOnly && <ActionBarPrimitive.Reload asChild>
      <Button color="secondary" variant="outline" pill size="sm" className={styles.turnRetry}>
        {t({ en: 'Try again', zh: '重试' })}
      </Button>
    </ActionBarPrimitive.Reload>}
  </div>;
}

/* Touch history has no hover. Keep a discoverable More target instead of a
   permanent toolbar under every bubble; its actions use the same handlers. */
const TouchActions = createContext(false);
const FreshMessagesContext = createContext<ReadonlySet<string>>(new Set());

function MessageActions({ text, variant, switchVariant }: Readonly<{
  text: string; variant?: VariantInfo; switchVariant: (parentKey: string, direction: 1 | -1) => void;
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
  const recovery = useAuiState((s) => s.message.status?.type === 'incomplete' &&
    (s.message.status.reason === 'error' || s.message.status.reason === 'cancelled'));
  const createdAtMs = useAuiState((s) => s.message.createdAt?.getTime() ?? null);
  const date = createdAtMs != null && !assistant ? new Date(createdAtMs) : undefined;
  const timeLabel = formatMessageTime(date, t({ en: 'en', zh: 'zh' }));
  const speech = useReadAloud(text);
  const incognito = useIncognito((state) => state.on);
  const rating = useMessageRating(id, actions?.saveFeedback);
  const { copy, status } = useCopyFeedback();
  let copyLabel = t({ en: 'Copy message', zh: '复制消息' });
  if (status === 'copied') copyLabel = t({ en: 'Copied', zh: '已复制' });
  else if (status === 'failed') copyLabel = t({ en: 'Copy failed', zh: '复制失败' });
  const copyGlyph = status === 'copied' ? <CheckIcon size={16} data-no-autosize /> : <CopyIcon size={16} data-no-autosize />;
  const speechGlyph = speech.playing ? <StopReadingIcon size={16} data-no-autosize /> : <ReadAloudIcon size={16} data-no-autosize />;
  const reading = assistant && speech.available;
  const history = !assistant && touch && !latest;
  const hasMenu = assistant ? !recovery || Boolean(variant) : touch || Boolean(actions?.branch || actions?.remove);
  const edit = t({ en: 'Edit message', zh: '编辑消息' });
  const lastInThread = useAuiState((s) => s.thread.messages.at(-1)?.id === s.message.id);
  const retry = lastInThread ? t({ en: 'Regenerate', zh: '重新生成' })
    : t({ en: 'Regenerate in new chat', zh: '在新对话中重新生成' });
  const up = t(rating.accepted === 'up' ? { en: 'Remove positive feedback', zh: '撤回有用评价' } : { en: 'Good response', zh: '回答有用' });
  const down = t(rating.accepted === 'down' ? { en: 'Remove negative feedback', zh: '撤回负面评价' } : { en: 'Poor response', zh: '回答欠佳' });
  const previous = t({ en: 'Previous version', zh: '上一个版本' });
  const next = t({ en: 'Next version', zh: '下一个版本' });
  const more = t({ en: 'More actions', zh: '更多操作' });
  const share = t({ en: 'Share conversation', zh: '分享对话' });
  const branchLabel = t({ en: 'Branch from here', zh: '从这里分支' });
  const reExplainLabel = t({ en: 'Re-explain from a different angle', zh: '换个角度重新解释' });
  const deleteLabel = t({ en: 'Delete message', zh: '删除消息' });
  const bar = { className: styles.bottom, 'data-turn-actions': true };
  if (running) return <ActionBarPrimitive.Root {...bar} data-pending inert />;
  return <ActionBarPrimitive.Root {...bar} data-speaking={speech.playing || undefined} data-feedback-error={rating.failed || undefined}>
    {text && <TurnActionButton aria-label={copyLabel} onClick={() => void copy(text)}>{copyGlyph}</TurnActionButton>}
    {text && <output><VisuallyHidden>{status === 'idle' ? '' : copyLabel}</VisuallyHidden></output>}
    {!assistant && showShare && <TurnActionButton aria-label={share} onClick={showShare}>
      <ShareIcon size={16} data-no-autosize />
    </TurnActionButton>}
    {assistant && !incognito && actions?.saveFeedback && <>
      <TurnActionButton aria-label={up} aria-disabled={rating.pending} selected={rating.accepted === 'up'} aria-pressed={rating.accepted === 'up'}
        onClick={() => void rating.vote('up')}><ThumbsUpIcon size={16} data-no-autosize /></TurnActionButton>
      <TurnActionButton aria-label={down} aria-disabled={rating.pending} selected={rating.accepted === 'down'} aria-pressed={rating.accepted === 'down'}
        onClick={() => void rating.vote('down')}><ThumbsDownIcon size={16} data-no-autosize /></TurnActionButton>
    </>}
    {reading && <TurnActionButton selected={speech.playing} aria-pressed={speech.playing} aria-label={speech.label}
      onClick={speech.toggle}>{speechGlyph}</TurnActionButton>}
    {assistant && showShare && <TurnActionButton aria-label={share} onClick={showShare}>
      <ShareIcon size={16} data-no-autosize />
    </TurnActionButton>}
    {!assistant && <ActionBarPrimitive.Edit asChild>
      <TurnActionButton aria-label={edit}><PencilIcon size={16} data-no-autosize /></TurnActionButton>
    </ActionBarPrimitive.Edit>}
    {hasMenu && <Menu position="bottom-end" shadow="md" withinPortal>
      <Menu.Target><TurnActionButton aria-label={more}><EllipsisIcon size={16} data-no-autosize /></TurnActionButton></Menu.Target>
      <Menu.Dropdown>
        {!assistant && timeLabel && <Menu.Label><time dateTime={date?.toISOString()}>{timeLabel}</time></Menu.Label>}
        {!assistant && history && text && <Menu.Item leftSection={copyGlyph} onClick={() => void copy(text)}>{copyLabel}</Menu.Item>}
        {!assistant && <ActionBarPrimitive.Edit asChild><Menu.Item leftSection={<PencilIcon size={16} />}>{edit}</Menu.Item></ActionBarPrimitive.Edit>}
        {assistant && !recovery && (!incognito || lastInThread) && <ActionBarPrimitive.Reload asChild><Menu.Item leftSection={<ReloadIcon size={16} />}>{retry}</Menu.Item></ActionBarPrimitive.Reload>}
        {assistant && variant && <>
          <Menu.Divider />
          <Menu.Label>{t({ en: 'Reply versions', zh: '回复版本' })} · {variant.index}/{variant.total}</Menu.Label>
          <Menu.Item leftSection={<ChevronLeftIcon size={16} />} onClick={() => switchVariant(variant.parentKey, -1)}>{previous}</Menu.Item>
          <Menu.Item leftSection={<ChevronRightIcon size={16} />} onClick={() => switchVariant(variant.parentKey, 1)}>{next}</Menu.Item>
        </>}
        {(actions?.branch || (assistant && actions?.reExplain)) && <>
          <Menu.Divider />
          {actions?.branch && <Menu.Item leftSection={<BranchIcon size={16} />} onClick={() => actions.branch?.(id)}>{branchLabel}</Menu.Item>}
          {assistant && actions?.reExplain && <Menu.Item leftSection={<BulbIcon size={16} />} onClick={() => actions.reExplain?.(id)}>{reExplainLabel}</Menu.Item>}
        </>}
        {actions?.remove && <>
          <Menu.Divider />
          <Menu.Item leftSection={<TrashIcon size={16} />} color="red" onClick={() => actions.remove?.(id)}>{deleteLabel}</Menu.Item>
        </>}
      </Menu.Dropdown>
    </Menu>}
    {!touch && timeLabel && <Text component="time" size="xs" c="dimmed" dateTime={date?.toISOString()}>{timeLabel}</Text>}
    {rating.failed && <span role="alert" className={styles.feedbackError}>
      {t({ en: 'Feedback not saved. Try again.', zh: '反馈未保存，请重试。' })}
    </span>}
  </ActionBarPrimitive.Root>;
}

function EditMessage() {
  const t = useLanguage();
  return <ComposerPrimitive.Root className={styles.edit}>
    <ComposerPrimitive.Input asChild>
      <Textarea autosize minRows={2} aria-label={t({ en: 'Edit message', zh: '编辑消息' })} />
    </ComposerPrimitive.Input>
    <Group justify="flex-end" mt="xs">
      <ComposerPrimitive.Cancel asChild><Button color="secondary" variant="ghost" size="sm" pill>{t({ en: 'Cancel', zh: '取消' })}</Button></ComposerPrimitive.Cancel>
      <ComposerPrimitive.Send asChild><Button color="primary" size="sm" pill>{t({ en: 'Send in new branch', zh: '发送到新分支' })}</Button></ComposerPrimitive.Send>
    </Group>
  </ComposerPrimitive.Root>;
}

function formatMessageTime(value: Date | undefined, locale: string): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  const now = new Date();
  const sameDay = value.toDateString() === now.toDateString();
  return sameDay
    ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(value)
    : new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(value);
}

interface LinkPreviewResult {
  url?: string;
  title?: string;
  content?: string;
  ok?: boolean;
  truncated?: boolean;
  chars?: number;
  reason?: string;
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
  const t = useLanguage();
  const urls = [...new Set(text.match(/https?:\/\/[^\s<>()[\]{}"']+/g) ?? [])]
    .map(trimLinkEnd)
    .slice(0, 3);
  const preview = useQuery({
    queryKey: ['link-previews', urls.join('\n')],
    queryFn: ({ signal }) => api<{ results?: LinkPreviewResult[] }>('/api/v2/fetch-batch', {
      method: 'POST', signal, body: JSON.stringify({ urls }),
    }),
    enabled: urls.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  if (!urls.length) return null;
  const byUrl = new Map((preview.data?.results ?? []).flatMap((entry) =>
    entry?.url ? [[entry.url, entry] as const] : []));
  return <Stack gap="xs" mt="xs">
    {urls.map((url) => {
      const fetched = byUrl.get(url);
      const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })();
      let excerpt = '';
      if (fetched?.content) {
        const suffix = fetched.content.length > 220 ? '…' : '';
        excerpt = `${fetched.content.slice(0, 220)}${suffix}`;
      }
      let status = fetched?.reason || t({ en: 'Preview unavailable', zh: '预览不可用' });
      if (fetched?.ok) {
        const kind = fetched.truncated ? { en: 'excerpt', zh: '摘要' } : { en: 'full', zh: '全文' };
        const chars = fetched.chars ?? fetched.content?.length ?? 0;
        status = t({ en: `${t(kind)} · ${chars} chars`, zh: `${t(kind)} · ${chars} 字符` });
      } else if (preview.isPending) {
        status = t({ en: 'Loading preview…', zh: '正在加载预览…' });
      }
      return <div key={url} className={styles.linkCard} data-state={fetched?.ok ? 'ok' : 'err'}>
        <Group gap={6} className={styles.linkCardHead}>
          <Text size="xs" c="dimmed">{host}</Text>
          <Text component="output" size="xs" c={fetched?.ok ? 'dimmed' : 'red'}>{status}</Text>
        </Group>
        <Anchor href={url} target="_blank" rel="noopener noreferrer" size="sm" fw={500} lineClamp={1}>
          {fetched?.title || url}
        </Anchor>
        {excerpt && <Text size="xs" c="dimmed" lineClamp={2}>{excerpt}</Text>}
      </div>;
    })}
  </Stack>;
}

/* A centered divider stamps the turn's time over the first user message of
   a group — same day shows the clock, older groups get the date with it. */
function formatDividerTime(value: Date, locale: string, yesterday: string): string {
  const now = new Date();
  const sameDay = value.toDateString() === now.toDateString();
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(value);
  if (sameDay) return time;
  if (value.toDateString() === yesterdayDate.toDateString()) return `${yesterday} ${time}`;
  return `${new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value)} ${time}`;
}

function MessageBody({ readOnly }: Readonly<{ readOnly?: boolean }>) {
  const t = useLanguage();
  const role = useAuiState((state) => state.message.role);
  const running = useAuiState((state) => state.message.status?.type === 'running');
  const completed = useAuiState((state) => state.message.status?.type === 'complete');
  /* First message of the thread, or the first turn after an hour of quiet —
     mirroring the phone client's centered group stamps. */
  const divider = useAuiState((state) => {
    if (state.message.role !== 'user') return '';
    const created = state.message.createdAt;
    if (!created) return '';
    const rows = state.thread.messages;
    const index = rows.findIndex((row) => row.id === state.message.id);
    if (index < 0) return '';
    if (index === 0) return created;
    const previous = rows[index - 1]!.createdAt;
    if (!previous) return created;
    const gap = created.getTime() - previous.getTime();
    const newDay = created.toDateString() !== previous.toDateString();
    return gap >= 60 * 60_000 || newDay ? created : '';
  });
  const pending = useAuiState((state) => !state.message.content.some((part) => part.type !== 'text' || part.text.trim()));
  const id = useAuiState((state) => state.message.id);
  const fresh = useContext(FreshMessagesContext).has(id);
  const variant = useContext(VariantContext).info.get(id);
  const onSwitchVariant = useContext(VariantContext).onSwitch;
  const text = useAuiState((state) => state.message.content
    .filter((part) => part.type === 'text').map((part) => part.text).join(''));
  const html = useAuiState((state) => {
    const value = state.message.metadata?.custom?.html;
    return typeof value === 'string' && value ? value : null;
  });
  return (
    <TurnFilesProvider id={id}>
    <MessagePrimitive.Root className={styles.message} data-author={role} data-message-id={id} data-running={running || undefined} data-fresh={fresh || undefined}>
      {divider && <div className={styles.dayDivider}><time dateTime={divider.toISOString()}>
        {formatDividerTime(divider, t({ en: 'en', zh: 'zh' }), t({ en: 'Yesterday', zh: '昨天' }))}
      </time></div>}
      {role === 'user' && <MessageFiles id={id} />}
      {(role !== 'user' || !pending) && <div className={role === 'user' ? `${styles.userMessage} ${fileStyles.userBubble}` : styles.assistantMessage}>
        <MessagePrimitive.Parts components={parts} />
        {/* A formatted-HTML answer has no text part; render it in the same
            sandboxed frame as ```html fences instead of an empty bubble. */}
        {html && role === 'assistant' && <Suspense fallback={<ToolCardSkeleton
          label={t({ en: 'Rendering…', zh: '正在渲染…' })} />}>
          <VizCard language="html" source={html} />
        </Suspense>}
        {role === 'assistant' && running && <StepNotes step={id} running />}
        {role === 'user' && text && <LinkPreviews text={text} />}
        {pending && running && !html && <div className={styles.waiting}>
          <BrandLoading delayed size={18} label={t({ en: 'Waiting for a response', zh: '正在等待回复' })} />
        </div>}
      </div>}
      {role === 'assistant' && <ResponseSources />}
      {!readOnly && role === 'assistant' && completed && text.trim() && isWritingReply(id) &&
        <Suspense fallback={null}><WritingCard key={id} text={text} /></Suspense>}
      {!readOnly && role === 'assistant' && !running && text && /^research-[0-9a-f-]{36}$/i.test(id)
        && <ResearchReportActions text={text} />}
      {role === 'assistant' && <MessageFiles id={id} html={Boolean(html)} />}
      {role === 'assistant' && <TurnRecovery readOnly={readOnly} />}
      {!readOnly && <MessageActions text={text} variant={variant} switchVariant={onSwitchVariant} />}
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

export function Transcript({ readOnly, viewport, sessionId, storedMessages, freshIds, findOpen = false,
  onFindClose, hasEarlier = false, loadAllEarlier, variantInfo, onSwitchVariant, messageActions, onPreview }: Readonly<{
  readOnly?: boolean; viewport?: RefObject<HTMLDivElement | null>; sessionId?: string;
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
  const rootRef = useRef<HTMLDivElement>(null);
  const [findQuery, setFindQuery] = useState('');
  const steps = useMemo(() => publicSteps(storedMessages), [storedMessages]);
  const surfaces = useMemo(() => toolSurfaceIndex(storedMessages), [storedMessages]);
  const streamingSurfaces = useMemo(() => streamingSurfaceIds(storedMessages), [storedMessages]);
  const toolRecords = useMemo(() => toolRecordsIndex(storedMessages), [storedMessages]);
  const finding = Boolean(findOpen && findQuery.trim());
  const variantContext = useMemo(() => ({
    info: variantInfo ?? new Map<string, VariantInfo>(),
    onSwitch: onSwitchVariant ?? (() => {}),
  }), [variantInfo, onSwitchVariant]);
  const freshMessages = useMemo(() => freshIds ?? new Set<string>(), [freshIds]);
  const messageComponents = readOnly ? sharedMessages : messages;
  useEffect(() => {
    if (!findOpen) setFindQuery('');
  }, [findOpen]);
  return <SessionIdContext.Provider value={sessionId}>
    <MessageActionsContext.Provider value={messageActions ?? null}>
    <TranscriptReadOnlyContext.Provider value={Boolean(readOnly)}>
    <VariantContext.Provider value={variantContext}>
    <TouchActions.Provider value={Boolean(touch)}>
    <FreshMessagesContext.Provider value={freshMessages}>
    <StepContext.Provider value={steps}>
    <SurfaceIndexContext.Provider value={surfaces}>
    <StreamingSurfaceContext.Provider value={streamingSurfaces}>
    <MessageToolRecordsContext.Provider value={toolRecords}>
    <TranscriptFilesProvider messages={storedMessages} onPreview={onPreview}>
    <div className={styles.transcript} ref={rootRef}>
    {findOpen && onFindClose && <FindInConversation
      open={findOpen}
      query={findQuery}
      onQueryChange={setFindQuery}
      onClose={onFindClose}
      rootRef={rootRef}
      messages={storedMessages ?? []}
      hasEarlier={hasEarlier}
      loadAllEarlier={loadAllEarlier ?? (async () => {})}
    />}
    <AuiIf condition={(state) => state.thread.hasEarlier}>
      <ThreadPrimitive.LoadEarlier asChild>
        <Button color="secondary" variant="ghost" size="sm" pill className={styles.earlierButton}>{t({ en: 'Load earlier messages', zh: '加载较早消息' })}</Button>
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
    </StepContext.Provider>
    </FreshMessagesContext.Provider>
    </TouchActions.Provider>
    </VariantContext.Provider>
    </TranscriptReadOnlyContext.Provider>
    </MessageActionsContext.Provider>
  </SessionIdContext.Provider>;
}

function useStableThreadMessageIds() {
  const messages = useAuiState((state) => state.thread.messages);
  const previous = useRef<readonly string[]>([]);
  const ids = messages.map((message) => message.id);
  const same = previous.current.length === ids.length && previous.current.every((id, index) => id === ids[index]);
  if (!same) previous.current = ids;
  return previous.current;
}

function VirtualTranscript({ viewport, readOnly }: Readonly<{ viewport: RefObject<HTMLDivElement | null>; readOnly?: boolean }>) {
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
  return <div className={styles.virtualTranscript} style={{ height: rows.getTotalSize() }} data-virtual-transcript>
    {rows.getVirtualItems().map((row) => (
      <div className={styles.virtualRow} key={row.key} data-index={row.index} data-last={row.index === ids.length - 1 || undefined}
        ref={rows.measureElement}
        style={{ transform: `translateY(${row.start}px)` }}>
        <ThreadPrimitive.MessageByIndex index={row.index} components={readOnly ? sharedMessages : messages} />
      </div>
    ))}
  </div>;
}

export function ScrollToBottom() {
  const t = useLanguage();
  const allowMotion = !useMotionSuppressed();
  return <ThreadPrimitive.ScrollToBottom asChild behavior={allowMotion ? 'smooth' : 'instant'}>
    <Button color="secondary" variant="outline" size="lg" uniform pill className={styles.scrollToBottom}
      aria-label={t({ en: 'Jump to latest message', zh: '跳转到最新消息' })}><ArrowDownIcon size={17} /></Button>
  </ThreadPrimitive.ScrollToBottom>;
}
