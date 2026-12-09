import { AssistantRuntimeProvider, AuiIf, ComposerPrimitive, ThreadPrimitive } from '@assistant-ui/react';
import {
  ActionIcon, Alert, Anchor, Button, Center, Group, Loader, Modal,
  Menu, Stack, Text, TextInput, Textarea, Title,
} from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';
import type { SessionDetail, StoredAttachment } from './messages';
import type { FilesResponse } from '../library/types';
import { ModelSelector, useChatOptions, useModels } from './models';
import { ScrollToBottom, Transcript, composerAttachments } from './Transcript';
import { DictationButton, setComposerText } from './Dictation';
import { learningModes, useConversation } from './useConversation';
import {
  BookOpenIcon, CheckIcon, ChevronDownIcon, PaperclipIcon, PlusIcon, SearchIcon, SendIcon, ShareIcon, StopIcon, XmarkIcon,
} from '../../ui/icons';
import styles from './chat.module.css';

export default function ChatPage() {
  const { chatId } = useParams();
  const [search] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as { composePrompt?: unknown } | null;
  const initialPrompt = typeof routeState?.composePrompt === 'string' ? routeState.composePrompt : undefined;
  const account = useAccount();
  const t = useLanguage();
  const session = useQuery({
    queryKey: ['conversation', account.data?.id, chatId],
    queryFn: ({ signal }) => api<SessionDetail>(`/api/v2/sessions/${encodeURIComponent(chatId ?? '')}?tail=40`, { signal }),
    enabled: Boolean(chatId && account.data),
  });

  useEffect(() => {
    if (!initialPrompt) return;
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [initialPrompt, location.pathname, location.search, navigate]);

  if (!account.data) {
    return <div className={styles.guestHome}>
      <HomeTitle />
      <Button component={Link} to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} radius="xl">
        {t({ en: 'Sign in to start', zh: '登录以开始' })}
      </Button>
    </div>;
  }
  if (chatId && session.isPending) return <Center h="100%"><Loader aria-label={t({ en: 'Loading conversation', zh: '正在加载对话' })} /></Center>;
  if (session.error) return <Center h="100%" p="md"><Alert color="red">{session.error.message}</Alert></Center>;
  return <Conversation key={`${account.data.id}:${chatId ?? search.get('project') ?? 'new'}`}
    session={session.data} userId={account.data.id} projectId={session.data?.projectId ?? search.get('project') ?? undefined}
    initialPrompt={initialPrompt} />;
}

function HomeTitle() {
  const t = useLanguage();
  return <div className={styles.homeGreeting}>
    <Title order={1} className={styles.homeTitle}>
      {t({ en: 'What would you like to learn?', zh: '今天想学些什么？' })}
    </Title>
  </div>;
}

function ThreadHeader({ session, findOpen, onFind, setFindButton }: {
  session: SessionDetail;
  findOpen: boolean;
  onFind: () => void;
  setFindButton: (node: HTMLButtonElement | null) => void;
}) {
  const t = useLanguage();
  const mobileThreadHeader = useOutletContext<{ mobileThreadHeader: HTMLElement | null } | undefined>()?.mobileThreadHeader;
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const compact = mobile && mobileThreadHeader;
  const Header = compact ? 'div' : 'header';
  const content = <Header className={compact ? styles.mobileThreadHeader : styles.threadHeader}>
    <div className={styles.threadHeading}>
      <Title order={1} className={styles.threadTitle}>
        {session.title || session.topic || t({ en: 'Conversation', zh: '对话' })}
      </Title>
      {session.branchedFrom?.sessionId && <Anchor component={Link} to={`/chat/${encodeURIComponent(session.branchedFrom.sessionId)}`} size="xs">
        {t({ en: 'Original conversation', zh: '原始对话' })}
      </Anchor>}
    </div>
    <Group gap={4} wrap="nowrap">
      <ActionIcon ref={setFindButton} variant="subtle" color="gray" size={32}
        aria-label={t({ en: 'Find in conversation', zh: '查找对话内容' })}
        aria-expanded={findOpen} onClick={onFind}>
        <SearchIcon size={18} />
      </ActionIcon>
      <ShareConversation id={session.id} />
    </Group>
  </Header>;
  return compact ? createPortal(content, compact) : content;
}

