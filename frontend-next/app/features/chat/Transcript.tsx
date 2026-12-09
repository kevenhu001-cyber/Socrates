import {
  ActionBarPrimitive, AttachmentPrimitive, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, unstable_useThreadMessageIds, type ToolCallMessagePartProps,
} from '@assistant-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQuery } from '@tanstack/react-query';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActionIcon, Anchor, Button, Drawer, Group, Menu, Stack, Text, Textarea, VisuallyHidden } from '@mantine/core';
import { ChevronLeft, ChevronRight, Ellipsis, LoaderCircle, ThumbsDown, ThumbsUp, Volume2, VolumeX } from 'lucide-react';
import type { VariantInfo } from './useConversation';
import {
  AlertIcon, ArrowDownIcon, CheckIcon, ChevronRightIcon, CopyIcon, FileTextIcon, GlobeIcon, PencilIcon, ReloadIcon,
  TerminalIcon, WrenchIcon, XmarkIcon,
} from '../../ui/icons';
import { sourceCardsOf, toolTargetOf, type SourceCardView } from '@socrates/core/toolCardModel';
import { toolInputPreview, toolLabel } from '@socrates/core/toolModel';
import type { JsonValue } from '@socrates/contracts';
import { api } from '../../lib/api';
import { useLanguage, usePreferences } from '../../lib/language';
import { stripCitationMarkers } from './citations';
import type { StoredMessage, UiSurface } from './messages';
import { FindInConversation } from './FindInConversation';
import { SessionIdContext } from './sessionContext';
import styles from './chat.module.css';

const Markdown = lazy(() => import('./Markdown'));
const Surface = lazy(() => import('./surface/Surface'));
const Visualization = lazy(() => import('./viz/Visualization'));
const VizCard = lazy(() => import('./VizCard'));

function MarkdownPart({ text }: { text: string }) {
  const role = useAuiState((state) => state.message.role);
  /* Search markers are model noise in an answer; a user's own brackets stay. */
  return <Suspense fallback={<Text className={styles.verbatim}>{text}</Text>}>
    <Markdown preprocess={role === 'assistant' ? stripCitationMarkers : undefined} />
  </Suspense>;
}

function Reasoning({ text }: { text: string }) {
  const t = useLanguage();
  const thinking = useAuiState((state) => state.message.status?.type === 'running'
    && !state.message.content.some((part) => part.type === 'text' && part.text));
  const finished = useAuiState((state) => state.message.status?.type === 'complete');
  const seconds = useAuiState((state) => state.message.metadata.custom?.reasoningDurationSec);
  const settledSeconds = typeof seconds === 'number' && Number.isFinite(seconds)
    ? Math.max(1, Math.round(seconds)) : 0;
  const wasThinking = useRef(false);
  const [completed, setCompleted] = useState(false);
  useEffect(() => {
    if (thinking) wasThinking.current = true;
    else if (wasThinking.current && finished) setCompleted(true);
  }, [finished, thinking]);
  return <>
    <details className={styles.activity}>
      <summary className={styles.activityToggle}>
        <span className={thinking ? styles.thinking : undefined}>
          {thinking
            ? t({ en: 'Thinking', zh: '正在思考' })
            : settledSeconds
              ? t({ en: `Thought for ${settledSeconds}s`, zh: `思考了 ${settledSeconds} 秒` })
              : t({ en: 'Thoughts', zh: '思考' })}
        </span>
        <ChevronRightIcon size={13} className={styles.chevron} aria-hidden />
      </summary>
      <div className={styles.activityBody}><p className={styles.reasoningBody}>{text}</p></div>
    </details>
    <VisuallyHidden aria-live="polite">
      {completed ? t({ en: 'Thinking finished', zh: '思考完成' }) : ''}
    </VisuallyHidden>
  </>;
}

