import { AssistantRuntimeProvider, AuiIf, ComposerPrimitive, ThreadPrimitive, useAui } from '@assistant-ui/react';
import {
  ActionIcon, Alert, Anchor, Button, Center, Drawer, Group, Loader, Modal,
  Menu, Radio, Stack, Text, TextInput, Textarea, Title,
} from '@mantine/core';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { SettingsSlider } from '@openai/apps-sdk-ui/components/Icon';
import { Camera, Ellipsis, Image, Telescope } from 'lucide-react';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { motion } from '../../lib/theme';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { useAccount } from '../auth/session';
import type { SessionDetail, StoredAttachment } from './messages';
import type { FilesResponse } from '../library/types';
import { ModelSelector, useChatOptions, useModels } from './models';
import { ScrollToBottom, Transcript, composerAttachments } from './Transcript';
import { DictationButton, setComposerText } from './Dictation';
import { ResearchPanel, SlashMenu, TemplatesManager, type PromptTemplate } from './composerTools';
import { learningModes, useConversation } from './useConversation';
import {
  CheckIcon, ChevronDownIcon, FileTextIcon, GlobeIcon, PaperclipIcon, PlusIcon, ProjectsIcon, SearchIcon, SendIcon, ShareIcon, StopIcon, XmarkIcon,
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
    session={session.data} userId={account.data.id} userName={account.data.displayName?.split(/\s+/)[0] || undefined}
    projectId={session.data?.projectId ?? search.get('project') ?? undefined}
    initialPrompt={initialPrompt} />;
}

function HomeTitle({ name }: { name?: string }) {
  const t = useLanguage();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const greeting = mobile
    ? t({ en: 'What’s on your mind?', zh: '你好' })
    : name
      ? t({ en: `What would you like to learn, ${name}?`, zh: `今天想学些什么，${name}？` })
      : t({ en: 'What would you like to learn?', zh: '今天想学些什么？' });
  return <div className={styles.homeGreeting}>
    <Title order={1} className={styles.homeTitle}>{greeting}</Title>
    {mobile && <p className={styles.homeSubtitle}>{t({ en: 'How can I help?', zh: '我能帮你做些什么？' })}</p>}
  </div>;
}

function ThreadHeader({ session, findOpen, onFind, setFindButton }: {
  session: SessionDetail;
  findOpen: boolean;
  onFind: () => void;
  setFindButton: (node: HTMLButtonElement | null) => void;
}) {
  const t = useLanguage();
  const mobileHeaderSlot = useOutletContext<WorkspaceOutletContext | undefined>()?.mobileHeaderSlot;
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const compact = mobile && mobileHeaderSlot;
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
    {compact ? (
      <ShareConversation id={session.id} onFind={onFind} setFindButton={setFindButton} />
    ) : (
      <Group gap={4} wrap="nowrap">
        <ActionIcon ref={setFindButton} variant="subtle" color="gray" size="var(--sc-control-small)"
          aria-label={t({ en: 'Find in conversation', zh: '查找对话内容' })}
          aria-expanded={findOpen} onClick={onFind}>
          <SearchIcon size={18} />
        </ActionIcon>
        <ShareConversation id={session.id} />
      </Group>
    )}
  </Header>;
  return compact ? createPortal(content, compact) : content;
}