function Conversation({ session, userId, projectId, initialPrompt }: {
  session?: SessionDetail;
  userId: string;
  projectId?: string;
  initialPrompt?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const findButtonRef = useRef<HTMLButtonElement | null>(null);
  const findReturnFocus = useRef<HTMLElement | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [pendingInitialPrompt, setPendingInitialPrompt] = useState(initialPrompt);
  const { model, pending } = useModels();
  const conversation = useConversation({ session, userId, model, projectId });
  const openFind = () => {
    const active = document.activeElement;
    findReturnFocus.current = active instanceof HTMLElement && active !== document.body
      ? active : findButtonRef.current;
    setFindOpen(true);
  };
  const closeFind = () => {
    setFindOpen(false);
    const target = findReturnFocus.current ?? findButtonRef.current;
    window.requestAnimationFrame(() => {
      const destination = target?.isConnected ? target : findButtonRef.current;
      if (destination?.isConnected) destination.focus({ preventScroll: true });
    });
  };

  if (session?.kind === 'exam') return <Navigate to={`/exam/${encodeURIComponent(session.id)}`} replace />;
  return <AssistantRuntimeProvider runtime={conversation.runtime}>
    <ThreadPrimitive.Root className={styles.thread}>
      {session && <ThreadHeader session={session} findOpen={findOpen} onFind={openFind}
        setFindButton={(node) => { findButtonRef.current = node; }} />}
      <ThreadPrimitive.Viewport ref={viewport} className={styles.viewport}>
        <AuiIf condition={(state) => state.thread.isEmpty}>
          <div className={styles.home} data-empty-session={session ? true : undefined}>
            {!session && <HomeTitle />}
            <div className={styles.homeDock}>
              {conversation.error && <Alert color="red" role="alert" mb="sm">{conversation.error}</Alert>}
              <TurnNotices conversation={conversation} />
              <QueueBanner queued={conversation.queued} onCancel={conversation.cancelQueued} />
              <ConversationComposer disabled={!model && !pending} canSwitchMode={!session} followUp={Boolean(session)} mode={conversation.mode}
                learningMode={conversation.learningMode} setLearningMode={conversation.setLearningMode} addLibraryFile={conversation.addLibraryFile}
                draftKey={conversation.activeSessionId ?? session?.id ?? 'new'} userId={userId}
                initialPrompt={pendingInitialPrompt} onInitialPromptConsumed={() => setPendingInitialPrompt(undefined)} />
            </div>
          </div>
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isEmpty}>
          <Transcript viewport={viewport} sessionId={conversation.activeSessionId ?? session?.id}
            storedMessages={conversation.messages}
            findOpen={findOpen} onFindClose={closeFind} hasEarlier={conversation.hasEarlier}
            loadAllEarlier={conversation.loadAllEarlier} />
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isEmpty}>
          <ThreadPrimitive.ViewportFooter className={styles.footer}>
            <ScrollToBottom />
            {conversation.error && <Alert color="red" role="alert" mb="sm">{conversation.error}</Alert>}
            <TurnNotices conversation={conversation} />
            <QueueBanner queued={conversation.queued} onCancel={conversation.cancelQueued} />
            <ConversationComposer disabled={!model && !pending} canSwitchMode={false} followUp={Boolean(session)} mode={conversation.mode}
              learningMode={conversation.learningMode} setLearningMode={conversation.setLearningMode} addLibraryFile={conversation.addLibraryFile}
              draftKey={conversation.activeSessionId ?? session?.id ?? 'new'} userId={userId}
              initialPrompt={pendingInitialPrompt} onInitialPromptConsumed={() => setPendingInitialPrompt(undefined)} />
          </ThreadPrimitive.ViewportFooter>
        </AuiIf>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  </AssistantRuntimeProvider>;
}