const toolNames = {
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
function visualizationOf(input: Record<string, JsonValue> | undefined) {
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

function searchSources(result: unknown) {
  const items = Array.isArray(result) ? result
    : result && typeof result === 'object' && 'results' in result && Array.isArray(result.results)
      ? result.results : [];
  return sourceCardsOf(items.filter((item): item is { title?: string; url: string } =>
    item !== null && typeof item === 'object' && typeof item.url === 'string'
    && (item.title === undefined || typeof item.title === 'string'))
    .slice(0, 10).map(({ title, url }) => ({ title, url })))
    .filter((source) => source.url);
}

function SiteMark({ source }: { source: SourceCardView }) {
  const [failed, setFailed] = useState(false);
  return <span className={styles.siteMark} aria-hidden>
    {failed || !source.favicon ? source.monogram :
      <img src={source.favicon} loading="lazy" alt="" onError={() => setFailed(true)} />}
  </span>;
}

/** One chip per site: several results from one domain are one site. */
function uniqueHosts(sources: SourceCardView[]) {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = source.host || source.url || source.key;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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

function Tool({ toolName, toolCallId, args, argsText, result, isError }: ToolCallMessagePartProps) {
  const t = useLanguage();
  const surface = useContext(SurfaceIndexContext).get(toolCallId);
  const input = inputOf(args);
  const visualization = toolName === 'render_visualization' && !isError ? visualizationOf(input) : null;
  const [open, setOpen] = useState(Boolean(surface?.nodes.length || visualization));
  const phase = useAuiState((state) => state.message.status?.type);
  const running = result === undefined && !isError && phase === 'running';
  const stopped = !isError && result === undefined && phase === 'incomplete';
  const descriptiveName = toolNames[toolName as keyof typeof toolNames];
  const knowledgeMapUpdate = toolName === 'update_knowledge_map';
  const title = knowledgeMapUpdate
    ? t(isError
      ? { en: 'Knowledge network update failed', zh: '知识网络更新失败' }
      : running
        ? { en: 'Updating knowledge network', zh: '正在更新知识网络' }
        : { en: 'Knowledge network updated', zh: '知识网络已更新' })
    : descriptiveName ? t(descriptiveName) : toolLabel(toolName);
  const searching = toolName === 'web_search' || toolName === 'arxiv_search';
  const web = searching || toolName === 'web_fetch';
  const sources = searching ? uniqueHosts(searchSources(result)) : [];
  /* The shared target rules cover search/fetch/file tools; the rest fall back
     to the same one-line input preview the legacy card shows, so a code row
     says what it ran instead of only "Run code". A name with no preview rule
     serialises its arguments instead, and that is a document, not a header. */
  const preview = toolInputPreview(toolName, input);
  const target = knowledgeMapUpdate ? '' : toolTargetOf(toolName, input) || (preview.startsWith('{') ? '' : preview);
  const Glyph = web ? GlobeIcon : toolName === 'code_interpreter' ? TerminalIcon : WrenchIcon;
  const caption = isError ? t({ en: 'Failed', zh: '失败' })
    : stopped ? t({ en: 'Stopped', zh: '已停止' }) : '';
  const argsJson = prettyArgs(input, argsText);
  const output = open && result !== undefined
    ? typeof result === 'string' ? result : JSON.stringify(result, null, 2)
    : '';
  /* A web row reports the sites it leaned on, not the verb again: while
     running the favicon stack fills in as results land, and the count is the
     headline either way. */
  const count = sources.length;
  const searchLabel = running
    ? count
      ? t({ en: `Searching ${count} site${count === 1 ? '' : 's'}`, zh: `正在搜索 ${count} 个网站` })
      : t({ en: 'Searching the web', zh: '正在搜索网页' })
    : count
      ? t({ en: `Searched ${count} site${count === 1 ? '' : 's'}`, zh: `已搜索 ${count} 个网站` })
      : t({ en: 'Search finished', zh: '搜索完成' });
  const marks = searching ? (running ? sources.slice(0, 2) : sources.slice(0, 1)) : [];
  /* A code row shows the code that ran, not the JSON envelope around it:
     the escaped `\"code\": \"…\\n…\"` dump is the one detail nobody can read.
     Other tools keep their arguments as plain mono text. A search row's
     chips are its detail; the raw result JSON adds nothing a reader can use,
     so it stays out of the expanded sheet. A committed surface is its own
     detail: the node document in `args` would repeat the rendered panel
     verbatim. A visualization's payload is likewise the chart. */
  const codeText = toolName === 'code_interpreter' && typeof input?.code === 'string' ? input.code : '';
  const showArgs = Boolean(codeText || argsJson) && !surface && !visualization && !knowledgeMapUpdate && (!searching || !sources.length);
  const showOutput = Boolean(output) && !searching && !surface && !visualization && !knowledgeMapUpdate;
  return <details className={styles.activity} open={open}
    onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className={styles.activityToggle}>
      {isError ? <AlertIcon size={18} aria-hidden /> : web
        ? marks.length
          ? <span className={styles.sourceStack} aria-hidden>
            {marks.map((source) => <SiteMark key={source.key} source={source} />)}
          </span>
          : <Glyph size={18} aria-hidden />
        : running
          ? <LoaderCircle size={18} className={styles.spin} aria-hidden />
          : <Glyph size={18} aria-hidden />}
      <span className={styles.toolLabel}>
        {searching ? searchLabel : title}
        {!searching && target ? <span className={styles.toolTarget}>{target}</span> : ''}
      </span>
      {caption && <span className={styles.toolStatus} role="status">{caption}</span>}
      <ChevronRightIcon size={14} className={styles.chevron} aria-hidden />
    </summary>
    {open && <div className={styles.toolBody}>
      {surface && surface.nodes.length > 0 && <Suspense fallback={<Text size="sm" c="dimmed">
        {t({ en: 'Rendering component…', zh: '正在渲染组件…' })}
      </Text>}>
        <Surface source={JSON.stringify({ version: 1, nodes: surface.nodes })} />
      </Suspense>}
      {visualization && <Suspense fallback={<Text size="sm" c="dimmed">
        {t({ en: 'Rendering chart…', zh: '正在渲染图表…' })}
      </Text>}>
        <Visualization {...visualization} />
      </Suspense>}
      {knowledgeMapUpdate && <Text size="sm" c="dimmed">
        {isError || stopped
          ? t({ en: 'The knowledge network was not updated. The conversation is still available.', zh: '知识网络未能更新，对话内容仍然保留。' })
          : running
            ? t({ en: 'Saving concepts, evidence and relationships from this Tutor session.', zh: '正在保存本次导师对话中的概念、依据与关系。' })
            : t({ en: 'Concepts, evidence and relationships were saved for this Tutor session.', zh: '本次导师对话中的概念、依据与关系已保存到知识网络。' })}
      </Text>}
      {sources.length > 0 && <ul className={styles.toolChips}>
        {sources.map((source) => <li key={source.key}>{
          source.url
            ? <a className={styles.toolChip} href={source.url} target="_blank" rel="noopener noreferrer">
              <SiteMark source={source} />
              <span>{source.host || source.title}</span>
            </a>
            : <span className={styles.toolChip}>
              <SiteMark source={source} />
              <span>{source.host || source.title}</span>
            </span>
        }</li>)}
      </ul>}
      {showArgs && <pre className={`${styles.toolJson}${codeText ? ` ${styles.toolCodeSheet}` : ''}`}>{codeText || argsJson}</pre>}
      {showOutput && <pre className={styles.toolJson}>{output}</pre>}
      {!showArgs && !showOutput && !sources.length && !surface && !visualization && !knowledgeMapUpdate && <Text size="sm" c="dimmed">
        {running ? t({ en: 'Waiting for a result…', zh: '正在等待结果…' }) : t({ en: 'No further details.', zh: '没有更多详情。' })}
      </Text>}
    </div>}
  </details>;
}

const parts = { Text: MarkdownPart, Reasoning, tools: { Fallback: Tool } };

/** Message/composer attachment chip. Images render as a thumbnail (the row
 *  is what the reader recognises); every other kind stays an icon + name. */
export function FileChip({ removable = false }: { removable?: boolean }) {
  const t = useLanguage();
  const file = useAuiState((state) => state.attachment);
  const imagePart = file.content?.find((part) => part.type === 'image');
  const filePart = file.content?.find((part) => part.type === 'file');
  const uri = filePart?.data;
  const [brokenImage, setBrokenImage] = useState(false);
  const image = imagePart && 'image' in imagePart ? String(imagePart.image) : '';
  const href = uri?.startsWith('/api/v2/files/') ? uri : image || undefined;
  const remove = removable && (
    <AttachmentPrimitive.Remove asChild>
      <ActionIcon variant="subtle" size="sm" aria-label={t({ en: 'Remove file', zh: '移除附件' })}>
        <XmarkIcon size={13} />
      </ActionIcon>
    </AttachmentPrimitive.Remove>
  );
  if (image && !brokenImage) return <Group gap={8} align="center" className={styles.chipImage}
    wrap="nowrap" data-attachment-image>
    <a href={href} target="_blank" rel="noopener noreferrer" className={styles.chipThumb}>
      <img src={image} alt={file.name} loading="lazy" onError={() => setBrokenImage(true)} />
    </a>
    <Text size="xs" className={styles.chipName}>{file.name}</Text>
    {remove}
  </Group>;
  return <Group gap={6} className={styles.chip} wrap="nowrap">
    <FileTextIcon size={15} aria-hidden />
    {uri?.startsWith('/api/v2/files/') ? <Anchor href={uri} target="_blank" rel="noopener noreferrer" size="xs">
      <AttachmentPrimitive.Name />
    </Anchor> : <Text size="xs"><AttachmentPrimitive.Name /></Text>}
    {remove}
  </Group>;
}

function ComposerFile() {
  return <FileChip removable />;
}

export const composerAttachments = { Attachment: ComposerFile };
const messageAttachments = { Attachment: FileChip };

type MessageRating = 'up' | 'down' | 'none';

/** Persists a vote through the shared feedback endpoint. The row keeps the
 * accepted value locally; a late response can never undo a newer vote because
 * the id is compared before applying. */
/* One utterance at a time: starting a read stops any other, and the message
 * row that owns the current utterance shows the stop control. */
let activeUtterance: SpeechSynthesisUtterance | null = null;

function ReadAloudButton({ text }: { text: string }) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  const [playing, setPlaying] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  useEffect(() => () => {
    if (playing) window.speechSynthesis.cancel();
  }, [playing]);
  if (!supported || !text.trim()) return null;
  const toggle = () => {
    if (playing) {
      window.speechSynthesis.cancel();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'zh' ? 'zh-CN' : 'en-US';
    const settle = () => {
      if (activeUtterance === utterance) {
        activeUtterance = null;
        setPlaying(false);
      }
    };
    utterance.onend = settle;
    utterance.onerror = settle;
    activeUtterance = utterance;
    window.speechSynthesis.speak(utterance);
    setPlaying(true);
  };
  const label = playing ? t({ en: 'Stop reading', zh: '停止朗读' }) : t({ en: 'Read aloud', zh: '朗读' });
  return <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
    className={`${styles.feedbackButton} ${styles.readAloudButton}`}
    data-active={playing || undefined} aria-pressed={playing} aria-label={label} title={label}
    onClick={toggle}>
    {playing ? <VolumeX size={16} /> : <Volume2 size={16} />}
  </ActionIcon>;
}

function FeedbackButtons({ messageId }: { messageId: string }) {
  const t = useLanguage();
  const sessionId = useContext(SessionIdContext);
  const [accepted, setAccepted] = useState<MessageRating>('none');
  const acceptedRef = useRef(accepted);
  acceptedRef.current = accepted;
  const vote = (input: 'up' | 'down') => {
    const previous = acceptedRef.current;
    const next: MessageRating = previous === input ? 'none' : input;
    acceptedRef.current = next;
    setAccepted(next);
    const session = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
    void api(`/api/v2/messages/${encodeURIComponent(messageId)}/feedback${session}`, {
      method: 'PUT',
      body: JSON.stringify({ rating: next }),
    }).catch(() => {
      /* Roll back only when this vote is still the latest one; a failed
         older request must not clobber a newer vote. */
      if (acceptedRef.current === next) {
        acceptedRef.current = previous;
        setAccepted(previous);
      }
    });
  };
  return <>
    <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
      className={styles.feedbackButton} data-active={accepted === 'up' || undefined}
      aria-pressed={accepted === 'up'} aria-label={t({ en: 'Good response', zh: '回答有用' })}
      onClick={() => vote('up')}><ThumbsUp size={16} /></ActionIcon>
    <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
      className={styles.feedbackButton} data-active={accepted === 'down' || undefined}
      aria-pressed={accepted === 'down'} aria-label={t({ en: 'Poor response', zh: '回答欠佳' })}
      onClick={() => vote('down')}><ThumbsDown size={16} /></ActionIcon>
  </>;
}

/** Copy with the chat-demo acknowledgement: the icon flips to a check for one
 * second and further clicks are ignored until it flips back. */
function CopyMessageButton({ text }: { text: string }) {
  const t = useLanguage();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (copied || !text) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    }).catch(() => {
      // Clipboard denial keeps the icon; the text stays selectable.
    });
  };
  return <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
    aria-label={t({ en: 'Copy message', zh: '复制消息' })}
    title={t({ en: 'Copy message', zh: '复制消息' })} onClick={copy}>
    {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
  </ActionIcon>;
}

function EditMessage() {
  const t = useLanguage();
  return <ComposerPrimitive.Root className={styles.edit}>
    <ComposerPrimitive.Input asChild>
      <Textarea autosize minRows={2} aria-label={t({ en: 'Edit message', zh: '编辑消息' })} />
    </ComposerPrimitive.Input>
    <Group justify="flex-end" mt="xs">
      <ComposerPrimitive.Cancel asChild><Button variant="default" size="xs">{t({ en: 'Cancel', zh: '取消' })}</Button></ComposerPrimitive.Cancel>
      <ComposerPrimitive.Send asChild><Button size="xs">{t({ en: 'Send in new branch', zh: '发送到新分支' })}</Button></ComposerPrimitive.Send>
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

/** Bare URLs in a user message unfurl into cards (title + excerpt) via the
 *  same fetch-batch endpoint the legacy client pre-reads for context.
 *  Capped at three links per message; failures degrade to the plain link. */
function LinkPreviews({ text }: { text: string }) {
  const t = useLanguage();
  const urls = [...new Set(text.match(/https?:\/\/[^\s<>()[\]{}"']+/g) ?? [])]
    .map((url) => url.replace(/[.,;:!?]+$/, ''))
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
      const excerpt = fetched?.content ? `${fetched.content.slice(0, 220)}${fetched.content.length > 220 ? '…' : ''}` : '';
      const status = fetched?.ok
        ? t({ en: `${fetched.truncated ? 'excerpt' : 'full'} · ${fetched.chars ?? fetched.content?.length ?? 0} chars`,
          zh: `${fetched.truncated ? '摘要' : '全文'} · ${fetched.chars ?? fetched.content?.length ?? 0} 字符` })
        : preview.isPending ? t({ en: 'Loading preview…', zh: '正在加载预览…' })
          : fetched?.reason || t({ en: 'Preview unavailable', zh: '预览不可用' });
      return <div key={url} className={styles.linkCard} data-state={fetched?.ok ? 'ok' : 'err'}>
        <Group gap={6} className={styles.linkCardHead}>
          <Text size="xs" c="dimmed">{host}</Text>
          <Text size="xs" c={fetched?.ok ? 'dimmed' : 'red'} role="status">{status}</Text>
        </Group>
        <Anchor href={url} target="_blank" rel="noopener noreferrer" size="sm" fw={500} lineClamp={1}>
          {fetched?.title || url}
        </Anchor>
        {excerpt && <Text size="xs" c="dimmed" lineClamp={2}>{excerpt}</Text>}
      </div>;
    })}
  </Stack>;
}

function MessageBody({ readOnly }: { readOnly?: boolean }) {
  const t = useLanguage();
  const locale = t({ en: 'en', zh: 'zh' });
  const role = useAuiState((state) => state.message.role);
  const running = useAuiState((state) => state.message.status?.type === 'running');
  const pending = useAuiState((state) => state.message.content.length === 0);
  /* Selectors must return stable references or primitives: a fresh array
     or Date per call loops useAuiState forever. Select the stable content
     array and the timestamp number, derive everything else with useMemo. */
  const content = useAuiState((state) => state.message.content);
  const createdAtMs = useAuiState((state) => state.message.createdAt?.getTime() ?? null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  /* Sources cited by this turn's search tools, deduped by host — the same
     cards the tool rows show inline, collected into one drawer. */
  const sources = useMemo(() => uniqueHosts(content.flatMap((part) =>
    part.type === 'tool-call' && (part.toolName === 'web_search' || part.toolName === 'arxiv_search')
      ? searchSources(part.result)
      : [])), [content]);
  const createdAt = createdAtMs ? new Date(createdAtMs) : undefined;
  const timeLabel = formatMessageTime(createdAt, locale);
  const id = useAuiState((state) => state.message.id);
  const variant = useContext(VariantContext).info.get(id);
  const onSwitchVariant = useContext(VariantContext).onSwitch;
  const text = useAuiState((state) => state.message.content
    .filter((part) => part.type === 'text').map((part) => part.text).join('\n'));
  const html = useAuiState((state) => {
    const value = state.message.metadata?.custom?.html;
    return typeof value === 'string' && value ? value : null;
  });
  return (
    <MessagePrimitive.Root className={styles.message} data-author={role} data-message-id={id}>
      <div className={styles.attachmentList}><MessagePrimitive.Attachments components={messageAttachments} /></div>
      <div className={role === 'user' ? styles.userMessage : styles.assistantMessage}>
        <MessagePrimitive.Parts components={parts} />
        {/* A formatted-HTML answer has no text part; render it in the same
            sandboxed frame as ```html fences instead of an empty bubble. */}
        {html && role === 'assistant' && <Suspense fallback={<Text size="sm" c="dimmed">
          {t({ en: 'Rendering…', zh: '正在渲染…' })}
        </Text>}>
          <VizCard language="html" source={html} />
        </Suspense>}
        {role === 'user' && text && <LinkPreviews text={text} />}
        {pending && running && <div className={styles.waitingDots} role="status" aria-label={t({ en: 'Thinking…', zh: '正在思考…' })}>
          <span /><span /><span />
        </div>}
      </div>
      {sources.length > 0 && <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
        className={styles.feedbackButton}
        aria-label={t({ en: `Sources (${sources.length})`, zh: `来源（${sources.length}）` })}
        title={t({ en: 'Sources', zh: '来源' })}
        onClick={() => setSourcesOpen(true)}>
        <GlobeIcon size={16} />
      </ActionIcon>}
      <Drawer opened={sourcesOpen} onClose={() => setSourcesOpen(false)} position="right" size="md"
        title={t({ en: 'Sources', zh: '来源' })}>
        <Stack gap="sm">
          {sources.map((source) => (
            <Group key={source.key} gap="sm" wrap="nowrap" align="flex-start">
              <SiteMark source={source} />
              <Stack gap={0} style={{ minWidth: 0 }}>
                {source.url ? (
                  <Anchor href={source.url} target="_blank" rel="noopener noreferrer" size="sm" lineClamp={2}>
                    {source.title || source.host}
                  </Anchor>
                ) : <Text size="sm">{source.title || source.host}</Text>}
                <Text size="xs" c="dimmed" truncate>{source.host || source.url}</Text>
              </Stack>
            </Group>
          ))}
        </Stack>
      </Drawer>
      {!readOnly && <ActionBarPrimitive.Root className={styles.bottom} hideWhenRunning>
        <CopyMessageButton text={text} />
        {role === 'assistant' ? <>
          <ReadAloudButton text={text} />
          <FeedbackButtons messageId={id} />
          <ActionBarPrimitive.Reload asChild><ActionIcon variant="subtle" color="gray" size={28} radius="xl" aria-label={t({ en: 'Regenerate', zh: '重新生成' })}><ReloadIcon size={16} /></ActionIcon></ActionBarPrimitive.Reload>
        </> : (
          <ActionBarPrimitive.Edit asChild><ActionIcon variant="subtle" color="gray" size={28} radius="xl" aria-label={t({ en: 'Edit message', zh: '编辑消息' })}><PencilIcon size={16} /></ActionIcon></ActionBarPrimitive.Edit>
        )}
        {variant && role === 'assistant' && (
          <Group gap={2} align="center" aria-label={t({ en: 'Reply versions', zh: '回复版本' })}>
            <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
              aria-label={t({ en: 'Previous version', zh: '上一个版本' })}
              onClick={() => onSwitchVariant(variant.parentKey, -1)}>
              <ChevronLeft size={15} />
            </ActionIcon>
            <Text size="xs" c="dimmed">{variant.index}/{variant.total}</Text>
            <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
              aria-label={t({ en: 'Next version', zh: '下一个版本' })}
              onClick={() => onSwitchVariant(variant.parentKey, 1)}>
              <ChevronRight size={15} />
            </ActionIcon>
          </Group>
        )}
        <Menu position="bottom-end" shadow="md" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" size={28} radius="xl"
              aria-label={t({ en: 'More actions', zh: '更多操作' })} aria-haspopup="menu">
              <Ellipsis size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={() => { void navigator.clipboard.writeText(text).catch(() => undefined); }}>
              {t({ en: 'Copy message', zh: '复制消息' })}
            </Menu.Item>
            {sources.length > 0 && (
              <Menu.Item onClick={() => setSourcesOpen(true)}>
                {t({ en: `View sources (${sources.length})`, zh: `查看来源（${sources.length}）` })}
              </Menu.Item>
            )}
            {variant && (<>
              <Menu.Item onClick={() => onSwitchVariant(variant.parentKey, -1)}>
                {t({ en: 'Previous version', zh: '上一个版本' })}
              </Menu.Item>
              <Menu.Item onClick={() => onSwitchVariant(variant.parentKey, 1)}>
                {t({ en: 'Next version', zh: '下一个版本' })}
              </Menu.Item>
            </>)}
          </Menu.Dropdown>
        </Menu>
        {timeLabel && (
          <Text component="time" size="xs" c="dimmed" dateTime={createdAt?.toISOString()}>
            {timeLabel}
          </Text>
        )}
      </ActionBarPrimitive.Root>}
    </MessagePrimitive.Root>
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
const SurfaceIndexContext = createContext<Map<string, UiSurface>>(new Map());

/** In-session reply variants (legacy-authored sessions): the visible
 *  reply's position inside its sibling group plus the switch callback. */
const VariantContext = createContext<{
  info: Map<string, VariantInfo>;
  onSwitch: (parentKey: string, direction: 1 | -1) => void;
}>({ info: new Map(), onSwitch: () => {} });

function surfaceIndex(messages: StoredMessage[] | undefined): Map<string, UiSurface> {
  const index = new Map<string, UiSurface>();
  for (const message of messages ?? []) {
    const surfaces = message.turnRuntime?.uiSurfaces;
    if (!Array.isArray(surfaces)) continue;
    for (const surface of surfaces) {
      if (!surface || surface.phase !== 'committed' || !Array.isArray(surface.nodes)) continue;
      if (!surface.nodes.length || !surface.toolCallId) continue;
      index.set(surface.toolCallId, surface);
    }
  }
  return index;
}

export function Transcript({ readOnly, viewport, sessionId, storedMessages, findOpen = false,
  onFindClose, hasEarlier = false, loadAllEarlier, variantInfo, onSwitchVariant }: {
  readOnly?: boolean; viewport?: RefObject<HTMLDivElement | null>; sessionId?: string;
  storedMessages?: StoredMessage[];
  findOpen?: boolean;
  onFindClose?: () => void;
  hasEarlier?: boolean;
  loadAllEarlier?: () => Promise<void>;
  variantInfo?: Map<string, VariantInfo>;
  onSwitchVariant?: (parentKey: string, direction: 1 | -1) => void;
}) {
  const t = useLanguage();
  const count = useAuiState((state) => state.thread.messages.length);
  const rootRef = useRef<HTMLDivElement>(null);
  const [findQuery, setFindQuery] = useState('');
  const surfaces = useMemo(() => surfaceIndex(storedMessages), [storedMessages]);
  const finding = Boolean(findOpen && findQuery.trim());
  useEffect(() => {
    if (!findOpen) setFindQuery('');
  }, [findOpen]);
  return <SessionIdContext.Provider value={sessionId}>
    <VariantContext.Provider value={{ info: variantInfo ?? new Map(), onSwitch: onSwitchVariant ?? (() => {}) }}>
    <SurfaceIndexContext.Provider value={surfaces}>
    <div className={styles.transcript} ref={rootRef} data-finding={finding || undefined}>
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
        <Button variant="subtle" size="xs" mx="auto">{t({ en: 'Load earlier messages', zh: '加载较早消息' })}</Button>
      </ThreadPrimitive.LoadEarlier>
    </AuiIf>
    {viewport && count >= 100 && !finding ? (
      <VirtualTranscript viewport={viewport} />
    ) : (
      <ThreadPrimitive.Messages components={readOnly ? sharedMessages : messages} />
    )}
    </div>
    </SurfaceIndexContext.Provider>
    </VariantContext.Provider>
  </SessionIdContext.Provider>;
}

function VirtualTranscript({ viewport }: { viewport: RefObject<HTMLDivElement | null> }) {
  const ids = unstable_useThreadMessageIds();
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
        <ThreadPrimitive.Unstable_MessageById messageId={ids[row.index]} components={messages} />
      </div>
    ))}
  </div>;
}

export function ScrollToBottom() {
  const t = useLanguage();
  return <ThreadPrimitive.ScrollToBottom asChild>
    <ActionIcon className={styles.scrollToBottom} variant="default" radius="xl" size={36}
      aria-label={t({ en: 'Jump to latest message', zh: '跳转到最新消息' })}><ArrowDownIcon size={17} /></ActionIcon>
  </ThreadPrimitive.ScrollToBottom>;
}