function Conversation({ session, userId, userName, projectId, initialPrompt }: {
  session?: SessionDetail;
  userId: string;
  userName?: string;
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
            {!session && <HomeTitle name={userName} />}
            <div className={styles.homeDock}>
              {conversation.error && <Alert color="red" role="alert" mb="sm">{conversation.error}</Alert>}
              <TurnNotices conversation={conversation} />
              <QueueBanner queued={conversation.queued} onCancel={conversation.cancelQueued} />
              <ConversationComposer disabled={!model && !pending} canSwitchMode={!session} followUp={Boolean(session)} mode={conversation.mode}
                learningMode={conversation.learningMode} setLearningMode={conversation.setLearningMode} addLibraryFile={conversation.addLibraryFile}
                draftKey={conversation.activeSessionId ?? session?.id ?? 'new'} userId={userId} sessionId={conversation.activeSessionId ?? session?.id} projectId={projectId}
                initialPrompt={pendingInitialPrompt} onInitialPromptConsumed={() => setPendingInitialPrompt(undefined)} />
            </div>
          </div>
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isEmpty}>
          <Transcript viewport={viewport} sessionId={conversation.activeSessionId ?? session?.id}
            storedMessages={conversation.messages}
            variantInfo={conversation.variantInfo} onSwitchVariant={conversation.switchVariant}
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
              draftKey={conversation.activeSessionId ?? session?.id ?? 'new'} userId={userId} sessionId={conversation.activeSessionId ?? session?.id} projectId={projectId}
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

function ConversationComposer({ disabled, canSwitchMode, followUp, mode, learningMode, setLearningMode, addLibraryFile, initialPrompt, onInitialPromptConsumed, draftKey, userId, sessionId, projectId }: {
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
  sessionId?: string;
  projectId?: string;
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
    syncSlashQuery();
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

  /* Slash menu: a lone `/token` at the start of the draft offers prompt
     templates. Picking one replaces the draft with the template body. */
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const directive = useChatOptions((state) => state.directive);
  const setDirective = useChatOptions((state) => state.setDirective);
  const [templatesOpened, templatesDisclosure] = useDisclosure(false);
  const [researchOpened, researchDisclosure] = useDisclosure(false);
  const [researchSeed, setResearchSeed] = useState('');
  const syncSlashQuery = () => {
    const value = root.current?.querySelector('textarea')?.value ?? '';
    const match = /^\/([^\s/]*)$/.exec(value);
    setSlashQuery(match ? match[1]! : null);
  };
  const pickTemplate = (template: PromptTemplate) => {
    setComposerText(root.current, template.body);
    setSlashQuery(null);
    root.current?.querySelector('textarea')?.focus();
  };
  /* Markdown micro-formatting: wrap the current selection (or insert an
     empty marker pair) without leaving the keyboard flow. */
  /* Canvas: a per-conversation scratch document beside the chat. Text
     persists on-device; it can be handed to the composer as context or
     saved into the library as a Markdown file. */
  const [canvasOpened, canvasDisclosure] = useDisclosure(false);
  const [canvasText, setCanvasText] = useState('');
  const [canvasSaved, setCanvasSaved] = useState(false);
  const canvasKey = userId && draftKey ? `socrates-next-canvas:${userId}:${draftKey}` : null;
  const openCanvas = () => {
    if (canvasKey) {
      try { setCanvasText(localStorage.getItem(canvasKey) ?? ''); } catch { setCanvasText(''); }
    }
    canvasDisclosure.open();
  };
  const changeCanvas = (value: string) => {
    setCanvasText(value);
    setCanvasSaved(false);
    if (canvasKey) {
      try { localStorage.setItem(canvasKey, value); } catch { /* best-effort */ }
    }
  };
  const saveCanvasToLibrary = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append('file', new File([canvasText], 'canvas.md', { type: 'text/markdown' }));
      if (sessionId) form.append('sessionId', sessionId);
      return api('/api/v2/files', { method: 'POST', body: form });
    },
    onSuccess: () => setCanvasSaved(true),
  });
  const askAboutCanvas = () => {
    const draft = canvasText.trim();
    if (!draft) return;
    setComposerText(root.current, `${draft}\n\n---\n`);
    canvasDisclosure.close();
    root.current?.querySelector('textarea')?.focus();
  };

  const [hasSelection, setHasSelection] = useState(false);
  const [optionsOpen, options] = useDisclosure(false);
  const wrapSelection = (marker: string) => {
    const textarea = root.current?.querySelector('textarea');
    if (!(textarea instanceof HTMLTextAreaElement)) return;
    const { selectionStart: start, selectionEnd: end, value } = textarea;
    if (start == null || end == null) return;
    const selected = value.slice(start, end) || 'text';
    const next = `${value.slice(0, start)}${marker}${selected}${marker}${value.slice(end)}`;
    setComposerText(root.current, next);
    textarea.focus();
    textarea.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    syncSlashQuery();
  };
  const placeholder = followUp ? t({ en: 'Ask a follow-up', zh: '继续提问' }) : t({ en: 'Ask Socrates', zh: '询问 Socrates' });
  const inputLabel = followUp ? t({ en: 'Follow up', zh: '继续跟进' }) : t({ en: 'Ask anything', zh: '有什么想问的？' });
  return <div className={styles.composeArea}>
    {slashQuery != null && (
      <SlashMenu query={slashQuery} onPick={pickTemplate} onManage={templatesDisclosure.open} />
    )}
    <ComposerPrimitive.Root className={styles.composer} data-composer-root data-options={optionsOpen || mode === 'tutor' || Boolean(directive) || undefined} ref={root} onInput={onComposerInput}>
      <div className={styles.attachmentList}><ComposerPrimitive.Attachments components={composerAttachments} /></div>
      <div className={styles.addControl}>
        <AttachmentMenu addLibraryFile={addLibraryFile} canSwitchMode={canSwitchMode} mode={mode}
          onOpenResearch={() => {
            setResearchSeed(root.current?.querySelector('textarea')?.value.trim() ?? '');
            researchDisclosure.open();
          }}
          onToggleOptions={options.toggle} optionsOpen={optionsOpen}
          onOpenTemplates={templatesDisclosure.open}
          onOpenCanvas={openCanvas} />
      </div>
      <div className={styles.input}>
        <ComposerPrimitive.Input asChild>
          <Textarea variant="unstyled" autosize minRows={1} maxRows={8} placeholder={placeholder} aria-label={inputLabel}
            onSelect={({ currentTarget: field }) => setHasSelection(field.selectionStart !== field.selectionEnd)} />
        </ComposerPrimitive.Input>
      </div>
      <div className={styles.composerOptions}>
        {mode === 'tutor' && <LearningModeChip value={learningMode} onChange={setLearningMode} />}
        {directive && (
          <Button size="compact-sm" variant="light" radius="xl" className={`${styles.composerChip} ${styles.learningChip}`}
            rightSection={<XmarkIcon size={12} aria-hidden />}
            aria-label={t({ en: 'Clear writing mode', zh: '清除写作模式' })}
            onClick={() => setDirective(null)}>
            {t(MODE_PRESETS.find((preset) => directive === t(preset.instruction))?.label ?? { en: 'Mode', zh: '模式' })}
          </Button>
        )}
        {hasSelection && <>
          <SdkButton color="secondary" variant="ghost" size="sm" uniform className={styles.formatButton} aria-label={t({ en: 'Bold', zh: '加粗' })}
            onClick={() => wrapSelection('**')}><Text fw={700} size="sm">B</Text></SdkButton>
          <SdkButton color="secondary" variant="ghost" size="sm" uniform className={styles.formatButton} aria-label={t({ en: 'Italic', zh: '斜体' })}
            onClick={() => wrapSelection('*')}><Text fs="italic" size="sm">I</Text></SdkButton>
          <SdkButton color="secondary" variant="ghost" size="sm" uniform className={styles.formatButton} aria-label={t({ en: 'Code', zh: '代码' })}
            onClick={() => wrapSelection('`')}><Text ff="monospace" size="sm">{'</>'}</Text></SdkButton>
        </>}
        <ReasoningMenu />
        <ModelSelector compact className={`${styles.composerChip} ${styles.modelChip}`} />
      </div>
      <div className={styles.dictationControl}><DictationButton /></div>
      <div className={styles.sendControl}>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <SdkButton color="primary" size="lg" uniform className={styles.sendButton}
              aria-label={t({ en: 'Stop generating', zh: '停止生成' })}><StopIcon size={13} data-no-autosize /></SdkButton>
          </ComposerPrimitive.Cancel>
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send asChild>
            <SdkButton color="primary" size="lg" uniform className={styles.sendButton} onClick={clearDraft}
              aria-label={t({ en: 'Send message', zh: '发送消息' })}><SendIcon size={20} data-no-autosize /></SdkButton>
          </ComposerPrimitive.Send>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
    <Modal opened={templatesOpened} onClose={templatesDisclosure.close}
      title={t({ en: 'Prompt templates', zh: '提示词模板' })} size="lg">
      <TemplatesManager currentUserId={userId} />
    </Modal>
    <Modal opened={researchOpened} onClose={researchDisclosure.close}
      title={t({ en: 'Deep research', zh: '深度调研' })} size="lg">
      <ResearchPanel sessionId={sessionId} projectId={projectId} initialQuery={researchSeed} />
    </Modal>
    <Drawer opened={canvasOpened} onClose={canvasDisclosure.close} position="right" size="lg"
      title={t({ en: 'Canvas', zh: '画布' })}>
      <Stack gap="md">
        <Textarea label={t({ en: 'Draft', zh: '草稿' })} autosize minRows={12} maxRows={22}
          value={canvasText} placeholder={t({ en: 'Write or paste a draft here…', zh: '在这里写作或粘贴草稿…' })}
          onChange={(e) => changeCanvas(e.currentTarget.value)} />
        {saveCanvasToLibrary.error && <Alert color="red">{saveCanvasToLibrary.error.message}</Alert>}
        {canvasSaved && (
          <Text size="sm" c="teal" role="status">{t({ en: 'Saved to your library.', zh: '已存入资料库。' })}</Text>
        )}
        <Group grow>
          <Button variant="light" disabled={!canvasText.trim()} onClick={askAboutCanvas}>
            {t({ en: 'Ask AI about this', zh: '向 AI 提问' })}
          </Button>
          <Button disabled={!canvasText.trim()} loading={saveCanvasToLibrary.isPending}
            onClick={() => saveCanvasToLibrary.mutate()}>
            {t({ en: 'Save to library', zh: '存入资料库' })}
          </Button>
        </Group>
      </Stack>
    </Drawer>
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

