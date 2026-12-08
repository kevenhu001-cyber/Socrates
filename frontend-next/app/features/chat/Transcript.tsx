import {
  ActionBarPrimitive, AttachmentPrimitive, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, unstable_useThreadMessageIds, type ToolCallMessagePartProps,
} from '@assistant-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ActionIcon, Anchor, Button, Code, Group, Text, Textarea, VisuallyHidden } from '@mantine/core';
import { LoaderCircle } from 'lucide-react';
import {
  AlertIcon, ArrowDownIcon, ChevronRightIcon, CopyIcon, FileTextIcon, GlobeIcon, PencilIcon, ReloadIcon,
  TerminalIcon, WrenchIcon, XmarkIcon,
} from '../../ui/icons';
import { sourceCardsOf, toolTargetOf, type SourceCardView } from '@socrates/core/toolCardModel';
import { toolLabel } from '@socrates/core/toolModel';
import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

const Markdown = lazy(() => import('./Markdown'));

function MarkdownPart({ text }: { text: string }) {
  return <Suspense fallback={<Text className={styles.verbatim}>{text}</Text>}><Markdown /></Suspense>;
}

function Reasoning({ text }: { text: string }) {
  const t = useLanguage();
  const thinking = useAuiState((state) => state.message.status?.type === 'running'
    && !state.message.content.some((part) => part.type === 'text' && part.text));
  const finished = useAuiState((state) => state.message.status?.type === 'complete');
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
          {thinking ? t({ en: 'Thinking', zh: '正在思考' }) : t({ en: 'Thoughts', zh: '思考' })}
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
} as const;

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

function Tool({ toolName, args, argsText, result, isError }: ToolCallMessagePartProps) {
  const t = useLanguage();
  const [open, setOpen] = useState(false);
  const phase = useAuiState((state) => state.message.status?.type);
  const running = result === undefined && !isError && phase === 'running';
  const stopped = !isError && result === undefined && phase === 'incomplete';
  const descriptiveName = toolNames[toolName as keyof typeof toolNames];
  const title = descriptiveName ? t(descriptiveName) : toolLabel(toolName);
  const web = toolName === 'web_search' || toolName === 'web_fetch' || toolName === 'arxiv_search';
  const sources = web ? searchSources(result) : [];
  const target = toolTargetOf(toolName, args);
  const Glyph = web ? GlobeIcon : toolName === 'code_interpreter' ? TerminalIcon : WrenchIcon;
  const caption = isError ? t({ en: 'Failed', zh: '失败' })
    : stopped ? t({ en: 'Stopped', zh: '已停止' })
      : running ? t({ en: 'Running', zh: '运行中' })
        : result === undefined ? t({ en: 'No output', zh: '无输出' }) : '';
  const hasArguments = Boolean(argsText && argsText !== '{}');
  const output = open && result !== undefined
    ? typeof result === 'string' ? result : JSON.stringify(result, null, 2)
    : '';
  return <details className={styles.activity} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className={styles.activityToggle}>
      {isError ? <AlertIcon size={15} aria-hidden /> : running
        ? <LoaderCircle size={15} className={styles.spin} aria-hidden />
        : <Glyph size={15} aria-hidden />}
      <span>{title}</span>
      {sources.length ? <span className={styles.sourceStack} aria-hidden>
        {sources.slice(0, 2).map((source) => <SiteMark key={source.key} source={source} />)}
      </span> : target && <span className={styles.toolTarget}>{target}</span>}
      {caption && <span className={styles.toolStatus} role="status">{caption}</span>}
      <ChevronRightIcon size={13} className={styles.chevron} aria-hidden />
    </summary>
    {open && <div className={styles.activityBody}>
      {sources.length > 0 && <ul className={styles.sources}>
        {sources.map((source) => <li key={source.key}><a href={source.url!} target="_blank" rel="noopener noreferrer">
          <SiteMark source={source} />
          <span className={styles.sourceCopy}>
            <span>{source.title}</span>
            {source.host && source.host !== source.title && <small>{source.host}</small>}
          </span>
        </a></li>)}
      </ul>}
      {sources.length > 0 && (hasArguments || output) ? (
        <details className={styles.rawOutput}>
          <summary>{t({ en: 'Technical details', zh: '技术详情' })}</summary>
          {hasArguments && <Code block>{argsText}</Code>}
          {output && <Code block>{output}</Code>}
        </details>
      ) : <>
        {hasArguments && <Code block>{argsText}</Code>}
        {output && <Code block>{output}</Code>}
      </>}
      {!output && !hasArguments && !sources.length && <Text size="sm" c="dimmed">
        {running ? t({ en: 'Waiting for a result…', zh: '正在等待结果…' }) : t({ en: 'No further details.', zh: '没有更多详情。' })}
      </Text>}
    </div>}
  </details>;
}