function TurnNotices({ conversation }: { conversation: ReturnType<typeof useConversation> }) {
  const t = useLanguage();
  return <>
    {conversation.offline && <Alert color="yellow" variant="light" role="alert" mb="sm">
      {t({ en: 'You are offline. Sending is paused; your draft is kept on this device.', zh: '当前离线，发送已暂停；草稿会保存在本机。' })}
    </Alert>}
    {conversation.retryNotice && <Alert color="gray" variant="light" role="status" mb="sm">
      {t({
        en: `Connection hiccup — retrying (${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts})…`,
        zh: `连接波动，正在重试（${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts}）…`,
      })}
    </Alert>}
    {conversation.approvalWaiting && <Alert color="yellow" variant="light" role="alert" mb="sm">
      {t({
        en: 'A tool is waiting for approval before it can run.',
        zh: '有一个工具正在等待批准后才能运行。',
      })}
    </Alert>}
  </>;
}

function QueueBanner({ queued, onCancel }: { queued: { text: string } | null; onCancel: () => void }) {
  const t = useLanguage();
  if (!queued) return null;
  return <div className={styles.queueBanner} role="status">
    <span className={styles.queueLabel}>
      {t({ en: 'Queued', zh: '已排队' })}
      <strong>{queued.text}</strong>
    </span>
    <ActionIcon variant="subtle" color="gray" size="sm" onClick={onCancel}
      aria-label={t({ en: 'Cancel queued message', zh: '取消排队消息' })}>
      <XmarkIcon size={14} />
    </ActionIcon>
  </div>;
}