const MODE_PRESETS = [
  {
    id: 'write',
    label: { en: 'Write', zh: '写作' },
    sub: { en: 'Draft a polished document', zh: '起草润色文档' },
    instruction: {
      en: 'Write the response as a polished, self-contained document with clear headings. Prefer prose over bullet lists unless the content is genuinely list-shaped.',
      zh: '请以结构清晰的标题写成一篇完整润色的文档，散文优先，不要把所有内容都拆成列表。',
    },
  },
  {
    id: 'explore',
    label: { en: 'Explore', zh: '探索' },
    sub: { en: 'Survey broadly before going deep', zh: '先全面survey再深入' },
    instruction: {
      en: 'Explore this topic broadly first: map the main schools, key terms and open questions, then go deep on the most important thread and note what remains uncertain.',
      zh: '先广度探索这个主题：梳理主要流派、关键概念与未决问题，再深入最重要的线索，并指出仍不确定的部分。',
    },
  },
  {
    id: 'analyze',
    label: { en: 'Analyze', zh: '分析' },
    sub: { en: 'Step-by-step reasoning', zh: '分步骤推理' },
    instruction: {
      en: 'Analyze this step by step: state the givens, break the problem into parts, work through each part explicitly, then give the conclusion and how you would check it.',
      zh: '分步骤分析：先列已知条件，把问题拆解，逐项明确推理，最后给出结论与验证方法。',
    },
  },
  {
    id: 'study',
    label: { en: 'Study outline', zh: '学习提纲' },
    sub: { en: 'A structured study outline', zh: '结构化学习提纲' },
    instruction: {
      en: 'Turn this into a study outline: prerequisites first, concepts in dependency order, with the key formulas/definitions and one practice question per section.',
      zh: '整理成学习提纲：前置知识优先，概念按依赖顺序排列，列出关键公式/定义，每节配一道练习题。',
    },
  },
] as const;

