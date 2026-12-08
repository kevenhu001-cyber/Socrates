import {
  ActionBarPrimitive, AttachmentPrimitive, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, unstable_useThreadMessageIds, type ToolCallMessagePartProps,
} from '@assistant-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ActionIcon, Anchor, Button, Code, Group, Paper, Text, Textarea, VisuallyHidden } from '@mantine/core';
import { ArrowDown, Check, ChevronDown, CircleAlert, Copy, LoaderCircle, Pencil, RefreshCw, Wrench, X } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

const Markdown = lazy(() => import('./Markdown'));

function MarkdownPart({ text }: { text: string }) {
  return <Suspense fallback={<Text className={styles.verbatim}>{text}</Text>}><Markdown /></Suspense>;
}

function Reasoning({ text }: { text: string }) {
  const t = useLanguage();
  const thinking = useAuiState((state) => state.message.status?.type === 'running');
  const wasThinking = useRef(false);
  const [completed, setCompleted] = useState(false);
  useEffect(() => {
    if (thinking) wasThinking.current = true;
    else if (wasThinking.current) setCompleted(true);
  }, [thinking]);
  return <>
    <details className={styles.reasoning} data-thinking={thinking || undefined}>
      <summary>
        <ChevronDown size={14} className={styles.chevron} aria-hidden />
        <span>{t({ en: 'Reasoning', zh: '思考过程' })}</span>
      </summary>
      <Text size="sm" className={styles.reasoningBody}>{text}</Text>
    </details>
    {/* Outside the details: a live region inside collapsed content is display:none
       and never announced. Announce once when streaming finishes. */}
    <VisuallyHidden aria-live="polite">
      {completed ? t({ en: 'Reasoning completed', zh: '思考完成' }) : ''}
    </VisuallyHidden>
  </>;
}

function Tool({ toolName, argsText, result, isError }: ToolCallMessagePartProps) {
  const t = useLanguage();
  const output = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  const running = result === undefined && !isError;
  const status = running
    ? t({ en: 'Running', zh: '运行中' })
    : isError ? t({ en: 'Failed', zh: '失败' }) : t({ en: 'Completed', zh: '已完成' });
  return <details className={styles.toolCard}>
    <summary>
      <Wrench size={13} aria-hidden />
      <span className={styles.toolName}>{toolName}</span>
      <span className={styles.toolStatus} role="status">
        {running
          ? <LoaderCircle size={13} className={styles.spin} aria-hidden />
          : isError ? <CircleAlert size={13} aria-hidden /> : <Check size={13} aria-hidden />}
        {status}
      </span>
    </summary>
    <div className={styles.toolBody}>
      {argsText !== '{}' && <Code block>{argsText}</Code>}
      {output && <Code block>{output}</Code>}
    </div>
  </details>;
}

const parts = { Text: MarkdownPart, Reasoning, tools: { Fallback: Tool } };

export function FileChip({ removable = false }: { removable?: boolean }) {
  const t = useLanguage();
  const file = useAuiState((state) => state.attachment);
  const uri = file.content?.find((part) => part.type === 'file')?.data;
  return <Group gap={5} className={styles.chip} wrap="nowrap">
    {uri?.startsWith('/api/v2/files/') ? <Anchor href={uri} target="_blank" rel="noopener noreferrer" size="xs">
      <AttachmentPrimitive.Name />
    </Anchor> : <Text size="xs"><AttachmentPrimitive.Name /></Text>}
    {removable && (
      <AttachmentPrimitive.Remove asChild>
        <ActionIcon variant="subtle" size="sm" aria-label={t({ en: 'Remove file', zh: '移除附件' })}>
          <X size={13} />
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
      <Group mb={4} gap={5}><MessagePrimitive.Attachments components={messageAttachments} /></Group>
      <Paper className={role === 'user' ? styles.userMessage : styles.assistantMessage} radius={0}>
        <MessagePrimitive.Parts components={parts} />
        {pending && running && <Text size="sm" c="dimmed" role="status" className={styles.thinking}>{t({ en: 'Thinking…', zh: '正在思考…' })}</Text>}
      </Paper>
      {!readOnly && <ActionBarPrimitive.Root className={styles.actions} hideWhenRunning>
        <ActionBarPrimitive.Copy asChild><ActionIcon variant="subtle" color="gray" size={26} aria-label={t({ en: 'Copy message', zh: '复制消息' })}><Copy size={14} /></ActionIcon></ActionBarPrimitive.Copy>
        {role === 'assistant' ? (
          <ActionBarPrimitive.Reload asChild><ActionIcon variant="subtle" color="gray" size={26} aria-label={t({ en: 'Regenerate', zh: '重新生成' })}><RefreshCw size={14} /></ActionIcon></ActionBarPrimitive.Reload>
        ) : (
          <ActionBarPrimitive.Edit asChild><ActionIcon variant="subtle" color="gray" size={26} aria-label={t({ en: 'Edit message', zh: '编辑消息' })}><Pencil size={14} /></ActionIcon></ActionBarPrimitive.Edit>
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
      <div className={styles.virtualRow} key={row.key} data-index={row.index} ref={rows.measureElement}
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
      aria-label={t({ en: 'Jump to latest message', zh: '跳转到最新消息' })}><ArrowDown size={17} /></ActionIcon>
  </ThreadPrimitive.ScrollToBottom>;
}