function ConversationComposer({ disabled, canSwitchMode, followUp, mode, learningMode, setLearningMode, addLibraryFile, initialPrompt, onInitialPromptConsumed, draftKey, userId }: {
  disabled: boolean;
  canSwitchMode: boolean;
  followUp: boolean;
  mode: 'chat' | 'tutor';
  learningMode: string | null;
  setLearningMode: (value: string | null) => void;
  addLibraryFile: (file: StoredAttachment) => Promise<void>;
  initialPrompt?: string;
  onInitialPromptConsumed?: () => void;
  draftKey?: string;
  userId?: string;
}) {
  const t = useLanguage();
  const root = useRef<HTMLFormElement | null>(null);
  /* A surface's `prompt` button hands its text to the composer instead of
     sending immediately, so the reader can edit before it goes out. */
  useEffect(() => {
    const onPrompt = (event: Event) => {
      const prompt = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (!prompt) return;
      setComposerText(root.current, prompt);
      root.current?.querySelector('textarea')?.focus();
    };
    document.addEventListener('socrates:compose-prompt', onPrompt);
    return () => document.removeEventListener('socrates:compose-prompt', onPrompt);
  }, []);
  useEffect(() => {
    if (!initialPrompt) return;
    setComposerText(root.current, initialPrompt);
    root.current?.querySelector('textarea')?.focus();
    onInitialPromptConsumed?.();
  }, [initialPrompt, onInitialPromptConsumed]);

  /* Draft persistence: the composer text is saved per conversation (and
     per account) so a reload or accidental navigation does not lose an
     unsent message. Restored once on mount; cleared on send. */
  const draftStorageKey = draftKey && userId ? `socrates-next-draft:${userId}:${draftKey}` : null;
  const draftRestored = useRef(false);
  useEffect(() => {
    if (!draftStorageKey || draftRestored.current) return;
    draftRestored.current = true;
    try {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved) setComposerText(root.current, saved);
    } catch {
      // Storage unavailable: drafting stays in-memory only.
    }
  }, [draftStorageKey]);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onComposerInput = () => {
    if (!draftStorageKey) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      const textarea = root.current?.querySelector('textarea');
      try {
        if (textarea?.value) localStorage.setItem(draftStorageKey, textarea.value);
        else localStorage.removeItem(draftStorageKey);
      } catch {
        // See above: persistence is best-effort.
      }
    }, 300);
  };
  const clearDraft = () => {
    if (!draftStorageKey) return;
    try { localStorage.removeItem(draftStorageKey); } catch { /* best-effort */ }
  };
  const placeholder = followUp
    ? t({ en: 'Follow up', zh: '继续跟进' })
    : t({ en: 'Ask anything', zh: '有什么想问的？' });
  return <div className={styles.composeArea}>
    <ComposerPrimitive.Root className={styles.composer} data-composer-root ref={root} onInput={onComposerInput}>
      <div className={styles.attachmentList}><ComposerPrimitive.Attachments components={composerAttachments} /></div>
      <div className={styles.addControl}>
        <AttachmentMenu addLibraryFile={addLibraryFile} canSwitchMode={canSwitchMode} mode={mode} />
      </div>
      <div className={styles.input}>
        <ComposerPrimitive.Input asChild>
          <Textarea variant="unstyled" autosize minRows={1} maxRows={8} placeholder={placeholder} aria-label={placeholder} />
        </ComposerPrimitive.Input>
      </div>
      <div className={styles.composerOptions}>
        {mode === 'tutor' && <LearningModeChip value={learningMode} onChange={setLearningMode} />}
        <DictationButton />
        <ReasoningMenu />
        <ModelSelector compact className={`${styles.composerChip} ${styles.modelChip}`} />
      </div>
      <div className={styles.sendControl}>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <ActionIcon size={36} radius="xl" variant="filled" className={styles.sendButton}
              aria-label={t({ en: 'Stop generating', zh: '停止生成' })}><StopIcon size={13} /></ActionIcon>
          </ComposerPrimitive.Cancel>
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send asChild>
            <ActionIcon size={36} radius="xl" variant="filled" className={styles.sendButton} onClick={clearDraft}
              aria-label={t({ en: 'Send message', zh: '发送消息' })}><SendIcon size={20} /></ActionIcon>
          </ComposerPrimitive.Send>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
    {disabled && <Anchor component={Link} to="/settings/models" size="sm" className={styles.configureModel}>
      {t({ en: 'Configure a model to send messages', zh: '配置模型后即可发送消息' })}
    </Anchor>}
  </div>;
}

function LearningModeChip({ value, onChange }: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const t = useLanguage();
  const items = [
    { id: null, label: { en: 'Learning mode', zh: '学习模式' } },
    ...learningModes.map((item) => ({ id: item.value, label: item.label })),
  ];
  const current = items.find((item) => item.id === value) ?? items[0];
  return <Menu position="bottom-start" shadow="md" withinPortal>
    <Menu.Target><Button size="compact-sm" variant="subtle" color="gray" className={`${styles.composerChip} ${styles.learningChip}`}
      rightSection={<ChevronDownIcon size={13} />} aria-label={t({ en: 'Learning mode', zh: '学习模式' })}>
      {t(current.label)}
    </Button></Menu.Target>
    <Menu.Dropdown>
      {items.map((item) => <Menu.Item key={item.id ?? 'default'} aria-current={item.id === value ? 'true' : undefined}
        rightSection={item.id === value && <CheckIcon size={14} aria-hidden />} onClick={() => onChange(item.id)}>{t(item.label)}</Menu.Item>)}
    </Menu.Dropdown>
  </Menu>;
}