const parts = { Text: MarkdownPart, Reasoning, tools: { Fallback: Tool } };

export function FileChip({ removable = false }: { removable?: boolean }) {
  const t = useLanguage();
  const file = useAuiState((state) => state.attachment);
  const uri = file.content?.find((part) => part.type === 'file')?.data;
  return <Group gap={6} className={styles.chip} wrap="nowrap">
    <FileTextIcon size={15} aria-hidden />
    {uri?.startsWith('/api/v2/files/') ? <Anchor href={uri} target="_blank" rel="noopener noreferrer" size="xs">
      <AttachmentPrimitive.Name />
    </Anchor> : <Text size="xs"><AttachmentPrimitive.Name /></Text>}
    {removable && (
      <AttachmentPrimitive.Remove asChild>
        <ActionIcon variant="subtle" size="sm" aria-label={t({ en: 'Remove file', zh: '移除附件' })}>
          <XmarkIcon size={13} />
        </ActionIcon>
      </AttachmentPrimitive.Remove>
    )}
  </Group>;
}

function ComposerFile() {
  return <FileChip removable />;
}

export const composerAttachments = { Attachment: ComposerFile };
const messageAttachments = { Attachment: FileChip };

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

function MessageBody({ readOnly }: { readOnly?: boolean }) {
  const t = useLanguage();
  const role = useAuiState((state) => state.message.role);
  const running = useAuiState((state) => state.message.status?.type === 'running');
  const pending = useAuiState((state) => state.message.content.length === 0);
  return (
    <MessagePrimitive.Root className={styles.message} data-author={role}>
      <div className={styles.attachmentList}><MessagePrimitive.Attachments components={messageAttachments} /></div>
      <div className={role === 'user' ? styles.userMessage : styles.assistantMessage}>
        <MessagePrimitive.Parts components={parts} />
        {pending && running && <Text size="sm" c="dimmed" role="status" className={styles.thinking}>{t({ en: 'Thinking…', zh: '正在思考…' })}</Text>}
      </div>
      {!readOnly && <ActionBarPrimitive.Root className={styles.actions} hideWhenRunning>
        <ActionBarPrimitive.Copy asChild><ActionIcon variant="subtle" color="gray" size={32} radius="xl" aria-label={t({ en: 'Copy message', zh: '复制消息' })}><CopyIcon size={15} /></ActionIcon></ActionBarPrimitive.Copy>
        {role === 'assistant' ? (
          <ActionBarPrimitive.Reload asChild><ActionIcon variant="subtle" color="gray" size={32} radius="xl" aria-label={t({ en: 'Regenerate', zh: '重新生成' })}><ReloadIcon size={15} /></ActionIcon></ActionBarPrimitive.Reload>
        ) : (
          <ActionBarPrimitive.Edit asChild><ActionIcon variant="subtle" color="gray" size={32} radius="xl" aria-label={t({ en: 'Edit message', zh: '编辑消息' })}><PencilIcon size={15} /></ActionIcon></ActionBarPrimitive.Edit>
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

export function Transcript({ readOnly, viewport }: { readOnly?: boolean; viewport?: RefObject<HTMLDivElement | null> }) {
  const t = useLanguage();
  const count = useAuiState((state) => state.thread.messages.length);
  return <div className={styles.transcript}>
    <AuiIf condition={(state) => state.thread.hasEarlier}>
      <ThreadPrimitive.LoadEarlier asChild>
        <Button variant="subtle" size="xs" mx="auto">{t({ en: 'Load earlier messages', zh: '加载较早消息' })}</Button>
      </ThreadPrimitive.LoadEarlier>
    </AuiIf>
    {viewport && count >= 100 ? (
      <VirtualTranscript viewport={viewport} />
    ) : (
      <ThreadPrimitive.Messages components={readOnly ? sharedMessages : messages} />
    )}
  </div>;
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