function AttachmentMenu({ addLibraryFile, canSwitchMode, mode, onOpenResearch, onOpenTemplates, onOpenCanvas, onToggleOptions, optionsOpen }: {
  addLibraryFile: (file: StoredAttachment) => Promise<void>;
  canSwitchMode: boolean;
  mode: 'chat' | 'tutor';
  onOpenResearch: () => void;
  onOpenTemplates: () => void;
  onOpenCanvas: () => void;
  onToggleOptions: () => void;
  optionsOpen: boolean;
}) {
  const setMode = useChatOptions((state) => state.setMode);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const webSearch = useChatOptions((state) => state.webSearch);
  const setWebSearch = useChatOptions((state) => state.setWebSearch);
  const directive = useChatOptions((state) => state.directive);
  const setDirective = useChatOptions((state) => state.setDirective);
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
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const aui = useAui();
  const toolsTrigger = useRef<HTMLButtonElement>(null);
  const [mobileMenuOffset, setMobileMenuOffset] = useState(8);
  const images = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [attachmentError, setAttachmentError] = useState(false);
  const addImages = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    setAttachmentError(false);
    const results = await Promise.allSettled(selected.map((file) => aui.composer().addAttachment(file)));
    setAttachmentError(results.some(({ status }) => status === 'rejected'));
  };
  return <>
    <input type="file" ref={images} hidden accept="image/*" multiple onChange={(event) => void addImages(event)} />
    <input type="file" ref={camera} hidden accept="image/*" capture="environment" onChange={(event) => void addImages(event)} />
    {attachmentError && <span role="alert" className={styles.attachmentError}>
      {t({ en: 'Could not attach an image.', zh: '无法添加图片。' })}
    </span>}
    <Menu position="top-start"
      offset={mobile ? { mainAxis: mobileMenuOffset, crossAxis: -8 } : 8}
      transitionProps={mobile ? {
        transition: 'fade', duration: motion.overlay,
        timingFunction: 'var(--sc-ease-out)',
      } : undefined}
      onOpen={() => {
        const trigger = toolsTrigger.current;
        const composer = trigger?.closest('[data-composer-root]');
        if (mobile && trigger && composer) {
          setMobileMenuOffset(trigger.getBoundingClientRect().top - composer.getBoundingClientRect().top + 8);
        }
      }}
      middlewares={mobile ? {
        flip: false,
        shift: { padding: 16 },
        size: {
          padding: { top: 52, bottom: 12 },
          apply: ({ availableHeight, elements }) => {
            elements.floating.style.setProperty('--tool-menu-available', `${Math.max(0, availableHeight)}px`);
          },
        },
      } : { shift: { padding: 16 } }}
      width={mobile ? 'calc(100vw - 2 * var(--sc-view-gutter))' : 400}
      classNames={{ dropdown: styles.composerMenu }}>
      <Menu.Target><SdkButton ref={toolsTrigger} color="secondary" variant="ghost" size="lg" uniform className={styles.composerIconButton} aria-label={t({ en: 'Tools and attachments', zh: '工具与附件' })}>
        <PlusIcon size={20} />
      </SdkButton></Menu.Target>
      <Menu.Dropdown>
        {mobile && <Menu.Item leftSection={<Image size={19} />} onClick={() => images.current?.click()}>
          {t({ en: 'Photos', zh: '照片' })}
        </Menu.Item>}
        <ComposerPrimitive.AddAttachment asChild><Menu.Item leftSection={<PaperclipIcon size={20} />}>
          {mobile ? t({ en: 'Files', zh: '文件' }) : t({ en: 'Add photos and files', zh: '添加照片和文件' })}
        </Menu.Item></ComposerPrimitive.AddAttachment>
        <Menu.Item onClick={show} leftSection={<FileTextIcon size={20} />}>
          <span className={styles.menuRow}>
            <span className={styles.menuRowTitle}>{t({ en: 'Add from library', zh: '从资料库添加' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Browse saved files', zh: '查找已保存的文件' })}</span>
          </span>
        </Menu.Item>
        {mobile && mode === 'chat' && !directive && <Menu.Item leftSection={<SettingsSlider width={20} height={20} aria-hidden />}
          onClick={onToggleOptions}>
          {optionsOpen ? t({ en: 'Hide reply options', zh: '隐藏回复选项' })
            : t({ en: 'Model and reasoning', zh: '模型与推理' })}
        </Menu.Item>}
        <Menu.CheckboxItem checked={webSearch} onChange={setWebSearch}>
          <span className={styles.menuRow}>
            <GlobeIcon size={20} className={styles.menuAccentGlyph} />
            <span className={styles.menuRowTitle}>{t({ en: 'Web search', zh: '联网搜索' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Find recent information', zh: '查找最新信息' })}</span>
          </span>
        </Menu.CheckboxItem>
        <Menu.Item component={Link} to="/projects" leftSection={<ProjectsIcon size={20} />}>
          {t({ en: 'Chat in a project', zh: '在项目中聊天' })}
        </Menu.Item>
        <Menu.Item leftSection={<Telescope size={20} className={styles.menuAccentGlyph} />} onClick={onOpenResearch}>
          <span className={styles.menuRow}>
            <span className={styles.menuRowTitle}>{t({ en: 'Deep Research', zh: '深度调研' })}</span>
            <span className={styles.menuRowSub}>{t({ en: 'Build a sourced report', zh: '生成附来源的报告' })}</span>
          </span>
        </Menu.Item>
        {mobile && <Menu.Item leftSection={<Camera size={19} />} onClick={() => camera.current?.click()}>
          {t({ en: 'Camera', zh: '相机' })}
        </Menu.Item>}
        <Menu.Sub position={mobile ? 'top-start' : 'right-end'} floatingStrategy={mobile ? 'fixed' : 'absolute'}
          offset={4} width={mobile ? 235 : 220}>
          <Menu.Sub.Target>
            <Menu.Sub.Item leftSection={<Ellipsis size={19} />}>{t({ en: 'More tools', zh: '更多工具' })}</Menu.Sub.Item>
          </Menu.Sub.Target>
          <Menu.Sub.Dropdown className={styles.composerSubMenu}>
            <Menu.Item leftSection={<PlusIcon size={18} />} onClick={onOpenTemplates}>
              {t({ en: 'Prompt templates', zh: '提示词模板' })}
            </Menu.Item>
            <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={onOpenCanvas}>
              {t({ en: 'Canvas', zh: '画布' })}
            </Menu.Item>
            <Menu.Label>{t({ en: 'Writing mode', zh: '写作模式' })}</Menu.Label>
            {MODE_PRESETS.map((preset) => {
              const instruction = t(preset.instruction);
              return <Menu.CheckboxItem key={preset.id} checked={directive === instruction}
                onChange={(checked) => setDirective(checked ? instruction : null)}>{t(preset.label)}</Menu.CheckboxItem>;
            })}
            <Menu.Divider />
            <Menu.Label>{t({ en: 'Response speed', zh: '响应速度' })}</Menu.Label>
            <Menu.RadioGroup value={speed} onChange={(value) => setSpeed(value === 'fast' ? 'fast' : 'standard')}>
              <Menu.RadioItem value="standard">{t({ en: 'Standard', zh: '标准' })}</Menu.RadioItem>
              <Menu.RadioItem value="fast">{t({ en: 'Fast', zh: '快速' })}</Menu.RadioItem>
            </Menu.RadioGroup>
            {canSwitchMode && !mobile && (
              <>
                <Menu.Divider />
                <Menu.Label>{t({ en: 'Conversation mode', zh: '对话模式' })}</Menu.Label>
                <Menu.RadioGroup value={mode} onChange={(value) => setMode(value === 'tutor' ? 'tutor' : 'chat')}>
                  <Menu.RadioItem value="chat">{t({ en: 'Chat', zh: '对话' })}</Menu.RadioItem>
                  <Menu.RadioItem value="tutor">{t({ en: 'Tutor', zh: '导师' })}</Menu.RadioItem>
                </Menu.RadioGroup>
              </>
            )}
          </Menu.Sub.Dropdown>
        </Menu.Sub>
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

type ShareVisibility = 'unlisted' | 'private';

function ShareConversation({ id, onFind, setFindButton }: {
  id: string;
  onFind?: () => void;
  setFindButton?: (node: HTMLButtonElement | null) => void;
}) {
  const t = useLanguage();
  const [open, { open: show, close }] = useDisclosure(false);
  const [visibility, setVisibility] = useState<ShareVisibility>('unlisted');
  const { copy, status } = useCopyFeedback();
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
      if (add) {
        return api<{ token: string; visibility: string }>(route, { method: 'POST', body: JSON.stringify({ visibility }) });
      }
      await api(route, { method: 'DELETE' });
      return { token: null, visibility: 'private' };
    },
    onSuccess: (record) => client.setQueryData(queryKey, record),
  });
  const title = t({ en: 'Share conversation', zh: '分享对话' });
  const token = share.data?.token;
  const href = token ? `/a/${encodeURIComponent(token)}` : null;
  return <>
    {onFind ? (
      <Menu position="bottom-end">
        <Menu.Target>
          <ActionIcon ref={setFindButton} variant="subtle" color="gray" size="var(--sc-control-touch)"
            aria-label={t({ en: 'More conversation actions', zh: '更多对话操作' })}>
            <Ellipsis size={20} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<SearchIcon size={18} />} onClick={onFind}>
            {t({ en: 'Find in conversation', zh: '查找对话内容' })}
          </Menu.Item>
          <Menu.Item leftSection={<ShareIcon size={18} />} onClick={show}>{title}</Menu.Item>
        </Menu.Dropdown>
      </Menu>
    ) : (
      <Button onClick={show} size="compact-sm" variant="subtle" color="gray"
        className={styles.shareTrigger} leftSection={<ShareIcon size={16} />}
        aria-label={t({ en: 'Share this conversation', zh: '分享此对话' })}>
        {t({ en: 'Share', zh: '分享' })}
      </Button>
    )}
    <Modal opened={open} onClose={close} title={title} aria-label={title} size={400} padding={24}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}>
      <Stack gap="md">
        {share.isPending && <Loader size="sm" />}
        {(share.error || change.error) && <Alert color="red">{share.error?.message ?? change.error?.message}</Alert>}
        {href ? <>
          <Text size="sm">{share.data?.visibility === 'private'
            ? t({ en: 'Only you can use this link.', zh: '只有你可以使用这个链接。' })
            : t({ en: 'Anyone with the link can view this conversation.', zh: '任何拥有链接的人都可以查看此对话。' })}</Text>
          <Anchor href={href} target="_blank" rel="noopener noreferrer">
            {t({ en: 'Open share link', zh: '打开分享链接' })}
          </Anchor>
          <Group justify="space-between" className={styles.shareActions}>
            <Button color="red" variant="subtle" size="compact-sm" loading={change.isPending}
              onClick={() => change.mutate(false)}>{t({ en: 'Revoke link', zh: '撤销链接' })}</Button>
            <Button size="compact-sm" onClick={() => void copy(new URL(href, window.location.href).href)}>
              {status === 'copied' ? t({ en: 'Copied', zh: '已复制' })
                : status === 'failed' ? t({ en: 'Copy failed', zh: '复制失败' })
                  : t({ en: 'Copy link', zh: '复制链接' })}
            </Button>
          </Group>
        </> : share.data && <>
          <Radio.Group className={styles.shareVisibility} label={t({ en: 'Link access', zh: '链接访问权限' })} value={visibility}
            onChange={(value) => setVisibility(value === 'private' ? 'private' : 'unlisted')}>
            <Stack gap="lg" mt="sm">
              <Radio size="xs" value="unlisted" label={t({ en: 'Anyone with the link', zh: '任何拥有链接的人' })}
                description={t({ en: 'No sign-in required. Anyone who has the link can view this conversation.',
                  zh: '无需登录。任何拥有链接的人都可以查看此对话。' })} />
              <Radio size="xs" value="private" label={t({ en: 'Only you', zh: '仅自己' })}
                description={t({ en: 'Sign in to your account to view this conversation through the link.',
                  zh: '仍可通过链接打开此对话，但需要先登录你的账户。' })} />
            </Stack>
          </Radio.Group>
          <Group justify="flex-end" mt="xs" className={styles.shareActions}>
            <Button size="compact-sm" loading={change.isPending} onClick={() => change.mutate(true)}>
              {t({ en: 'Create share link', zh: '创建分享链接' })}
            </Button>
          </Group>
        </>}
      </Stack>
    </Modal>
  </>;
}