function ReasoningMenu() {
  const t = useLanguage();
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const levels = [
    { id: 'auto', label: { en: 'Auto', zh: '自动' } },
    { id: 'none', label: { en: 'Instant', zh: '即时' } },
    { id: 'low', label: { en: 'Low', zh: '低' } },
    { id: 'medium', label: { en: 'Medium', zh: '中' } },
    { id: 'high', label: { en: 'High', zh: '高' } },
  ] as const;
  return <Menu position="bottom-end" width={168} shadow="md" withinPortal>
    <Menu.Target><Button size="compact-sm" variant="subtle" color="gray" className={`${styles.composerChip} ${styles.reasoningChip}`}
      rightSection={<ChevronDownIcon size={12} aria-hidden />}
      aria-label={t({ en: 'Reasoning effort', zh: '推理强度' })}>
      {t(levels.find((level) => level.id === reasoning)?.label ?? levels[0].label)}
    </Button></Menu.Target>
    <Menu.Dropdown>
      <Menu.Label>{t({ en: 'Reasoning effort', zh: '推理强度' })}</Menu.Label>
      {levels.map((level) => <Menu.Item key={level.id} aria-current={level.id === reasoning ? 'true' : undefined}
        rightSection={level.id === reasoning && <CheckIcon size={14} aria-hidden />} onClick={() => setReasoning(level.id)}>{t(level.label)}</Menu.Item>)}
    </Menu.Dropdown>
  </Menu>;
}

function AttachmentMenu({ addLibraryFile, canSwitchMode, mode }: {
  addLibraryFile: (file: StoredAttachment) => Promise<void>;
  canSwitchMode: boolean;
  mode: 'chat' | 'tutor';
}) {
  const setMode = useChatOptions((state) => state.setMode);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const webSearch = useChatOptions((state) => state.webSearch);
  const setWebSearch = useChatOptions((state) => state.setWebSearch);
  const t = useLanguage();
  const [open, { open: show, close }] = useDisclosure(false);
  const [search, setSearch] = useState('');
  const data = useQuery({
    queryKey: ['attachment-picker'],
    queryFn: ({ signal }) => api<FilesResponse>('/api/v2/files?limit=100', { signal }),
    enabled: open,
    staleTime: 0,
  });
  const files = data.data?.files.filter((file) => file.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  return <>
    <Menu position="bottom-start" radius="1.5rem" width={460} shadow="md" withinPortal
      styles={{ dropdown: { padding: 6, maxWidth: 'calc(100vw - 2rem)' } }}>
      <Menu.Target><ActionIcon size={36} radius="xl" color="gray" variant="subtle" className={styles.composerIconButton} aria-label={t({ en: 'Tools and attachments', zh: '工具与附件' })}>
        <PlusIcon size={20} />
      </ActionIcon></Menu.Target>
      <Menu.Dropdown>
        <ComposerPrimitive.AddAttachment asChild><Menu.Item leftSection={<PaperclipIcon size={20} />}>
          <span className={styles.menuRow}>
            <span className={styles.menuRowTitle}>{t({ en: 'Attach photos and files', zh: '添加照片和文件' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Upload from this computer', zh: '从计算机上传' })}</span>
          </span>
        </Menu.Item></ComposerPrimitive.AddAttachment>
        <Menu.Item onClick={show} leftSection={<BookOpenIcon size={20} />}>
          <span className={styles.menuRow}>
            <span className={styles.menuRowTitle}>{t({ en: 'Add from library', zh: '从资料库添加' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Browse and search your files', zh: '浏览并搜索你的文件' })}</span>
          </span>
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<SearchIcon size={20} />} aria-current={webSearch ? 'true' : undefined}
          rightSection={webSearch ? <CheckIcon size={14} aria-hidden /> : undefined}
          onClick={() => setWebSearch(!webSearch)}>
          <span className={styles.menuRow}>
            <span className={styles.menuRowTitle}>{t({ en: 'Web search', zh: '联网搜索' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Let the model look things up online', zh: '允许模型在线查找资料' })}</span>
          </span>
        </Menu.Item>
        <Menu.Label>{t({ en: 'Response speed', zh: '响应速度' })}</Menu.Label>
        {(['standard', 'fast'] as const).map((value) => (
          <Menu.Item key={value} aria-current={value === speed ? 'true' : undefined}
            rightSection={value === speed ? <CheckIcon size={14} aria-hidden /> : undefined}
            onClick={() => setSpeed(value)}>
            {value === 'standard' ? t({ en: 'Standard', zh: '标准' }) : t({ en: 'Fast', zh: '快速' })}
          </Menu.Item>
        ))}
        {canSwitchMode && <>
          <Menu.Divider visibleFrom="sm" />
          <Menu.Label visibleFrom="sm">{t({ en: 'Conversation mode', zh: '对话模式' })}</Menu.Label>
          {(['chat', 'tutor'] as const).map((value) => <Menu.Item key={value} visibleFrom="sm"
            aria-current={value === mode ? 'true' : undefined}
            rightSection={value === mode && <CheckIcon size={14} aria-hidden />}
            onClick={() => setMode(value)}>
            {value === 'chat' ? t({ en: 'Chat', zh: '对话' }) : t({ en: 'Tutor', zh: '导师' })}
          </Menu.Item>)}
        </>}
      </Menu.Dropdown>
    </Menu>
    <Modal opened={open} onClose={close} title={t({ en: 'Add from library', zh: '从资料库添加' })}>
      <Stack>
        <TextInput value={search} onChange={(event) => setSearch(event.currentTarget.value)} autoComplete="off"
          leftSection={<SearchIcon size={16} />} label={t({ en: 'Search files', zh: '搜索文件' })} />
        {data.isPending && <Loader size="sm" />}
        {data.error && <Alert color="red">{data.error.message}</Alert>}
        {data.data && !files.length && <Text c="dimmed">{t({ en: 'No files found', zh: '没有匹配的文件' })}</Text>}
        {files.map((file) => <Button key={file.id} variant="subtle" justify="start" fullWidth
          onClick={() => {
            void addLibraryFile({ id: file.id, fileId: file.id, name: file.name, mime: file.mimeType, size: file.size, kind: file.kind });
            close();
          }}>{file.name}</Button>)}
      </Stack>
    </Modal>
  </>;
}

function ShareConversation({ id }: { id: string }) {
  const t = useLanguage();
  const [open, { open: show, close }] = useDisclosure(false);
  const client = useQueryClient();
  const route = `/api/v2/sessions/${encodeURIComponent(id)}/share`;
  const queryKey = ['session-share', id];
  const share = useQuery({
    queryKey,
    queryFn: ({ signal }) => api<{ token?: string | null; visibility: string }>(route, { signal }),
    enabled: open,
  });
  const change = useMutation({
    mutationFn: async (add: boolean) => {
      if (add) await api(route, { method: 'POST', body: JSON.stringify({ visibility: 'unlisted' }) });
      else await api(route, { method: 'DELETE' });
    },
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const token = share.data?.token;
  return <>
    <ActionIcon onClick={show} size={40} variant="subtle" color="gray" aria-label={t({ en: 'Share', zh: '分享' })}><ShareIcon size={18} /></ActionIcon>
    <Modal opened={open} onClose={close} title={t({ en: 'Share conversation', zh: '分享对话' })}>
      <Stack>
        {share.isPending && <Loader size="sm" />}
        {(share.error || change.error) && <Alert color="red">{share.error?.message ?? change.error?.message}</Alert>}
        {token && <Anchor href={`/a/${encodeURIComponent(token)}`} target="_blank" rel="noopener noreferrer">
          {t({ en: 'Open share link', zh: '打开分享链接' })}
        </Anchor>}
        {share.data && <Button color={token ? 'red' : undefined} variant={token ? 'light' : 'filled'}
          loading={change.isPending} onClick={() => change.mutate(!token)}>
          {token ? t({ en: 'Revoke link', zh: '撤销链接' }) : t({ en: 'Create link', zh: '创建链接' })}
        </Button>}
      </Stack>
    </Modal>
  </>;
}
