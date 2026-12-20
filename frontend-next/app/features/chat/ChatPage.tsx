import {
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  ThreadPrimitive,
  useAui,
  useAuiEvent,
  useAuiState,
} from '@assistant-ui/react';
import {
  Alert,
  Anchor,
  Button,
  Center,
  Drawer,
  Group,
  Modal,
  Menu,
  Radio,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { Collapsible } from 'radix-ui';
import { useDisclosure, useHotkeys, useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type Ref,
} from 'react';
import { PdfQuoteContext } from './pdfQuote';
import { createPortal } from 'react-dom';
import {
  Link,
  Navigate,
  useLocation,
  useMatch,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from 'react-router';
import { api } from '../../lib/api';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { Skeleton } from '../../ui/Skeleton';
import { toast } from '../../ui/toast';
import { shouldReduceMotion, useMotionSuppressed } from '../../lib/motionPreference';
import { motion } from '../../lib/theme';
import { HistoryReveal, HistorySkeleton } from './HistoryReveal';
import { IconButton } from '../../ui/IconButton';
import { BrandLoading } from '../../ui/BrandMark';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { useAccount } from '../auth/session';
import { makeExamContext, type ExamContext } from '../exam/examContext';
import { writingInstruction } from './writing';
import {
  isVisibleMessage,
  messageId,
  textOf,
  type SessionDetail,
  type StoredAttachment,
} from './messages';
import { AttachmentLibraryPicker } from './AttachmentLibraryPicker';
import {
  ChatModeSwitch,
  ComposerModelControls,
  ModelLookupNotice,
  useChatOptions,
  useModels,
} from './models';
import { ScrollToBottom, Transcript } from './Transcript';
import { ComposerAttachmentList } from './ComposerAttachmentList';
import { DraftAttachmentRecovery } from './DraftAttachmentRecovery';
import { ConversationFileDock, ConversationOutputsMenu } from './ConversationFileDock';
import { conversationOutputs, type ConversationFile } from './conversationFiles';
import { DictationButton, setComposerText } from './Dictation';
import { composerPromptInsertion } from './composerPrompt';
import { TemplatesManager, useSlashTemplates } from './composerTools';
import { ResearchTimeline } from './ResearchExperience';
import { isResearchDirective, RESEARCH_MODE } from './researchMode';
import { ConnectorIcon, ComposerConnectors } from './ComposerConnectors';
import { learningModes, useConversation, type QueuedPrompt } from './useConversation';
import { useIncognito } from './incognito';
import { conversationQuery } from './sessionQueries';
import { ShareConversationContext, type MessageActionHandlers } from './sessionContext';
import {
  CopyIcon,
  ExternalLinkIcon,
  TrashIcon,
  MoreActionsIcon,
  BranchIcon,
  BulbIcon,
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  DiagramIcon,
  ExamsIcon,
  FileTextIcon,
  ImageIcon,
  IncognitoIcon,
  LearningIcon,
  LinkIcon,
  ListIcon,
  MemoryIcon,
  MoreAppsIcon,
  NewChatIcon,
  NotebookIcon,
  PaperclipIcon,
  PencilIcon,
  PhotosIcon,
  PluginsIcon,
  PlusIcon,
  ProjectsIcon,
  ReloadIcon,
  ResearchIcon,
  SearchIcon,
  SendIcon,
  ShareIcon,
  SlidersIcon,
  StackIcon,
  StopIcon,
  TextIcon,
  WorkspaceIcon,
  XmarkIcon,
} from '../../ui/icons';
import styles from './chat.module.css';
import composerUi from './composerUi.module.css';

function hasVisibleModal() {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
    (dialog) => dialog.getClientRects().length > 0,
  );
}

const Workbench = lazy(() => import('./Workbench'));
const RichBlock = lazy(() => import('./RichBlock'));

/* The transcript lazily imports the Markdown pipeline (plus KaTeX) on the
   first message render. Kicking off that fetch with the route chunk lets it
   overlap the session/config requests instead of chaining after them, so a
   conversation rarely paints raw markdown source and then re-typesets it. */
void import('./Markdown');

export default function ChatPage() {
  const chatId = useMatch('/chat/:chatId')?.params.chatId;
  const [search] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as {
    composePrompt?: unknown;
    composeSend?: unknown;
    adoptedFrom?: unknown;
    newDraft?: boolean;
    redoMistakeId?: unknown;
  } | null;
  const initialPrompt =
    typeof routeState?.composePrompt === 'string' ? routeState.composePrompt : undefined;
  const initialAutoSend = routeState?.composeSend === true;
  const redoMistakeId =
    typeof routeState?.redoMistakeId === 'string' ? routeState.redoMistakeId : undefined;
  const adoptedFrom =
    typeof routeState?.adoptedFrom === 'string' ? routeState.adoptedFrom : undefined;
  const account = useAccount();
  const t = useLanguage();
  /* Toggling incognito re-keys the conversation: both directions reset to a
     fresh ephemeral (or fresh standard) draft, never carrying content across. */
  const incognito = useIncognito((state) => state.on);
  const [draftGen, setDraftGen] = useState(0);
  const draftRoute = routeState?.newDraft ? location.key : location.pathname;
  const [prevPath, setPrevPath] = useState(draftRoute);
  if (prevPath !== draftRoute) {
    setPrevPath(draftRoute);
    if (!chatId) setDraftGen((generation) => generation + 1);
  }
  const session = useQuery({
    ...conversationQuery(account.data?.id ?? '', chatId ?? ''),
    enabled: Boolean(chatId && account.data),
  });

  useEffect(() => {
    if (!initialPrompt) return;
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [initialPrompt, location.pathname, location.search, navigate]);

  if (!account.data) {
    return (
      <div className={styles.guestHome}>
        <HomeTitle />
        <Button
          component={Link}
          to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`}
          radius="xl"
        >
          {t({ en: 'Sign in to start', zh: '登录以开始' })}
        </Button>
      </div>
    );
  }
  if (chatId && session.isPending) return <HistorySkeleton />;
  if (session.error)
    return (
      <Center h="100%" p="md">
        <Alert color="red">{session.error.message}</Alert>
      </Center>
    );
  const draftKey = `${search.get('project') ?? 'new'}#${draftGen}`;
  const baseKey = `${account.data.id}:${chatId ?? draftKey}:${incognito ? 'incognito' : 'standard'}`;
  const conversationKey = chatId && adoptedFrom && !incognito ? adoptedFrom : baseKey;
  return (
    <Conversation
      key={conversationKey}
      conversationKey={conversationKey}
      session={incognito ? undefined : session.data}
      userId={account.data.id}
      projectId={
        incognito ? undefined : (session.data?.projectId ?? search.get('project') ?? undefined)
      }
      initialPrompt={initialPrompt}
      initialAutoSend={initialAutoSend}
      redoMistakeId={redoMistakeId}
    />
  );
}

// Remember the transition on the mounted node. Clearing the temporary root
// marker must not restart its CSS entrance once the snapshot disappears.
function markModeEntrance(node: HTMLElement | null) {
  if (node && document.documentElement.dataset.chatMotion) node.dataset.modeEntrance = 'true';
}

function HomeTitle({ incognito = false }: Readonly<{ incognito?: boolean }>) {
  const t = useLanguage();
  const chat = useChatOptions((state) => state.mode === 'chat');
  const greeting = chat
    ? incognito
      ? t({ en: 'How can I help?', zh: '今天想聊点什么？' })
      : t({ en: 'Ready when you are.', zh: '随时可以开始。' })
    : t({ en: 'What would you like to learn?', zh: '今天想学些什么？' });
  return (
    <div className={styles.homeGreeting}>
      <Title key={greeting} ref={markModeEntrance} order={1} className={styles.homeTitle}>
        {greeting}
      </Title>
    </div>
  );
}

function ThreadHeader({
  workspaceOpen,
  workspaceTriggerRef,
  onWorkspace,
  session,
  modeLocked,
  findOpen,
  onFind,
  setFindButton,
  outputFiles,
  onPreview,
}: Readonly<{
  session?: SessionDetail;
  workspaceOpen: boolean;
  workspaceTriggerRef: Ref<HTMLButtonElement>;
  onWorkspace: () => void;
  modeLocked: boolean;
  findOpen: boolean;
  onFind: () => void;
  setFindButton: (node: HTMLButtonElement | null) => void;
  outputFiles: readonly ConversationFile[];
  onPreview: (file: ConversationFile, origin?: HTMLElement) => void;
}>) {
  const t = useLanguage();
  const navigate = useNavigate();
  const incognito = useIncognito((state) => state.on);
  const showShare = useContext(ShareConversationContext);
  const { mobileHeaderSlot } = useOutletContext<WorkspaceOutletContext | undefined>() ?? {};
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const title = session?.title || session?.topic || t({ en: 'Conversation', zh: '对话' });
  const titleOptionsLabel = t({
    en: `Conversation options: ${title}`,
    zh: `对话选项：${title}`,
  });
  const findLabel = t({ en: 'Find in conversation', zh: '查找对话内容' });
  const newChatLabel = t({ en: 'New chat', zh: '新对话' });
  const shareLabel = t({ en: 'Share this conversation', zh: '分享此对话' });
  const workspaceLabel = workspaceOpen
    ? t({ en: 'Close workspace', zh: '关闭工作区' })
    : t({ en: 'Open workspace', zh: '展开工作区' });
  const incognitoLabel = t({ en: 'Incognito chat', zh: '隐秘聊天' });
  const workspaceButton = (
    <IconButton
      ref={mobile ? undefined : workspaceTriggerRef}
      className={styles.workspaceTrigger}
      aria-label={workspaceLabel}
      title={workspaceLabel}
      aria-expanded={workspaceOpen}
      onClick={onWorkspace}
    >
      <WorkspaceIcon size={20} />
    </IconButton>
  );
  const findButton = (
    <IconButton
      ref={setFindButton}
      aria-label={findLabel}
      title={findLabel}
      aria-expanded={findOpen}
      onClick={onFind}
    >
      <SearchIcon size={20} />
    </IconButton>
  );
  const parentId = session?.branchedFrom?.sessionId;
  const parentPath = parentId && `/chat/${encodeURIComponent(parentId)}`;
  const parentLabel = t({ en: 'Original conversation', zh: '原始对话' });
  const outputsButton = <ConversationOutputsMenu files={outputFiles} onPreview={onPreview} />;
  if (mobile) {
    if (!mobileHeaderSlot) return null;
    if (!modeLocked)
      return createPortal(
        <>
          <ChatModeSwitch className={styles.homeMode} />
          <IconButton
            aria-label={incognitoLabel}
            title={incognitoLabel}
            aria-pressed={incognito}
            onClick={() => useIncognito.getState().setIncognito(!incognito)}
          >
            <IncognitoIcon size={18} />
          </IconButton>
          {/* The tools menu opens the workspace on phones. Keep its close action here. */}
          {workspaceOpen && workspaceButton}
          {outputsButton}
        </>,
        mobileHeaderSlot,
      );
    return createPortal(
      <>
        <Title order={1} className={styles.mobileThreadTitle}>
          {title}
        </Title>
        <div className={styles.mobileThreadBar} data-thread-actions>
          <Menu position="bottom-end" width={244} returnFocus={!findOpen}>
            <Menu.Target>
              <button
                type="button"
                ref={setFindButton}
                className={styles.mobileThreadTitleButton}
                aria-label={t({ en: 'Conversation options', zh: '对话选项' })}
              >
                <span className={styles.mobileThreadTitleText}>{title}</span>
                <ChevronDownIcon size={16} aria-hidden />
              </button>
            </Menu.Target>
            <Menu.Dropdown className={styles.messageActionMenu} data-conversation-menu>
              <Menu.Label className={styles.threadMenuTitle}>
                <Text size="sm" lineClamp={2}>
                  {title}
                </Text>
              </Menu.Label>
              <Menu.Item
                leftSection={<NewChatIcon size={16} />}
                onClick={() => navigate('/', { state: { newDraft: true } })}
              >
                {newChatLabel}
              </Menu.Item>
              {parentPath && (
                <Menu.Item component={Link} to={parentPath} leftSection={<BranchIcon size={16} />}>
                  {parentLabel}
                </Menu.Item>
              )}
              <Menu.Item leftSection={<SearchIcon size={16} />} onClick={onFind}>
                {findLabel}
              </Menu.Item>
              {showShare && (
                <Menu.Item leftSection={<ShareIcon size={16} />} onClick={showShare}>
                  {shareLabel}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
          <span className={styles.mobileThreadTrail}>
            {showShare && (
              <IconButton
                className={styles.threadShare}
                aria-label={shareLabel}
                title={shareLabel}
                onClick={showShare}
              >
                <ShareIcon size={20} />
              </IconButton>
            )}
            {outputsButton}
          </span>
        </div>
      </>,
      mobileHeaderSlot,
    );
  }
  return (
    <header className={styles.threadHeader} data-chat-header>
      {!session && (
        <Group gap={6} wrap="nowrap" className={styles.threadActions}>
          <IconButton
            aria-label={incognitoLabel}
            title={incognitoLabel}
            aria-pressed={incognito}
            onClick={() => useIncognito.getState().setIncognito(!incognito)}
          >
            <IncognitoIcon size={20} />
          </IconButton>
          {workspaceButton}
          {outputsButton}
        </Group>
      )}
      {session && (
        <>
          <Title order={1} className={styles.threadTitle}>
            <Menu position="bottom-start" returnFocus={!findOpen}>
              <Menu.Target>
                <button
                  type="button"
                  className={styles.threadTitleButton}
                  aria-label={titleOptionsLabel}
                >
                  <span className={styles.threadTitleText}>
                    <Suspense
                      fallback={<Skeleton data-typesetting className={styles.proseSkeleton} />}
                    >
                      <RichBlock inline text={title} />
                    </Suspense>
                  </span>
                  <ChevronDownIcon size={16} aria-hidden />
                </button>
              </Menu.Target>
              <Menu.Dropdown className={styles.messageActionMenu} data-conversation-menu>
                <Menu.Item
                  leftSection={<NewChatIcon size={16} />}
                  onClick={() => navigate('/', { state: { newDraft: true } })}
                >
                  {newChatLabel}
                </Menu.Item>
                {parentPath && (
                  <Menu.Item
                    component={Link}
                    to={parentPath}
                    leftSection={<BranchIcon size={16} />}
                  >
                    {parentLabel}
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Title>
          <Group gap={4} wrap="nowrap" className={styles.threadActions}>
            {workspaceButton}
            {findButton}
            {showShare && (
              <IconButton
                className={styles.threadShare}
                aria-label={shareLabel}
                title={shareLabel}
                onClick={showShare}
              >
                <ShareIcon size={20} />
              </IconButton>
            )}
            {outputsButton}
          </Group>
        </>
      )}
    </header>
  );
}

function Conversation({
  session,
  userId,
  projectId,
  initialPrompt,
  initialAutoSend = false,
  conversationKey,
  redoMistakeId,
}: Readonly<{
  session?: SessionDetail;
  userId: string;
  projectId?: string;
  initialPrompt?: string;
  initialAutoSend?: boolean;
  conversationKey: string;
  redoMistakeId?: string;
}>) {
  const { model, pending, loadFailure } = useModels();
  const conversation = useConversation({
    session,
    userId,
    model,
    projectId,
    conversationKey,
    redoMistakeId,
  });
  if (session?.kind === 'exam')
    return <Navigate to={`/exam/${encodeURIComponent(session.id)}`} replace />;
  return (
    <AssistantRuntimeProvider runtime={conversation.runtime}>
      <ConversationBody
        session={session}
        userId={userId}
        projectId={projectId}
        initialPrompt={initialPrompt}
        initialAutoSend={initialAutoSend}
        conversation={conversation}
        noModel={!model && !pending}
        modelLoadFailure={!model ? loadFailure : null}
      />
    </AssistantRuntimeProvider>
  );
}

function ConversationBody({
  session,
  userId,
  projectId,
  initialPrompt,
  initialAutoSend = false,
  conversation,
  noModel,
  modelLoadFailure,
}: Readonly<{
  session?: SessionDetail;
  userId: string;
  projectId?: string;
  initialPrompt?: string;
  initialAutoSend?: boolean;
  conversation: ReturnType<typeof useConversation>;
  noModel: boolean;
  modelLoadFailure: ReturnType<typeof useModels>['loadFailure'];
}>) {
  const incognito = useIncognito((state) => state.on);
  const viewport = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const pdfAui = useAui();
  const t = useLanguage();
  const addPdfQuote = useCallback(({ title, page, text }: {
    title: string; page: number; text: string;
  }) => {
    const composer = pdfAui.composer;
    const draft = composer.getState().text;
    const file = title.replace(/\s+/g, ' ').trim();
    const label = t({ en: `PDF excerpt: ${file} · page ${page}`, zh: `PDF 引文：${file} · 第 ${page} 页` });
    const quote = `${label}\n${text.split(/\r?\n/).map((line) => `> ${line}`).join('\n')}`;
    const next = composerPromptInsertion(draft, quote);
    if (next !== draft) composer.setText(next);
    dock.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [pdfAui, t]);
  const homeDockTop = useRef<number | null>(null);
  const isEmpty = useAuiState((state) => state.thread.isEmpty);
  const sessionId = conversation.activeSessionId ?? session?.id;
  const home = isEmpty && !sessionId;
  const draftKey =
    session?.id ?? conversation.activeSessionId ?? (projectId ? `project:${projectId}` : 'new');
  const findButtonRef = useRef<HTMLButtonElement | null>(null);
  const findReturnFocus = useRef<HTMLElement | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [shareOpen, { open: showShare, close: closeShare }] = useDisclosure(false);
  const shareId = !incognito ? session?.id : undefined;
  const [pendingInitialPrompt, setPendingInitialPrompt] = useState<{
    text: string;
    autoSend: boolean;
  }>();
  useEffect(() => {
    if (initialPrompt) setPendingInitialPrompt({ text: initialPrompt, autoSend: initialAutoSend });
  }, [initialPrompt, initialAutoSend]);
  const consumeInitialPrompt = useCallback(() => setPendingInitialPrompt(undefined), []);
  /* Edit-and-recall: a queued follow-up returns to the composer with its
     text, attachments and connector picks instead of being sent blindly. */
  const recallQueued = (item: QueuedPrompt) => {
    conversation.removeQueued(item.id);
    useChatOptions.getState().setDirective(item.directive);
    const root = dock.current?.querySelector('[data-composer-root]') ?? null;
    setComposerText(root, item.text);
    for (const file of item.attachments) void conversation.addLibraryFile(file);
    if (item.connectors.length) conversation.mergeConnectors(item.connectors);
    root?.querySelector('textarea')?.focus();
  };
  /* Message-level actions: branch/re-explain fork a durable session, so they
     stay off in incognito where no session row exists to fork from. */
  const { deleteMessage, branchAt, saveFeedback } = conversation;
  const messageActions = useMemo<MessageActionHandlers>(
    () => ({
      remove: (id) => void deleteMessage(id),
      ...(incognito
        ? {}
        : {
            saveFeedback,
            branch: (id) => void branchAt(id),
            reExplain: (id) => void branchAt(id, { reExplain: true }),
          }),
    }),
    [deleteMessage, branchAt, incognito, saveFeedback],
  );
  /* Canvas: a per-conversation scratch document beside the chat. On desktop
     it docks as a side panel that pushes the transcript; on phones it stays
     a full-screen sheet. Text persists on-device; it can be handed to the
     composer as context or saved into the library as a Markdown file. */
  const [workspaceOpen, workspace] = useDisclosure(false);
  const workspaceTrigger = useRef<HTMLButtonElement | null>(null);
  const [canvasOpened, canvasDisclosure] = useDisclosure(false);
  const [previewFile, setPreviewFile] = useState<ConversationFile | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const previewOrigin = useRef<HTMLElement | null>(null);
  const canDockPreview = useMediaQuery('(min-width: 64em)');
  const previewDocked = Boolean(canDockPreview && previewFile);
  const previewTakesWidth = previewDocked && previewExpanded;
  const outputs = useMemo(
    () => conversationOutputs(conversation.visibleMessages),
    [conversation.visibleMessages],
  );
  const openPreview = (file: ConversationFile, origin?: HTMLElement) => {
    const active = document.activeElement;
    previewOrigin.current =
      origin ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    workspace.close();
    canvasDisclosure.close();
    setPreviewExpanded(false);
    setPreviewFile(file);
  };
  const closePreview = () => {
    setPreviewFile(null);
    setPreviewExpanded(false);
    const target = previewOrigin.current;
    previewOrigin.current = null;
    if (target)
      window.requestAnimationFrame(() => {
        if (target.isConnected) target.focus({ preventScroll: true });
      });
  };
  const closeWorkspace = () => {
    workspace.close();
    // The desktop dock is not a dialog; once its close button is removed,
    // return keyboard focus to the opener. The mobile drawer owns its focus.
    if (workspaceTrigger.current) {
      window.requestAnimationFrame(() => workspaceTrigger.current?.focus({ preventScroll: true }));
    }
  };
  const openWorkspace = () => {
    setPreviewFile(null);
    setPreviewExpanded(false);
    canvasDisclosure.close();
    workspace.open();
  };
  const [canvasText, setCanvasText] = useState('');
  const [canvasSaved, setCanvasSaved] = useState(false);
  const canvasKey =
    !incognito && userId && draftKey ? `socrates-next-canvas:${userId}:${draftKey}` : null;
  const openCanvas = () => {
    setPreviewFile(null);
    setPreviewExpanded(false);
    if (canvasKey) {
      try {
        setCanvasText(localStorage.getItem(canvasKey) ?? '');
      } catch {
        setCanvasText('');
      }
    }
    setCanvasSaved(false);
    workspace.close();
    canvasDisclosure.open();
  };
  const changeCanvas = (value: string) => {
    setCanvasText(value);
    setCanvasSaved(false);
    if (canvasKey) {
      try {
        localStorage.setItem(canvasKey, value);
      } catch {
        /* empty-catch: intentional — local canvas persistence is best-effort */
      }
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
    const composerRoot = dock.current?.querySelector('[data-composer-root]') ?? null;
    setComposerText(composerRoot, `${draft}\n\n---\n`);
    canvasDisclosure.close();
    composerRoot?.querySelector('textarea')?.focus();
  };
  useLayoutEffect(() => {
    const element = dock.current;
    const scrollport = viewport.current;
    if (!element || !scrollport) return;
    if (isEmpty) {
      const measure = () => {
        homeDockTop.current = element.getBoundingClientRect().top;
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      observer.observe(scrollport);
      return () => observer.disconnect();
    }
    // The same composer moves to the thread footer instead of losing its
    // editor, focus and open UI to a second independently mounted composer.
    const previous = homeDockTop.current;
    homeDockTop.current = null;
    if (previous == null || shouldReduceMotion()) return;
    const delta = previous - element.getBoundingClientRect().top;
    if (Math.abs(delta) < 12) return;
    // Move the whole footer, not just the composer: the glass backdrop and
    // bottom treatment travel with the control instead of the input appearing
    // to detach and fly across an already-docked footer. Long-distance travel
    // uses an ease-in-out curve; the small-control ease-out curve covers most
    // of the distance in its first frames and reads as a jump here.
    const target = element.parentElement ?? element;
    const flight = target.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
      {
        duration: motion.dock,
        easing:
          getComputedStyle(target).getPropertyValue('--sc-ease-dock').trim() ||
          'cubic-bezier(.4, 0, .2, 1)',
      },
    );
    return () => flight.cancel();
  }, [isEmpty]);
  const openFind = () => {
    const active = document.activeElement;
    findReturnFocus.current =
      active instanceof HTMLElement && active !== document.body ? active : findButtonRef.current;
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
  useHotkeys(
    [
      [
        'mod+F',
        (event) => {
          if (isEmpty || !session || event.isComposing || hasVisibleModal()) return;
          event.preventDefault();
          if (findOpen)
            viewport.current?.querySelector<HTMLInputElement>('[data-find-control] input')?.focus();
          else openFind();
        },
        { preventDefault: false },
      ],
    ],
    [],
  );

  const panel = previewDocked
    ? previewTakesWidth
      ? 'file-expanded'
      : 'file'
    : workspaceOpen
      ? 'workspace'
      : canvasOpened
        ? 'draft'
        : undefined;
  return (
    <div className={styles.chatFrame} data-canvas={panel}>
      <ConversationDraft
        storageKey={`socrates-next-draft:${userId}:${draftKey}`}
        persistent={!incognito}
      />
      <ShareConversationContext.Provider value={shareId ? showShare : undefined}>
        <HistoryReveal initial={Boolean(session?.messages?.some(isVisibleMessage))}>
          <ThreadPrimitive.Root className={styles.thread} inert={previewTakesWidth || undefined}>
            <ThreadHeader
              workspaceOpen={workspaceOpen}
              workspaceTriggerRef={workspaceTrigger}
              onWorkspace={workspaceOpen ? closeWorkspace : openWorkspace}
              session={session}
              modeLocked={!home}
              findOpen={findOpen}
              onFind={openFind}
              outputFiles={outputs}
              onPreview={openPreview}
              setFindButton={(node) => {
                findButtonRef.current = node;
              }}
            />
            <ThreadPrimitive.Viewport
              ref={viewport}
              className={styles.viewport}
              data-chat-viewport
              data-empty={home || undefined}
            >
              {isEmpty ? (
                home && (
                  <div className={styles.home}>
                    <HomeTitle incognito={incognito} />
                  </div>
                )
              ) : (
                <PdfQuoteContext.Provider value={noModel ? undefined : addPdfQuote}>
                  <Transcript
                    viewport={viewport}
                    sessionId={sessionId}
                    storedMessages={conversation.messages}
                    freshIds={conversation.freshIds}
                    variantInfo={conversation.variantInfo}
                    onSwitchVariant={conversation.switchVariant}
                    messageActions={messageActions}
                    onPreview={openPreview}
                    findOpen={findOpen}
                    onFindClose={closeFind}
                    hasEarlier={conversation.hasEarlier}
                    loadAllEarlier={conversation.loadAllEarlier}
                  />
                </PdfQuoteContext.Provider>
              )}
              {!incognito && sessionId && (
                <ResearchTimeline
                  sessionId={sessionId}
                  userId={userId}
                  shownMessages={new Set(conversation.visibleMessages.map(messageId))}
                />
              )}
              <ThreadPrimitive.ViewportFooter
                className={styles.footer}
                data-chat-footer
                data-empty={home || undefined}
              >
                {!isEmpty && <ScrollToBottom />}
                <div ref={dock}>
                  {conversation.error && (
                    <Alert color="red" role="alert" mb="sm">
                      {conversation.error}
                    </Alert>
                  )}
                  <TurnNotices conversation={conversation} />
                  <QueueBanner
                    items={conversation.queued}
                    onRecall={recallQueued}
                    onRemove={conversation.removeQueued}
                    onClear={conversation.clearQueued}
                  />
                  <ConversationComposer
                    disabled={noModel}
                    modelLoadFailure={modelLoadFailure}
                    followUp={Boolean(sessionId)}
                    conversation={conversation}
                    draftKey={draftKey}
                    userId={userId}
                    initialPrompt={pendingInitialPrompt?.text}
                    initialAutoSend={pendingInitialPrompt?.autoSend}
                    onInitialPromptConsumed={consumeInitialPrompt}
                    onOpenCanvas={openCanvas}
                    onWorkspace={openWorkspace}
                  />
                </div>
              </ThreadPrimitive.ViewportFooter>
            </ThreadPrimitive.Viewport>
          </ThreadPrimitive.Root>
        </HistoryReveal>
        {previewFile ? (
          <ConversationFileDock
            file={previewFile}
            docked={previewDocked}
            expanded={previewTakesWidth}
            onExpand={() => setPreviewExpanded((value) => !value)}
            onClose={closePreview}
          />
        ) : workspaceOpen ? (
          <Suspense fallback={<div className={styles.canvasTrack} />}>
            <Workbench
              key={userId}
              close={closeWorkspace}
              canvas={openCanvas}
              selected={conversation.selectedConnectors}
              toggle={conversation.toggleConnector}
              attach={(file) =>
                void conversation.addLibraryFile({
                  id: file.id,
                  fileId: file.id,
                  name: file.name,
                  mime: file.mimeType ?? 'application/octet-stream',
                  size: file.size ?? 0,
                  kind: file.kind,
                })
              }
              cite={(text) => {
                const root = dock.current?.querySelector('[data-composer-root]') ?? null;
                const current = root?.querySelector('textarea')?.value;
                setComposerText(root, current ? current + '\n\n' + text : text);
              }}
            />
          </Suspense>
        ) : (
          <CanvasPanel
            opened={canvasOpened}
            onClose={canvasDisclosure.close}
            text={canvasText}
            onChange={changeCanvas}
            saved={canvasSaved}
            saving={saveCanvasToLibrary.isPending}
            saveError={saveCanvasToLibrary.error}
            incognito={incognito}
            onAsk={askAboutCanvas}
            onSave={() => saveCanvasToLibrary.mutate()}
          />
        )}
        {shareId && <ShareConversation id={shareId} open={shareOpen} close={closeShare} />}
      </ShareConversationContext.Provider>
    </div>
  );
}

function CanvasPanel({
  opened,
  onClose,
  text,
  onChange,
  saved,
  saving,
  saveError,
  incognito,
  onAsk,
  onSave,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
  text: string;
  onChange: (value: string) => void;
  saved: boolean;
  saving: boolean;
  saveError: Error | null;
  incognito: boolean;
  onAsk: () => void;
  onSave: () => void;
}>) {
  const t = useLanguage();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const body = (
    <Stack gap="md" className={styles.canvasStack}>
      <Textarea
        variant="unstyled"
        aria-label={t({ en: 'Draft', zh: '草稿' })}
        autosize
        minRows={10}
        maxRows={30}
        value={text}
        placeholder={t({ en: 'Write or paste a draft here…', zh: '在这里写作或粘贴草稿…' })}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      {saveError && <Alert color="red">{saveError.message}</Alert>}
      {saved && (
        <Text component="output" size="sm" className="scTextSuccess">
          {t({ en: 'Saved to your library.', zh: '已存入资料空间。' })}
        </Text>
      )}
      <Group gap="xs" justify="end">
        <SdkButton
          color="secondary"
          variant="ghost"
          size="sm"
          disabled={!text.trim()}
          onClick={onAsk}
        >
          {t({ en: 'Ask AI about this', zh: '向 AI 提问' })}
        </SdkButton>
        <SdkButton
          color="primary"
          size="sm"
          disabled={!text.trim() || incognito}
          loading={saving}
          onClick={onSave}
        >
          {t({ en: 'Save to library', zh: '存入资料空间' })}
        </SdkButton>
      </Group>
    </Stack>
  );
  if (mobile) {
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size="lg"
        title={t({ en: 'Canvas', zh: '画布' })}
      >
        {body}
      </Drawer>
    );
  }
  return (
    <div className={styles.canvasTrack} inert={!opened}>
      <aside className={styles.canvasPanel} aria-label={t({ en: 'Canvas', zh: '画布' })}>
        <header className={styles.canvasHeader}>
          <Text size="sm" fw={600}>
            {t({ en: 'Canvas', zh: '画布' })}
          </Text>
          <IconButton
            compact
            onClick={onClose}
            aria-label={t({ en: 'Close canvas', zh: '关闭画布' })}
          >
            <XmarkIcon size={16} />
          </IconButton>
        </header>
        <div className={styles.canvasBody}>{body}</div>
      </aside>
    </div>
  );
}

function ConversationDraft({
  storageKey,
  persistent = true,
}: Readonly<{ storageKey: string; persistent?: boolean }>) {
  const aui = useAui();
  const activeKey = useRef(storageKey);
  const pending = useRef<{
    key: string;
    text: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const flush = useCallback(() => {
    const draft = pending.current;
    if (!draft) return;
    clearTimeout(draft.timer);
    pending.current = null;
    if (persistent) {
      try {
        if (draft.text) localStorage.setItem(draft.key, draft.text);
        else localStorage.removeItem(draft.key);
      } catch {
        /* empty-catch: intentional — draft storage is best-effort */
      }
    }
  }, [persistent]);
  useAuiEvent('composer.textChange', ({ messageId, text }) => {
    if (messageId || !persistent) return;
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { key: storageKey, text, timer: setTimeout(flush, 300) };
  });
  /* A send detaches the text before the route remounts, so the debounced empty
     text change is not reliable evidence. Clear the draft at the send event;
     queued messages can still be recalled into a fresh draft explicitly. */
  useAuiEvent('composer.send', ({ messageId }) => {
    if (messageId || !persistent) return;
    if (pending.current) {
      clearTimeout(pending.current.timer);
      pending.current = null;
    }
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* empty-catch: intentional — draft storage is best-effort */
    }
  });
  useEffect(() => {
    if (persistent) {
      try {
        const composer = aui.composer;
        const current = composer.getState().text;
        if (current) {
          /* A first send turns the home/project draft into that conversation's
             draft. Carry the text into the new key without resetting the live
             editor while the address switches to the conversation. */
          localStorage.setItem(storageKey, current);
          if (activeKey.current !== storageKey) localStorage.removeItem(activeKey.current);
        } else {
          const saved = localStorage.getItem(storageKey);
          if (saved) composer.setText(saved);
        }
      } catch {
        /* empty-catch: intentional — draft storage is best-effort */
      }
    }
    activeKey.current = storageKey;
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [aui, storageKey, persistent, flush]);
  return null;
}

function TurnNotices({
  conversation,
}: Readonly<{ conversation: ReturnType<typeof useConversation> }>) {
  const t = useLanguage();
  return (
    <>
      {conversation.offline && (
        <Alert color="yellow" variant="light" role="alert" mb="sm">
          {t({
            en: 'You are offline. Sending is paused; your draft is kept on this device.',
            zh: '当前离线，发送已暂停；草稿会保存在本机。',
          })}
        </Alert>
      )}
      {conversation.retryNotice && (
        <Alert component="output" color="gray" variant="light" mb="sm">
          {t({
            en: `Connection hiccup — retrying (${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts})…`,
            zh: `连接波动，正在重试（${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts}）…`,
          })}
        </Alert>
      )}
      {conversation.approvalWaiting && (
        <Alert color="yellow" variant="light" role="alert" mb="sm">
          {t({
            en: 'A tool is waiting for approval before it can run.',
            zh: '有一个工具正在等待批准后才能运行。',
          })}
        </Alert>
      )}
      {conversation.speedFallback && (
        <Alert component="output" color="gray" variant="light" mb="sm">
          {t({
            en: 'This model does not support Fast mode, so this reply is using Standard speed.',
            zh: '当前模型不支持快速模式，本次回复已按标准速度生成。',
          })}
        </Alert>
      )}
    </>
  );
}

function QueueBanner({
  items,
  onRecall,
  onRemove,
  onClear,
}: Readonly<{
  items: QueuedPrompt[];
  onRecall: (item: QueuedPrompt) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}>) {
  const t = useLanguage();
  const head = items[0];
  if (!head) return null;
  const count = items.length;
  const pendingText = (item: QueuedPrompt) =>
    item.text.trim() || item.attachments[0]?.name || t({ en: 'Attachment', zh: '附件' });
  return (
    <Collapsible.Root className={`${styles.queueBanner} ${composerUi.queue}`} data-slot="queue">
      <div className={composerUi.queueHead}>
        <Collapsible.Trigger className={composerUi.queueTrigger}>
          <StackIcon size={16} aria-hidden />
          <output className={styles.queueLabel}>
            <span>{t({ en: `${count} queued`, zh: `${count} 条排队` })}</span>
            <strong dir="auto">{pendingText(head)}</strong>
          </output>
          <ChevronDownIcon size={14} className={composerUi.queueChevron} aria-hidden />
        </Collapsible.Trigger>
        <IconButton
          compact
          className={composerUi.queueQuickRemove}
          onClick={() => onRemove(head.id)}
          aria-label={t({ en: 'Remove next queued message', zh: '移除下一条排队消息' })}
        >
          <XmarkIcon size={14} aria-hidden />
        </IconButton>
      </div>
      <Collapsible.Content className={composerUi.queueDetails}>
        <ol
          className={composerUi.queueList}
          aria-label={t({ en: 'Queued messages', zh: '排队消息' })}
        >
          {items.map((item) => (
            <li key={item.id} className={composerUi.queueItem}>
              <span className={composerUi.queueText} title={pendingText(item)} dir="auto">
                {pendingText(item)}
              </span>
              <SdkButton color="secondary" variant="ghost" size="sm" onClick={() => onRecall(item)}>
                {t({ en: 'Edit', zh: '编辑' })}
              </SdkButton>
              <IconButton
                compact
                onClick={() => onRemove(item.id)}
                aria-label={t({ en: 'Remove queued message', zh: '移除排队消息' })}
              >
                <XmarkIcon size={14} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ol>
        {count > 1 && (
          <SdkButton
            color="secondary"
            variant="ghost"
            size="sm"
            className={composerUi.queueClear}
            onClick={onClear}
          >
            {t({ en: 'Clear all', zh: '全部清除' })}
          </SdkButton>
        )}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

type ComposerRect = { x: number; y: number; width: number; height: number };
type ComposerLayout = {
  stacked: boolean;
  composer: ComposerRect;
  parts: Partial<Record<(typeof COMPOSER_PARTS)[number], ComposerRect>>;
};
const COMPOSER_PARTS = ['add', 'input', 'context', 'options', 'send'] as const;
function rectOf(element: Element | null): ComposerRect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}
function readComposerLayout(rootEl: HTMLElement): ComposerLayout {
  const parts: ComposerLayout['parts'] = {};
  for (const part of COMPOSER_PARTS) {
    const rect = rectOf(rootEl.querySelector(`[data-composer-part="${part}"]`));
    if (rect) parts[part] = rect;
  }
  return {
    stacked: rootEl.hasAttribute('data-stacked'),
    composer: rectOf(rootEl) ?? { x: 0, y: 0, width: 0, height: 0 },
    parts,
  };
}

function ConversationComposer({
  disabled,
  modelLoadFailure,
  followUp,
  conversation,
  initialPrompt,
  initialAutoSend = false,
  onInitialPromptConsumed,
  draftKey,
  userId,
  onOpenCanvas,
  onWorkspace,
}: Readonly<{
  disabled: boolean;
  modelLoadFailure: ReturnType<typeof useModels>['loadFailure'];
  followUp: boolean;
  conversation: ReturnType<typeof useConversation>;
  initialPrompt?: string;
  initialAutoSend?: boolean;
  onInitialPromptConsumed?: () => void;
  draftKey?: string;
  userId?: string;
  onWorkspace: () => void;
  onOpenCanvas: () => void;
}>) {
  const t = useLanguage();
  const aui = useAui();
  const {
    mode,
    learningMode,
    setLearningMode,
    addLibraryFile,
    selectedConnectors,
    toggleConnector,
  } = conversation;
  const tutor = mode === 'tutor';
  /* The chip collapses over one transition before unmounting; the composer
     layout (stacked rows, context count) must keep counting it until then,
     or the control row jumps while the chip is still shrinking. */
  const [chipExiting, setChipExiting] = useState(false);
  /* Adjust during render (not in an effect) so the slot never unmounts for a
     frame: the same element receives data-hidden and its collapse transition
     can play before the motion.base unmount timer below fires. */
  const [prevTutor, setPrevTutor] = useState(tutor);
  if (tutor !== prevTutor) {
    setPrevTutor(tutor);
    // Native transitions retain the outgoing chip in the old snapshot.
    setChipExiting(!tutor && !document.documentElement.dataset.chatMotion);
  }
  useEffect(() => {
    if (!chipExiting) return undefined;
    const id = setTimeout(() => setChipExiting(false), motion.base);
    return () => clearTimeout(id);
  }, [chipExiting]);
  const chipMounted = tutor || chipExiting;
  const root = useRef<HTMLFormElement | null>(null);
  const incognito = useIncognito((state) => state.on);
  const sendBlocked = useAuiState((state) => state.thread.isSendDisabled);
  const handoffPreviousDraft = useRef<string | null>(null);
  /* A surface's `prompt` button hands its text to the composer instead of
     sending immediately, so the reader can edit before it goes out. */
  useEffect(() => {
    const onPrompt = (event: Event) => {
      const { prompt } = (event as CustomEvent<{ prompt?: string }>).detail ?? {};
      const input = root.current?.querySelector('textarea');
      if (!prompt || !input) return;
      /* A widget action must never discard a draft the reader already typed.
         Preserve it as context and put the generated request in its own block. */
      const existing = input.value;
      const next = composerPromptInsertion(existing, prompt);
      if (next !== existing) setComposerText(root.current, next);
      input.focus({ preventScroll: true });
      input.setSelectionRange(next.length, next.length);
      input.scrollIntoView({
        block: 'nearest',
        behavior: shouldReduceMotion() ? 'auto' : 'smooth',
      });
    };
    document.addEventListener('socrates:compose-prompt', onPrompt);
    return () => document.removeEventListener('socrates:compose-prompt', onPrompt);
  }, []);
  useEffect(() => {
    if (!initialPrompt) {
      handoffPreviousDraft.current = null;
      return;
    }
    const composer = aui.composer;
    /* Capture the existing draft once before the handoff overwrites it. The
       draft sibling may not have rehydrated the composer yet on the first pass,
       so fall back to the same storage key it owns. */
    if (handoffPreviousDraft.current == null) {
      handoffPreviousDraft.current = composer.getState().text;
      if (!handoffPreviousDraft.current && !incognito && userId && draftKey) {
        try {
          handoffPreviousDraft.current =
            localStorage.getItem(`socrates-next-draft:${userId}:${draftKey}`) ?? '';
        } catch {
          /* empty-catch: intentional — reading the previous draft is best-effort */
        }
      }
    }
    const previousDraft = handoffPreviousDraft.current;
    const handoffText =
      !initialAutoSend && previousDraft.trim() && previousDraft !== initialPrompt
        ? `${previousDraft}\n\n${initialPrompt}`
        : initialPrompt;
    composer.setText(handoffText);
    root.current?.querySelector('textarea')?.focus();
    if (!initialAutoSend) {
      onInitialPromptConsumed?.();
      return undefined;
    }
    if (disabled || sendBlocked) return undefined;
    /* Let the controlled textarea paint the handed-off prompt before the
       programmatic send, then consume the route state exactly once. A draft
       that was already waiting in the composer belongs to the user, so put it
       back after the handoff instead of silently discarding it. */
    const frame = requestAnimationFrame(() => {
      composer.setText(initialPrompt);
      composer.send();
      if (previousDraft.trim() && previousDraft !== initialPrompt) composer.setText(previousDraft);
      onInitialPromptConsumed?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [
    aui,
    disabled,
    draftKey,
    incognito,
    initialAutoSend,
    initialPrompt,
    onInitialPromptConsumed,
    sendBlocked,
    userId,
  ]);

  /* Slash menu: a lone `/token` at the start of the draft offers prompt
     templates. Picking one replaces the draft with the template body. */
  const draft = useAuiState((state) => state.composer.text);
  /* Multiline morphing: the single-row layout only fits one visual line, so
     the draft is measured at that narrow width through a hidden mirror.
     Measuring the live textarea would read the wider stacked width once
     morphed and the two layouts would oscillate for band-width drafts. */
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const directive = useChatOptions((state) => state.directive);
  const inlineApp = !mobile && mode === 'chat' && !directive && selectedConnectors.length === 1;
  const attachmentCount = useAuiState((state) => state.composer.attachments.length);
  const preparingSend = useAuiState((state) => Boolean(state.composer.submission));
  const rejectedAttachments = useAuiState((state) =>
    state.composer.attachments.some(({ id }) => {
      const result = conversation.uploads.progress.get(id);
      return result?.state === 'failed' && !result.retryable;
    }),
  );
  const canSend = useAuiState((state) => state.composer.canSend && !state.thread.isDisabled);
  const canQueueFollowUp =
    conversation.running && canSend && !preparingSend && !rejectedAttachments;
  const queueFollowUp = () => {
    if (!canQueueFollowUp) return;
    // The runtime owns the queue; take the same attachment-aware send path
    // that normally feeds onNew, without adding an assistant-ui queue adapter.
    aui.composer.send();
    root.current?.querySelector('textarea')?.focus({ preventScroll: true });
  };
  const [multiline, setMultiline] = useState(false);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const measuredInputWidth = useRef<number | undefined>(undefined);
  const autosizeFrame = useRef<number | undefined>(undefined);
  const composerLayout = useRef<ComposerLayout | null>(null);
  const composerMorph = useRef<Animation[]>([]);
  const lastStacked = useRef<boolean | null>(null);
  const contextCount = Number(chipMounted) + selectedConnectors.length;
  /* The phone composer always keeps its control row beneath the editor;
     desktop keeps the compact single-row shape until a wrap or chip needs
     the second row. */
  const stacked = mobile || (!inlineApp && contextCount > 0) || multiline || Boolean(directive);
  useLayoutEffect(() => {
    const rootEl = root.current;
    const mirror = mirrorRef.current;
    if (!rootEl || !mirror) return undefined;
    /* Measure the actual grid controls rather than duplicating their CSS
       widths. The composer morphs when the draft would wrap in the single-row
       input track; reading that track after the morph would oscillate. */
    const controlElements = () =>
      [...rootEl.children].filter((child): child is HTMLElement => {
        if (!(child instanceof HTMLElement)) return false;
        const area = getComputedStyle(child).gridArea;
        return (
          area === 'add' ||
          area === 'options' ||
          area === 'send' ||
          (inlineApp && area === 'context')
        );
      });
    const measure = () => {
      const rootStyle = getComputedStyle(rootEl);
      const horizontalPadding =
        parseFloat(rootStyle.paddingLeft) + parseFloat(rootStyle.paddingRight);
      const gap = parseFloat(rootStyle.columnGap) || 0;
      const controls = controlElements()
        .map((element) => element.clientWidth)
        .reduce((total, width) => total + width, 0);
      const columns = inlineApp ? 5 : 4;
      const singleRowInputWidth =
        rootEl.clientWidth - horizontalPadding - controls - gap * (columns - 1) - 1;
      mirror.style.width = `${Math.max(64, singleRowInputWidth)}px`;
      /* A trailing zero-width space keeps a final newline visible to the wrap. */
      mirror.textContent = draft + '​';
      const lineHeight = parseFloat(getComputedStyle(mirror).lineHeight) || 26;
      setMultiline(mirror.scrollHeight > lineHeight * 1.35);
      /* react-textarea-autosize listens for window resizing, not grid-track
         resizing. Its first measurement can happen while the input track is
         still collapsed, which makes even an empty composer balloon to maxRows.
         Reissue that signal only when the track width actually changes. */
      const inputWidth = rootEl.querySelector('textarea')?.clientWidth ?? 0;
      if (inputWidth && inputWidth !== measuredInputWidth.current) {
        measuredInputWidth.current = inputWidth;
        if (autosizeFrame.current) cancelAnimationFrame(autosizeFrame.current);
        autosizeFrame.current = requestAnimationFrame(() => {
          autosizeFrame.current = undefined;
          window.dispatchEvent(new Event('resize'));
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rootEl);
    for (const element of controlElements()) observer.observe(element);
    return () => {
      observer.disconnect();
      if (autosizeFrame.current) cancelAnimationFrame(autosizeFrame.current);
    };
  }, [
    draft,
    mobile,
    inlineApp,
    selectedConnectors,
    attachmentCount,
    canQueueFollowUp,
    directive,
    contextCount,
    stacked,
  ]);
  /* Animate the composer's height whenever its shape changes (mobile line
     wraps, context chips, desktop single-row ↔ stacked). The DOM already sits
     at the target layout; the container's used height interpolates back from
     the previous height while moved controls FLIP into their new track.
     Re-renders from textarea sizing never cancel a running morph; once it
     settles, any height that changed during the animation catches up. */
  useLayoutEffect(() => {
    const rootEl = root.current;
    if (!rootEl) return;
    const previousStacked = lastStacked.current;
    lastStacked.current = stacked;
    const shapeChanged = previousStacked !== null && previousStacked !== stacked;
    const running = composerMorph.current.some((animation) => animation.playState === 'running');
    if (running && !shapeChanged) return;
    if (running) {
      for (const animation of composerMorph.current) animation.cancel();
      composerMorph.current = [];
      delete rootEl.dataset.morphing;
    }
    const next = readComposerLayout(rootEl);
    const previous = composerLayout.current;
    composerLayout.current = next;
    if (!previous || shouldReduceMotion()) return;
    const heightChanged = Math.abs(previous.composer.height - next.composer.height) > 0.5;
    const stackedChanged = previous.stacked !== next.stacked || shapeChanged;
    if (!heightChanged && !stackedChanged) return;
    const easing = 'cubic-bezier(0.2, 0.72, 0.3, 1)';
    const startHeight = (from: number, to: number) => {
      rootEl.dataset.morphing = 'true';
      const animation = rootEl.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: motion.base,
        easing,
      });
      composerMorph.current.push(animation);
      const settle = () => {
        composerMorph.current = composerMorph.current.filter((item) => item !== animation);
        if (composerMorph.current.some((item) => item.playState === 'running')) return;
        composerMorph.current = [];
        delete rootEl.dataset.morphing;
        if (shouldReduceMotion()) return;
        const latest = readComposerLayout(rootEl);
        composerLayout.current = latest;
        if (Math.abs(latest.composer.height - to) > 0.5) startHeight(to, latest.composer.height);
      };
      animation.finished.then(settle, () => {});
    };
    if (heightChanged) startHeight(previous.composer.height, next.composer.height);
    if (stackedChanged) {
      for (const part of COMPOSER_PARTS) {
        const before = previous.parts[part];
        const after = next.parts[part];
        if (!before || !after) continue;
        const dx = before.x - after.x;
        const dy = before.y - after.y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        const node = rootEl.querySelector<HTMLElement>(`[data-composer-part="${part}"]`);
        if (!node) continue;
        const transform = node.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
          { duration: motion.base, easing },
        );
        composerMorph.current.push(transform);
        const clearMorph = () => {
          if (!composerMorph.current.some((item) => item.playState === 'running')) {
            delete rootEl.dataset.morphing;
          }
        };
        transform.finished.then(clearMorph, clearMorph);
      }
    }
  });
  /* The track width changes in the same commit as the stacked attribute.
     Tell textarea-autosize synchronously (before paint) so a wrapped draft
     never paints one frame at the old measurement. */
  useLayoutEffect(() => {
    const textarea = root.current?.querySelector('textarea');
    if (!textarea) return;
    const width = textarea.clientWidth;
    if (width && width !== measuredInputWidth.current) {
      measuredInputWidth.current = width;
      window.dispatchEvent(new Event('resize'));
    }
  }, [stacked]);
  const slashQuery = /^\/([^\s/]*)$/.exec(draft)?.[1] ?? null;
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (mobile && conversation.running) {
      root.current?.querySelector('textarea')?.blur();
      setEditing(false);
    }
  }, [mobile, conversation.running]);
  const setDirective = useChatOptions((state) => state.setDirective);
  const [templatesOpened, templatesDisclosure] = useDisclosure(false);
  const [connectorsOpened, connectorsDisclosure] = useDisclosure(false);
  const slash = useSlashTemplates(slashQuery, {
    onPick: (template) => {
      setComposerText(root.current, template.body);
      root.current?.querySelector('textarea')?.focus();
    },
    onPickConnector: (connector) => {
      setComposerText(root.current, '');
      conversation.toggleConnector(connector);
      root.current?.querySelector('textarea')?.focus();
    },
    onManage: templatesDisclosure.open,
  });
  const starter = presetForDirective(directive);
  const showHomeActions =
    !followUp && !directive && !conversation.running && !disabled && !incognito;
  const [homeSuggestionsHidden, setHomeSuggestionsHidden] = useState(false);
  const [quickActionIds, setQuickActionIds] =
    useState<readonly QuickActionId[]>(DEFAULT_HOME_ACTIONS);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(HOME_ACTIONS_STORAGE_KEY);
      if (!stored) return;
      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed)) return;
      const valid = parsed.filter(
        (id): id is QuickActionId =>
          typeof id === 'string' && QUICK_ACTIONS.some((entry) => entry.id === id),
      );
      if (valid.length) setQuickActionIds(valid);
    } catch {
      /* empty-catch: intentional — quick-action preferences are best-effort */
    }
  }, []);
  const toggleQuickAction = (id: QuickActionId) => {
    const next = quickActionIds.includes(id)
      ? quickActionIds.length > 1
        ? quickActionIds.filter((entry) => entry !== id)
        : quickActionIds
      : [...quickActionIds, id];
    setQuickActionIds(next);
    try {
      window.localStorage.setItem(HOME_ACTIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* empty-catch: intentional — quick-action preferences are best-effort */
    }
  };
  const selectedQuickActions = QUICK_ACTIONS.filter(({ id }) => quickActionIds.includes(id));
  const chooseQuickAction = (preset: (typeof QUICK_ACTIONS)[number]['preset']) => {
    const item = MODE_PRESETS.find((entry) => entry.id === preset);
    if (!item) return;
    setDirective(t(item.instruction));
    requestAnimationFrame(() =>
      root.current?.querySelector('textarea')?.focus({ preventScroll: true }),
    );
  };
  const chooseTutorSuggestion = (prompt: { en: string; zh: string }) => {
    setComposerText(root.current, t(prompt));
    root.current?.querySelector('textarea')?.focus({ preventScroll: true });
  };
  const placeholder = incognito
    ? t({ en: 'Incognito chat — not saved', zh: '隐秘聊天，不会被保存' })
    : t({ en: 'Ask Socrates', zh: '询问 Socrates' });
  const inputLabel = followUp
    ? t({ en: 'Follow up', zh: '继续提问' })
    : t({ en: 'Ask anything', zh: '有什么想问的？' });
  const examDraft = draft.trim();
  const examReply =
    !examDraft && !incognito && !conversation.running
      ? conversation.visibleMessages
          .slice()
          .reverse()
          .find((message) => message.role === 'assistant')
      : undefined;
  const examContext = incognito
    ? undefined
    : examDraft
      ? makeExamContext('draft', examDraft)
      : examReply && !examReply.state && textOf(examReply).trim()
        ? makeExamContext('reply', textOf(examReply))
        : undefined;
  let composerPlaceholder = placeholder;
  if (!incognito) {
    if (conversation.running)
      composerPlaceholder = t({ en: mobile ? 'Follow up' : 'Queue a follow-up', zh: '继续跟进' });
    else if (isResearchDirective(directive))
      composerPlaceholder = t({
        en: 'Describe what you want researched',
        zh: '说说你想调研的问题',
      });
    else if (followUp) composerPlaceholder = t({ en: 'Follow up', zh: '继续跟进' });
  }
  const directiveLabel = t(starter?.label ?? { en: 'Mode', zh: '模式' });
  const clearDirectiveLabel = t({
    en: starter
      ? `Clear ${
          (
            {
              research: 'deep research',
              image: 'image',
              write: 'writing',
              site: 'site creation',
              explore: 'explore',
              analyze: 'analysis',
              study: 'study outline',
            } as Record<string, string>
          )[starter.id] ?? 'mode'
        } mode`
      : 'Clear mode',
    zh: starter ? `清除${directiveLabel}模式` : '清除模式',
  });
  const DirectiveIcon = starter?.Icon;
  const directivePrefix = useRef<HTMLButtonElement | null>(null);
  const [directiveIndent, setDirectiveIndent] = useState(0);
  /* The mode token is metadata rendered as if it were inline text. Measure
     its real width so the textarea's first-line indent wraps exactly like the
     reference composition instead of reserving a permanent left column. */
  useLayoutEffect(() => {
    const node = directivePrefix.current;
    if (!directive || !node) {
      setDirectiveIndent(0);
      return undefined;
    }
    const measure = () => {
      setDirectiveIndent(Math.ceil(node.getBoundingClientRect().width + 8));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    void document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [directive]);
  const voiceShortcut = Boolean(
    !mobile &&
    !disabled &&
    !draft.trim() &&
    !attachmentCount &&
    !rejectedAttachments &&
    !conversation.running &&
    !preparingSend,
  );

  return (
    <div className={styles.composeArea}>
      {slash.menu}
      {!incognito && userId && draftKey && (
        <DraftAttachmentRecovery
          key={`${userId}:${draftKey}`}
          scope={`${userId}:${draftKey}`}
          addLibraryFile={addLibraryFile}
        />
      )}
      {showHomeActions && mobile && !homeSuggestionsHidden && (
        <div
          className={styles.mobileSuggestions}
          role="group"
          aria-label={
            mode === 'tutor'
              ? t({ en: 'Tutor suggestions', zh: '辅导建议' })
              : t({ en: 'Quick actions', zh: '快捷操作' })
          }
        >
          <div className={styles.mobileSuggestionsHead}>
            <span className={styles.mobileSuggestionsTitle}>
              {mode === 'tutor'
                ? t({ en: 'Try asking', zh: '试试这样问' })
                : t({ en: 'Start with', zh: '从这些开始' })}
            </span>
          </div>
          <div className={styles.mobileSuggestionsRow}>
            {mode === 'tutor'
              ? TUTOR_SUGGESTIONS.map(({ id, Icon, prompt }) => (
                  <button
                    key={id}
                    type="button"
                    className={styles.mobileActionChip}
                    onClick={() => chooseTutorSuggestion(prompt)}
                  >
                    <Icon size={16} aria-hidden />
                    <span>{t(prompt)}</span>
                  </button>
                ))
              : selectedQuickActions.map(({ preset, label, Icon }) => (
                  <button
                    key={preset}
                    type="button"
                    className={styles.mobileActionChip}
                    onClick={() => chooseQuickAction(preset)}
                  >
                    <Icon size={16} aria-hidden />
                    <span>{t(label)}</span>
                  </button>
                ))}
            {mode === 'chat' && (
              <QuickActionCustomizer
                selected={quickActionIds}
                onToggle={toggleQuickAction}
                mobile
              />
            )}
            <button
              type="button"
              className={styles.mobileSuggestionsDismiss}
              aria-label={t({ en: 'Hide suggestions', zh: '隐藏建议' })}
              title={t({ en: 'Hide suggestions', zh: '隐藏建议' })}
              onClick={() => setHomeSuggestionsHidden(true)}
            >
              <XmarkIcon size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}
      {starter && !draft && !followUp && !conversation.running && !attachmentCount && !disabled && (
        <button
          type="button"
          key={starter.id}
          className={styles.starter}
          onClick={() => {
            if (aui.composer.getState().text) return;
            setComposerText(root.current, t(starter.example));
            root.current?.querySelector('textarea')?.focus();
          }}
        >
          <starter.Icon size={16} aria-hidden />
          <span className={styles.starterLabel}>{t({ en: 'Example', zh: '示例' })}</span>
          <span className={styles.starterText}>{t(starter.example)}</span>
          <span className={styles.starterHint}>{t({ en: 'Click to fill', zh: '点击填入' })}</span>
        </button>
      )}
      <ComposerPrimitive.AttachmentDropzone asChild disabled={incognito}>
        <ComposerPrimitive.Root
          className={styles.composer}
          data-composer-root
          data-slot="input-group"
          ref={root}
          data-inline-app={inlineApp || undefined}
          data-stacked={stacked || undefined}
          data-has-context={contextCount > 0 || Boolean(directive) || undefined}
          data-many-contexts={contextCount > 1 || undefined}
          data-editing={(mobile && editing) || undefined}
          data-draft={draft.length > 0 || undefined}
          style={{ '--directive-indent': `${directiveIndent}px` } as CSSProperties}
          onSubmit={(event) => {
            if (rejectedAttachments) event.preventDefault();
          }}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (
              !event.currentTarget.contains(next) &&
              !(next instanceof Element && next.closest('[data-composer-popup]'))
            )
              setEditing(false);
          }}
        >
          <div aria-hidden ref={mirrorRef} className={styles.inputMirror} />
          <ComposerAttachmentList uploads={conversation.uploads} queueing={conversation.running} />
          <div
            className={styles.addControl}
            data-composer-part="add"
            data-slot="input-group-addon"
            data-align="inline-start"
          >
            <AttachmentMenu
              addLibraryFile={addLibraryFile}
              userId={userId}
              examContext={examContext}
              incognito={incognito}
              onOpenConnectors={connectorsDisclosure.open}
              onOpenTemplates={templatesDisclosure.open}
              onOpenCanvas={onOpenCanvas}
              onWorkspace={onWorkspace}
            />
          </div>
          <div className={styles.input} data-composer-part="input">
            {directive && (
              <button
                type="button"
                ref={directivePrefix}
                className={styles.directiveInline}
                data-preset={starter?.id}
                title={clearDirectiveLabel}
                aria-label={clearDirectiveLabel}
                onClick={() => {
                  setDirective(null);
                  root.current?.querySelector('textarea')?.focus({ preventScroll: true });
                }}
              >
                {DirectiveIcon && <DirectiveIcon size={15} aria-hidden />}
                <span>{directiveLabel}</span>
                <XmarkIcon className={styles.directiveClear} size={12} aria-hidden />
              </button>
            )}
            <ComposerPrimitive.Input
              {...slash.inputProps}
              data-slot="input-group-control"
              minRows={1}
              maxRows={draft ? 8 : 1}
              placeholder={composerPlaceholder}
              aria-label={inputLabel}
              submitMode={mobile ? 'ctrlEnter' : 'enter'}
              cancelOnEscape={!slash.menu}
              onFocus={() => setEditing(true)}

              onKeyDown={(event) => {
                slash.inputProps.onKeyDown(event);
                if (
                  event.defaultPrevented ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                )
                  return;
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.altKey &&
                  (!mobile || event.ctrlKey || event.metaKey) &&
                  canQueueFollowUp
                ) {
                  event.preventDefault();
                  queueFollowUp();
                  return;
                }
                if (
                  event.key !== 'ArrowUp' ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  draft ||
                  !followUp
                )
                  return;
                const last = conversation.messages
                  .slice()
                  .reverse()
                  .find((message) => message.role === 'user');
                if (!last) return;
                event.preventDefault();
                setComposerText(root.current, textOf(last));
              }}
            />
          </div>
          <div className={styles.composerContext} data-composer-part="context">
            {chipMounted && (
              <span
                ref={markModeEntrance}
                className={styles.chipSlot}
                data-hidden={!tutor || undefined}
                inert={!tutor}
                aria-hidden={!tutor || undefined}
              >
                <LearningModeChip value={learningMode} onChange={setLearningMode} />
              </span>
            )}
            {selectedConnectors.map((connector) => (
              <Button
                size="compact-sm"
                variant="subtle"
                key={connector.id}
                className={`${styles.composerChip} ${styles.contextChip}`}
                leftSection={<ConnectorIcon id={connector.id} />}
                rightSection={<XmarkIcon size={12} />}
                aria-label={t({
                  en: `Remove ${connector.name} from next message`,
                  zh: `不在下一条消息中使用 ${connector.name}`,
                })}
                onClick={() => toggleConnector(connector)}
              >
                {connector.name}
              </Button>
            ))}
          </div>
          <div className={styles.composerOptions} data-composer-part="options">
            <ComposerModelControls
              mobile={Boolean(mobile)}
              docked={Boolean(followUp || conversation.running)}
            />
            <DictationButton
              composer={root}
              showVoiceShortcut={voiceShortcut}
              onSend={
                disabled || sendBlocked || rejectedAttachments || preparingSend
                  ? undefined
                  : (text) => {
                      aui.composer.setText(text);
                      if (aui.composer.getState().canSend && !aui.thread.getState().isSendDisabled)
                        aui.composer.send();
                    }
              }
            />
          </div>
          <div
            className={`${styles.sendControl} ${composerUi.sendActions}`}
            data-composer-part="send"
            data-slot="input-group-addon"
            data-align="inline-end"
          >
            <AuiIf
              condition={(state) => state.thread.isRunning || Boolean(state.composer.submission)}
            >
              <ComposerPrimitive.Cancel asChild>
                <SdkButton
                  color="primary"
                  size="lg"
                  uniform
                  pill
                  className={styles.sendButton}
                  data-generating
                  onClick={(event) => {
                    const stop = event.currentTarget;
                    // Give keyboard users their editor back before this control is removed.
                    if (
                      !preparingSend &&
                      event.detail === 0 &&
                      stop.ownerDocument.activeElement === stop
                    ) {
                      root.current?.querySelector('textarea')?.focus({ preventScroll: true });
                    }
                  }}
                  aria-label={
                    preparingSend
                      ? t({ en: 'Cancel upload', zh: '取消上传' })
                      : t({ en: 'Stop generating', zh: '停止生成' })
                  }
                >
                  <StopIcon size={14} data-no-autosize />
                </SdkButton>
              </ComposerPrimitive.Cancel>
            </AuiIf>
            <AuiIf condition={(state) => !state.thread.isRunning && !state.composer.submission}>
              {draft.trim() || attachmentCount > 0 || rejectedAttachments ? (
                <ComposerPrimitive.Send asChild disabled={rejectedAttachments}>
                  <SdkButton
                    color="primary"
                    size="lg"
                    uniform
                    pill
                    className={styles.sendButton}
                    aria-label={t({ en: 'Send message', zh: '发送消息' })}
                  >
                    <SendIcon size={20} data-no-autosize />
                  </SdkButton>
                </ComposerPrimitive.Send>
              ) : voiceShortcut ? null : (
                <SdkButton
                  color="primary"
                  size="lg"
                  uniform
                  pill
                  className={styles.sendButton}
                  disabled
                  aria-label={t({ en: 'Send message', zh: '发送消息' })}
                >
                  <SendIcon size={20} data-no-autosize />
                </SdkButton>
              )}
            </AuiIf>
          </div>
        </ComposerPrimitive.Root>
      </ComposerPrimitive.AttachmentDropzone>
      {showHomeActions && !mobile && (
        <div
          className={styles.homeActions}
          role="group"
          aria-label={
            mode === 'tutor'
              ? t({ en: 'Tutor suggestions', zh: '辅导建议' })
              : t({ en: 'Quick actions', zh: '快捷操作' })
          }
        >
          {mode === 'tutor'
            ? TUTOR_SUGGESTIONS.map(({ id, Icon, prompt }) => (
                <button
                  key={id}
                  type="button"
                  className={styles.homeAction}
                  onClick={() => chooseTutorSuggestion(prompt)}
                >
                  <Icon size={19} aria-hidden />
                  <span>{t(prompt)}</span>
                </button>
              ))
            : selectedQuickActions.map(({ preset, label, Icon }) => (
                <button
                  key={preset}
                  type="button"
                  className={styles.homeAction}
                  onClick={() => chooseQuickAction(preset)}
                >
                  <Icon size={19} aria-hidden />
                  <span>{t(label)}</span>
                </button>
              ))}
          {mode === 'chat' && (
            <QuickActionCustomizer selected={quickActionIds} onToggle={toggleQuickAction} />
          )}
        </div>
      )}
      <ComposerConnectors
        opened={connectorsOpened}
        onClose={connectorsDisclosure.close}
        selected={selectedConnectors}
        onToggle={toggleConnector}
      />
      <Modal
        opened={templatesOpened}
        onClose={templatesDisclosure.close}
        title={t({ en: 'Prompt templates', zh: '提示词模板' })}
        size="lg"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <TemplatesManager currentUserId={userId} />
      </Modal>
      {modelLoadFailure ? (
        <div className={styles.configureModel}>
          <ModelLookupNotice action={modelLoadFailure} />
        </div>
      ) : disabled ? (
        <Anchor component={Link} to="/settings/models" size="sm" className={styles.configureModel}>
          {t({ en: 'Configure a model to send messages', zh: '配置模型后即可发送消息' })}
        </Anchor>
      ) : null}
    </div>
  );
}

const learningModeDetails: Record<
  string,
  {
    Icon: typeof BulbIcon;
    sub: { en: string; zh: string };
  }
> = {
  think: { Icon: BulbIcon, sub: { en: 'Guided questions', zh: '一次一个引导问题' } },
  recall: { Icon: MemoryIcon, sub: { en: 'Flashcards', zh: '闪卡自测记忆' } },
  connect: { Icon: DiagramIcon, sub: { en: 'Concept links', zh: '梳理概念关系' } },
  diagnose: { Icon: SearchIcon, sub: { en: 'Find gaps', zh: '测出理解漏洞' } },
  mistakes: { Icon: ReloadIcon, sub: { en: 'Error causes', zh: '追踪错误根源' } },
  practice: { Icon: PencilIcon, sub: { en: 'Targeted quiz', zh: '生成针对练习' } },
};

function LearningModeChip({
  value,
  onChange,
}: Readonly<{
  value: string | null;
  onChange: (value: string | null) => void;
}>) {
  const t = useLanguage();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useMotionSuppressed();
  const [open, setOpen] = useState(false);
  const [showAllModes, setShowAllModes] = useState(false);
  const items = [
    {
      id: null,
      Icon: LearningIcon,
      label: { en: 'Standard tutoring', zh: '标准辅导' },
      sub: { en: 'Default', zh: '跟随当前课程节奏' },
    },
    ...learningModes.map((item) => {
      const detail = learningModeDetails[item.value] ?? {
        Icon: LearningIcon,
        sub: { en: 'Guided learning', zh: '引导式学习' },
      };
      return { id: item.value, label: item.label, ...detail };
    }),
  ];
  const primaryModeIds = new Set(['think', 'recall', 'diagnose']);
  const primaryItems = items.filter((item) => item.id === null || primaryModeIds.has(item.id));
  const extraItems = items.filter((item) => item.id !== null && !primaryModeIds.has(item.id));
  const visibleItems = showAllModes
    ? items
    : [...primaryItems, ...extraItems.filter((item) => item.id === value)];
  const current = items.find((item) => item.id === value) ?? items[0];
  return (
    <Menu
      position="bottom-start"
      withinPortal
      floatingStrategy="fixed"
      opened={open}
      onChange={setOpen}
      offset={6}
      transitionProps={{
        transition: toolsTransition,
        duration: reduceMotion ? 0 : motion.overlay,
        exitDuration: reduceMotion ? 0 : 120,
        timingFunction: 'var(--sc-ease-out)',
      }}
      middlewares={{
        flip: true,
        shift: { padding: 16 },
        size: {
          padding: mobile ? { top: 52, bottom: 12 } : 12,
          apply: ({ availableHeight, elements }) => {
            elements.floating.style.setProperty(
              '--tool-menu-available',
              `${Math.max(0, availableHeight)}px`,
            );
          },
        },
      }}
      width="min(15.5rem, calc(100vw - 2rem))"
      classNames={{ dropdown: styles.learningMenu }}
    >
      <Menu.Target>
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          className={`${styles.composerChip} ${styles.learningChip}`}
          data-active={value ? true : undefined}
          rightSection={<ChevronDownIcon size={14} />}
          aria-label={t({ en: 'Learning mode', zh: '学习模式' })}
        >
          {value ? t(current.label) : t({ en: 'Learning mode', zh: '学习模式' })}
        </Button>
      </Menu.Target>
      <Menu.Dropdown
        inert={!open}
        data-composer-popup
        aria-label={t({ en: 'Learning mode', zh: '学习模式' })}
      >
        {visibleItems.map((item) => {
          const active = item.id === value;
          return (
            <Menu.Item
              key={item.id ?? 'default'}
              aria-current={active ? 'true' : undefined}
              aria-description={t(item.sub)}
              rightSection={active ? <CheckIcon size={14} aria-hidden /> : null}
              onClick={() => onChange(item.id)}
            >
              <span className={styles.learningModeRow}>
                <span className={styles.learningModeIcon} aria-hidden>
                  <item.Icon size={16} />
                </span>
                <span className={styles.learningModeText}>
                  <span className={styles.learningModeTitle}>{t(item.label)}</span>
                  <span className={styles.learningModeSub}>{t(item.sub)}</span>
                </span>
              </span>
            </Menu.Item>
          );
        })}
        {extraItems.length > 0 && (
          <Menu.Item
            closeMenuOnClick={false}
            leftSection={
              <span className={styles.learningModeIcon} aria-hidden>
                <ChevronDownIcon
                  size={16}
                  className={styles.learningMoreIcon}
                  data-open={showAllModes || undefined}
                />
              </span>
            }
            onClick={() => setShowAllModes((shown) => !shown)}
          >
            {showAllModes
              ? t({ en: 'Show fewer modes', zh: '收起更多模式' })
              : t({ en: 'More modes', zh: '更多模式' })}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

const MODE_PRESETS = [
  {
    example: {
      en: 'Compare the cost and lifespan of three home energy storage options',
      zh: '比较三种家庭储能方案的成本与使用寿命',
    },
    id: 'research',
    Icon: ResearchIcon,
    label: { en: 'Deep research', zh: '深度调研' },
    hint: { en: 'Get a detailed report', zh: '获取详细报告' },
    instruction: RESEARCH_MODE,
  },
  {
    example: {
      en: 'Draft a short invitation to a book club for my team',
      zh: '写一封邀请同事参加读书会的简短邮件',
    },
    id: 'write',
    Icon: PencilIcon,
    label: { en: 'Write', zh: '写作' },
    hint: { en: 'Draft and edit', zh: '起草改写' },
    instruction: writingInstruction,
  },
  {
    example: {
      en: 'Explore different perspectives on free will',
      zh: '从不同角度探讨自由意志是否存在',
    },
    id: 'explore',
    Icon: DiagramIcon,
    label: { en: 'Explore', zh: '探索' },
    hint: { en: 'Broad view', zh: '广泛梳理' },
    instruction: {
      en: 'Explore this topic broadly first: map the main schools, key terms and open questions, then go deep on the most important thread and note what remains uncertain.',
      zh: '先广度探索这个主题：梳理主要流派、关键概念与未决问题，再深入最重要的线索，并指出仍不确定的部分。',
    },
  },
  {
    example: {
      en: 'How many cups must a café sell each day to break even?',
      zh: '分析一家咖啡店每天卖多少杯才能收支平衡',
    },
    id: 'analyze',
    Icon: ListIcon,
    label: { en: 'Analyze', zh: '分析' },
    hint: { en: 'Step by step', zh: '逐步推理' },
    instruction: {
      en: 'Analyze this step by step: state the givens, break the problem into parts, work through each part explicitly, then give the conclusion and how you would check it.',
      zh: '分步骤分析：先列已知条件，把问题拆解，逐项明确推理，最后给出结论与验证方法。',
    },
  },
  {
    example: {
      en: 'Plan my first week of studying probability',
      zh: '为零基础学习概率论安排一周学习计划',
    },
    id: 'study',
    Icon: NotebookIcon,
    label: { en: 'Study outline', zh: '学习提纲' },
    hint: { en: 'Structured plan', zh: '结构化学习' },
    instruction: {
      en: 'Turn this into a study outline: prerequisites first, concepts in dependency order, with the key formulas/definitions and one practice question per section.',
      zh: '整理成学习提纲：前置知识优先，概念按依赖顺序排列，列出关键公式/定义，每节配一道练习题。',
    },
  },
  {
    example: {
      en: 'Paint a watercolor of a seaside lighthouse at sunrise',
      zh: '画一幅清晨海边灯塔的水彩画',
    },
    id: 'image',
    Icon: ImageIcon,
    label: { en: 'Create image', zh: '创建图像' },
    hint: { en: 'Visualize your ideas', zh: '可视化呈现你的想法' },
    instruction: {
      en: 'You are in image creation mode. The user has just submitted an image brief. Do not generate anything until the user submits a prompt. For each submitted request, use the image generation tool or connected app available in this environment; preserve the subject, style, composition, language, and constraints the user asked for. After submission, poll the matching task-result action until it is done, for at most 8 result checks; if it is still running after those checks, report that generation timed out and invite the user to retry. Never claim success or invent an image URL — when a completed result includes image URLs, show each generated image with Markdown image syntax, then briefly acknowledge. If no image tool is available, say so in one plain sentence and suggest connecting an image app from Plugins.',
      zh: '你处于图像生成模式。用户会提交图像需求，在用户提交前不要生成任何内容。每次收到需求时，使用当前环境可用的图像生成工具或已连接应用，保留用户要求的主题、风格、构图、语言与约束。提交后轮询对应的任务结果，最多检查 8 次；仍在运行则告知超时并建议重试。绝不要声称成功或编造图片链接——完成后用 Markdown 图片语法逐个展示生成的图片，再简要确认。如果没有可用的图像工具，用一句话说明，并建议在插件页连接图像应用。',
    },
  },
  {
    example: {
      en: 'Build a minimal photography portfolio homepage',
      zh: '创建一个简洁的摄影作品集首页',
    },
    id: 'site',
    Icon: CodeIcon,
    label: { en: 'Create site', zh: '创建站点' },
    hint: { en: 'Build a page', zh: '生成页面' },
    instruction: {
      en: "You are in site creation mode. The user describes a page or small site they want to build. Build the request as ONE complete, self-contained HTML document: inline <style> in <head>, no JavaScript, no remote scripts, fonts, images, forms, or credentials. Keep it clean, responsive, and readable in both light and dark browser defaults (declare an explicit color scheme). Match the user's language for all copy. When the brief is clear enough to build, call create_site with a short title and the full HTML source. Save it privately unless the user asks to share or publish. Ask a focused question if the brief is missing an essential detail. Never claim success without a tool result. If a URL is returned, share it as a Markdown link. Otherwise tell the user the site was created. If the call fails, explain that creation failed.",
      zh: '你处于站点创建模式。用户会描述想搭建的页面或小型网站。把需求构建为一个完整自包含的 HTML 文档：<style> 内联在 <head> 中，不使用 JavaScript、远程脚本、字体、图片、表单或凭据；保持简洁、响应式，并在明暗浏览器默认下都可读（声明 color-scheme）。文案使用用户的语言。需求足够明确时，调用 create_site 并给出简短标题和完整 HTML 源码；除非用户要求分享或发布，否则私密保存。若缺少关键信息，提出一个聚焦的问题。没有工具结果绝不声称成功；返回 URL 时以 Markdown 链接分享，否则告知站点已创建。调用失败时说明创建失败。',
    },
  },
] as const;

/* Quick actions reuse the exact mode names shown in the tools menu so a
   capability has one canonical noun everywhere. */
const QUICK_ACTIONS = [
  {
    id: 'image',
    preset: 'image',
    label: { en: 'Create image', zh: '生成图像' },
    Icon: ImageIcon,
  },
  {
    id: 'write',
    preset: 'write',
    label: { en: 'Write', zh: '写作' },
    Icon: PencilIcon,
  },
  {
    id: 'research',
    preset: 'research',
    label: { en: 'Deep research', zh: '深度调研' },
    Icon: ResearchIcon,
  },
  {
    id: 'study',
    preset: 'study',
    label: { en: 'Study outline', zh: '学习提纲' },
    Icon: NotebookIcon,
  },
  {
    id: 'site',
    preset: 'site',
    label: { en: 'Create site', zh: '创建站点' },
    Icon: CodeIcon,
  },
  {
    id: 'explore',
    preset: 'explore',
    label: { en: 'Explore', zh: '探索' },
    Icon: DiagramIcon,
  },
  {
    id: 'analyze',
    preset: 'analyze',
    label: { en: 'Analyze', zh: '分析' },
    Icon: ListIcon,
  },
] as const;

type QuickActionId = (typeof QUICK_ACTIONS)[number]['id'];
const DEFAULT_HOME_ACTIONS: readonly QuickActionId[] = ['image', 'write', 'research', 'study'];
const HOME_ACTIONS_STORAGE_KEY = 'socrates-home-quick-actions';

const TUTOR_SUGGESTIONS = [
  {
    id: 'plan',
    Icon: NotebookIcon,
    prompt: { en: 'Help me plan what to study this week', zh: '帮我制定这周的学习计划' },
  },
  {
    id: 'quiz',
    Icon: BulbIcon,
    prompt: {
      en: 'Quiz me with a few questions to check my understanding',
      zh: '出几道题检验我的理解',
    },
  },
  {
    id: 'recall',
    Icon: MemoryIcon,
    prompt: {
      en: 'Review a mistake with me and help me find the gap',
      zh: '从一道错题开始，帮我找出知识漏洞',
    },
  },
] as const;

function QuickActionCustomizer({
  selected,
  onToggle,
  mobile = false,
}: Readonly<{
  selected: readonly QuickActionId[];
  onToggle: (id: QuickActionId) => void;
  mobile?: boolean;
}>) {
  const t = useLanguage();
  const label = t({ en: 'Customize quick actions', zh: '自定义快捷操作' });
  return (
    <Menu width={236} withinPortal>
      <Menu.Target>
        <button
          type="button"
          className={
            mobile ? styles.mobileActionChip : `${styles.homeAction} ${styles.homeActionCustomizer}`
          }
          aria-label={label}
          title={label}
        >
          <SlidersIcon size={mobile ? 16 : 19} aria-hidden />
          <span>{t({ en: 'Customize', zh: '自定义' })}</span>
        </button>
      </Menu.Target>
      <Menu.Dropdown className={styles.homeActionMenu}>
        <Menu.Label>{label}</Menu.Label>
        {QUICK_ACTIONS.map(({ id, label: itemLabel, Icon }) => (
          <Menu.CheckboxItem
            key={id}
            checked={selected.includes(id)}
            closeMenuOnClick={false}
            onChange={() => onToggle(id)}
          >
            <span className={styles.menuRow}>
              <Icon size={16} aria-hidden />
              <span>{t(itemLabel)}</span>
            </span>
          </Menu.CheckboxItem>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/* Directives are stored in whichever language was active when picked, so a
   preset matches when either locale's instruction is the stored directive. */
function presetForDirective(directive: string | null) {
  return MODE_PRESETS.find(
    (preset) => directive === preset.instruction.en || directive === preset.instruction.zh,
  );
}

const toolsTransition = {
  in: { opacity: 1, transform: 'none' },
  out: { opacity: 0, transform: 'translateY(var(--tool-menu-nudge, -4px))' },
  transitionProperty: 'opacity, transform',
};

function AttachmentMenu({
  addLibraryFile,
  userId,
  examContext,
  incognito,
  onOpenTemplates,
  onOpenConnectors,
  onOpenCanvas,
  onWorkspace,
}: Readonly<{
  addLibraryFile: (file: StoredAttachment) => Promise<boolean>;
  userId?: string;
  examContext?: ExamContext;
  incognito: boolean;
  onOpenTemplates: () => void;
  onOpenConnectors: () => void;
  onWorkspace: () => void;
  onOpenCanvas: () => void;
}>) {
  const directive = useChatOptions((state) => state.directive);
  const setDirective = useChatOptions((state) => state.setDirective);
  const t = useLanguage();
  const [open, { open: show, close }] = useDisclosure(false);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useMotionSuppressed();
  const aui = useAui();
  const emptyThread = useAuiState((state) => state.thread.isEmpty);
  const research = presetForDirective(directive)?.id === 'research';
  const openBelow = !mobile && emptyThread;
  const toolsTrigger = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [menuOverflow, setMenuOverflow] = useState(false);
  const [menuOffset, setMenuOffset] = useState({ mainAxis: 4, crossAxis: -9 });
  const syncMenuOverflow = useCallback(() => {
    const node = dropdownRef.current;
    if (!node) return;
    setMenuOverflow(node.scrollHeight - node.scrollTop - node.clientHeight > 2);
  }, []);
  useEffect(() => {
    if (!toolsOpen) return undefined;
    const frame = requestAnimationFrame(syncMenuOverflow);
    const node = dropdownRef.current;
    const observer =
      node && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMenuOverflow) : null;
    if (node) observer?.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [toolsOpen, syncMenuOverflow, mobile]);
  const images = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const addImages = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!selected.length) {
      /* The picker's change fired empty — observed on OEM browsers that
         resolve a chosen file asynchronously and never deliver it. Say so
         instead of failing silently. */
      toast({
        tone: 'error',
        message: t({ en: 'No file came through — try again', zh: '没有接收到文件，请重试' }),
      });
      return;
    }
    void Promise.allSettled(selected.map((file) => aui.composer.addAttachment(file)));
  };
  /* The persistent input beats ComposerPrimitive.AddAttachment's ephemeral
     one: while a mobile file picker has the tab backgrounded, focus refetches
     can rebuild the composer scope and the primitive's generation guard then
     drops the selection with no card and no error — the exact "nothing
     happened" report. This input stays mounted for the whole pick. */
  const openFilePicker = useCallback(() => files.current?.click(), []);
  useHotkeys(
    [
      [
        'mod+U',
        (event) => {
          if (incognito || event.isComposing || hasVisibleModal()) return;
          event.preventDefault();
          openFilePicker();
        },
        { preventDefault: false },
      ],
    ],
    [],
  );
  const uploadShortcut =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform) ? '⌘U' : 'Ctrl+U';
  const menuText = (label: string, hint?: string) => (
    <span className={styles.menuText}>
      <span className={styles.menuRowTitle}>{label}</span>
      {hint && (
        <span className={styles.menuRowHint} aria-hidden>
          {hint}
        </span>
      )}
    </span>
  );
  /* Use Mantine's actual radio role. Clicking the active mode again clears it. */
  const preset = (id: (typeof MODE_PRESETS)[number]['id']) => {
    const item = MODE_PRESETS.find((entry) => entry.id === id)!;
    const instruction = t(item.instruction);
    const active = presetForDirective(directive) === item;
    return (
      <Menu.RadioItem
        key={item.id}
        data-preset={item.id}
        value={item.id}
        checked={active}
        closeMenuOnClick
        onClick={() => {
          setDirective(active ? null : instruction);
          if (!mobile)
            requestAnimationFrame(() =>
              toolsTrigger.current
                ?.closest('[data-composer-root]')
                ?.querySelector('textarea')
                ?.focus(),
            );
        }}
      >
        <span className={styles.menuRow}>
          <item.Icon size={20} />
          {menuText(t(item.label), 'hint' in item ? t(item.hint) : undefined)}
        </span>
      </Menu.RadioItem>
    );
  };
  const libraryItem = (
    <Menu.Item onClick={show} leftSection={<StackIcon size={20} />} disabled={incognito}>
      {menuText(
        mobile
          ? t({ en: 'Add from library', zh: '从资料空间添加' })
          : t({ en: 'Add library files', zh: '添加资料空间文件' }),
        mobile
          ? t({ en: 'Search files', zh: '搜索文件' })
          : t({ en: 'Browse and search your files', zh: '浏览并搜索你的文件' }),
      )}
    </Menu.Item>
  );

  return (
    <>
      <input
        type="file"
        ref={images}
        className={styles.fileInput}
        tabIndex={-1}
        accept="image/*"
        multiple
        onChange={(event) => void addImages(event)}
      />
      <input
        type="file"
        ref={camera}
        className={styles.fileInput}
        tabIndex={-1}
        accept="image/*"
        capture="environment"
        onChange={(event) => void addImages(event)}
      />
      <input
        type="file"
        ref={files}
        className={styles.fileInput}
        tabIndex={-1}
        multiple
        onChange={(event) => void addImages(event)}
      />
      <Menu
        position={openBelow ? 'bottom-start' : 'top-start'}
        floatingStrategy={mobile ? 'fixed' : 'absolute'}
        alignItemsLabels="none"
        checkIcon={<CheckIcon size={16} aria-hidden />}
        opened={toolsOpen}
        onChange={setToolsOpen}
        offset={{ ...menuOffset, crossAxis: mobile ? -4 : menuOffset.crossAxis }}
        transitionProps={{
          transition: toolsTransition,
          duration: reduceMotion ? 0 : motion.overlay,
          exitDuration: reduceMotion ? 0 : 120,
          timingFunction: 'var(--sc-ease-out)',
        }}
        onOpen={() => {
          const trigger = toolsTrigger.current;
          const composer = trigger?.closest('[data-composer-root]');
          if (trigger && composer) {
            const button = trigger.getBoundingClientRect();
            const field = composer.getBoundingClientRect();
            setMenuOffset({
              mainAxis: (openBelow ? field.bottom - button.bottom : button.top - field.top) + 4,
              crossAxis: field.left - button.left,
            });
          }
        }}
        middlewares={{
          flip: false,
          shift: { padding: 16 },
          size: {
            padding: mobile ? { top: 52, bottom: 12 } : 12,
            apply: ({ availableHeight, availableWidth, elements }) => {
              const width = toolsTrigger.current
                ?.closest('[data-composer-root]')
                ?.getBoundingClientRect().width;
              if (width) {
                const fitted = mobile ? width : Math.min(width, Math.max(0, availableWidth));
                elements.floating.style.width = `${fitted}px`;
              }
              elements.floating.style.setProperty(
                '--tool-menu-available',
                `${Math.max(0, availableHeight)}px`,
              );
            },
          },
        }}
        width="min(calc(100vw - 2rem), var(--sc-content-width))"
        classNames={{
          dropdown: `${styles.composerMenu} ${styles.toolsMenu}`,
          itemIndicator: styles.menuChecked,
        }}
        withInitialFocusPlaceholder={!mobile}
        styles={{
          dropdown: mobile
            ? {
                backgroundColor: 'var(--sc-phone-menu, var(--sc-float))',
                borderColor: 'var(--sc-phone-editor-edge, var(--sc-line))',
                boxShadow: '0 3px 12px rgb(0 0 0 / 12%)',
              }
            : {
                backgroundColor: 'var(--sc-desktop-menu, var(--sc-panel))',
                borderColor: 'var(--sc-composer-line)',
              },
        }}
      >
        <Menu.Target>
          <SdkButton
            ref={toolsTrigger}
            color="secondary"
            variant="ghost"
            size="lg"
            uniform
            pill
            className={styles.composerIconButton}
            aria-label={t({ en: 'Tools and attachments', zh: '工具与附件' })}
          >
            <PlusIcon size={20} />
          </SdkButton>
        </Menu.Target>
        <Menu.Dropdown
          ref={dropdownRef}
          inert={!toolsOpen}
          data-composer-popup
          data-overflow={menuOverflow || undefined}
          onScroll={syncMenuOverflow}
        >
          <div className={styles.toolsGroup} role="group" aria-label={t({ en: 'Add', zh: '添加' })}>
            <Menu.Label>{t({ en: 'Add', zh: '添加' })}</Menu.Label>
            {mobile ? (
              <>
                <div
                  className={styles.deviceTools}
                  role="group"
                  aria-label={t({ en: 'Add from device', zh: '从设备添加' })}
                >
                  <Menu.Item
                    leftSection={<PhotosIcon size={20} />}
                    disabled={incognito}
                    onClick={() => images.current?.click()}
                  >
                    {t({ en: 'Photos', zh: '照片' })}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<PaperclipIcon size={20} />}
                    disabled={incognito}
                    onClick={openFilePicker}
                  >
                    {t({ en: 'Files', zh: '文件' })}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<CameraIcon size={20} />}
                    disabled={incognito}
                    onClick={() => camera.current?.click()}
                  >
                    {t({ en: 'Camera', zh: '相机' })}
                  </Menu.Item>
                </div>
                {libraryItem}
              </>
            ) : (
              <div className={styles.toolsGrid}>
                <Menu.Item
                  leftSection={<PaperclipIcon size={20} />}
                  disabled={incognito}
                  onClick={openFilePicker}
                >
                  <span className={styles.menuRow}>
                    {menuText(
                      t({ en: 'Add photos and files', zh: '添加照片和文件' }),
                      t({ en: 'Upload from your computer', zh: '从计算机上传' }),
                    )}
                    <kbd className={styles.menuKbd}>{uploadShortcut}</kbd>
                  </span>
                </Menu.Item>
                {libraryItem}
              </div>
            )}
          </div>
          <Menu.Divider />
          <div
            className={styles.toolsGroup}
            role="group"
            aria-label={t({ en: 'Create', zh: '创建' })}
          >
            <Menu.Label>{t({ en: 'Create', zh: '创建' })}</Menu.Label>
            <div className={styles.toolsGrid}>
              {preset('image')}
              {preset('write')}
              {preset('site')}
              <Menu.Item leftSection={<FileTextIcon size={20} />} onClick={onOpenCanvas}>
                {menuText(
                  t({ en: 'Canvas', zh: '草稿画布' }),
                  t({ en: 'Scratchpad', zh: '草稿纸' }),
                )}
              </Menu.Item>
            </div>
          </div>
          <Menu.Divider />
          <div
            className={styles.toolsGroup}
            role="group"
            aria-label={t({ en: 'Learn and research', zh: '学习与调研' })}
          >
            <Menu.Label>{t({ en: 'Learn and research', zh: '学习与调研' })}</Menu.Label>
            <div className={styles.toolsGrid}>
              {preset('study')}
              <Menu.CheckboxItem
                checked={research}
                closeMenuOnClick
                disabled={incognito}
                onChange={(checked) => {
                  setDirective(checked ? t(RESEARCH_MODE) : null);
                  if (checked)
                    window.requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')
                        ?.focus(),
                    );
                }}
              >
                <span className={styles.menuRow}>
                  <ResearchIcon size={20} className={styles.menuAccentGlyph} />
                  {menuText(
                    t({ en: 'Deep research', zh: '深度调研' }),
                    mobile
                      ? t({ en: 'Detailed report', zh: '详细报告' })
                      : t({ en: 'Get a detailed report', zh: '获取详细报告' }),
                  )}
                </span>
              </Menu.CheckboxItem>
              {preset('analyze')}
              {preset('explore')}
              <Menu.Item
                component={Link}
                to="/exam"
                state={examContext ? { examContext } : undefined}
                leftSection={<ExamsIcon size={20} />}
              >
                {menuText(
                  t({ en: 'Practice exam', zh: '练习考试' }),
                  examContext?.source === 'draft'
                    ? t({ en: 'From draft', zh: '用草稿出题' })
                    : examContext?.source === 'reply'
                      ? t({ en: 'Latest reply', zh: '围绕回答' })
                      : t({ en: 'Scored quiz', zh: '评分练习' }),
                )}
              </Menu.Item>
            </div>
          </div>
          <Menu.Divider />
          <div
            className={styles.toolsGroup}
            role="group"
            aria-label={t({ en: 'Projects and apps', zh: '项目与应用' })}
          >
            <Menu.Label>{t({ en: 'Projects and apps', zh: '项目与应用' })}</Menu.Label>
            <div className={styles.toolsGrid}>
              <Menu.Item
                component={Link}
                to="/projects"
                leftSection={<ProjectsIcon size={20} />}
                disabled={incognito}
              >
                {menuText(
                  t({ en: 'Work in a project', zh: '在项目中工作' }),
                  t({ en: 'Organize chats', zh: '整理对话' }),
                )}
              </Menu.Item>
              {mobile && (
                <Menu.Item leftSection={<MoreAppsIcon size={20} />} onClick={onWorkspace}>
                  {t({ en: 'Files, web and plugins', zh: '文件、网页与插件' })}
                </Menu.Item>
              )}
              <Menu.Item leftSection={<PluginsIcon size={20} />} onClick={onOpenConnectors}>
                {menuText(
                  t({ en: 'Connected apps', zh: '已连接的应用' }),
                  t({ en: 'Context', zh: '上下文' }),
                )}
              </Menu.Item>
              <Menu.Item leftSection={<TextIcon size={20} />} onClick={onOpenTemplates}>
                {menuText(
                  t({ en: 'Prompt templates', zh: '提示词模板' }),
                  t({ en: 'Reusable', zh: '可复用' }),
                )}
              </Menu.Item>
            </div>
          </div>
        </Menu.Dropdown>
      </Menu>
      <AttachmentLibraryPicker
        userId={userId}
        opened={open && !incognito}
        onClose={close}
        onAdd={addLibraryFile}
      />
    </>
  );
}

type ShareVisibility = 'unlisted' | 'private';

function ShareConversation({
  id,
  open,
  close,
}: Readonly<{ id: string; open: boolean; close: () => void }>) {
  const t = useLanguage();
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
        return api<{ token: string; visibility: string }>(route, {
          method: 'POST',
          body: JSON.stringify({ visibility }),
        });
      }
      await api(route, { method: 'DELETE' });
      return { token: null, visibility: 'private' };
    },
    onSuccess: (record) => client.setQueryData(queryKey, record),
  });
  /* POST is an upsert that always mints a fresh token, so "replace" rotates
     the link in one call — the previous URL stops working immediately. */
  const replace = useMutation({
    mutationFn: () =>
      api<{ token: string; visibility: string }>(route, {
        method: 'POST',
        body: JSON.stringify({
          visibility: share.data?.visibility === 'private' ? 'private' : 'unlisted',
        }),
      }),
    onSuccess: (record) => {
      client.setQueryData(queryKey, record);
      void copy(new URL(`/a/${encodeURIComponent(record.token)}`, window.location.href).href);
    },
  });
  const title = t({ en: 'Share conversation', zh: '分享对话' });
  const token = share.data?.token;
  const href = token ? `/a/${encodeURIComponent(token)}` : null;
  const accessDescription =
    share.data?.visibility === 'private'
      ? t({ en: 'Only you can use this link.', zh: '只有你可以使用这个链接。' })
      : t({
          en: 'Anyone with the link can view this conversation.',
          zh: '任何拥有链接的人都可以查看此对话。',
        });
  let copyLabel = t({ en: 'Copy link', zh: '复制链接' });
  if (status === 'copied') copyLabel = t({ en: 'Copied', zh: '已复制' });
  else if (status === 'failed') copyLabel = t({ en: 'Copy failed', zh: '复制失败' });
  const chooseVisibility = (value: string) =>
    setVisibility(value === 'private' ? 'private' : 'unlisted');
  const busy = change.isPending || replace.isPending;
  return (
    <Modal
      opened={open}
      onClose={close}
      title={title}
      aria-label={title}
      size={400}
      padding={24}
      styles={{ header: { marginBottom: 0, paddingBottom: 'var(--sc-sp-3)' } }}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
    >
      <Stack gap="md">
        {share.isPending && (
          <BrandLoading
            size={18}
            label={t({ en: 'Loading share settings', zh: '正在加载分享设置' })}
          />
        )}
        {(share.error || change.error || replace.error) && (
          <Alert color="red">
            {share.error?.message ?? change.error?.message ?? replace.error?.message}
          </Alert>
        )}
        {href ? (
          <>
            <Text size="sm" c="dimmed">
              {accessDescription}
            </Text>
            <Group justify="space-between" wrap="nowrap" gap="xs" className={styles.shareLinkRow}>
              <Anchor
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.openShare}
              >
                <LinkIcon size={18} aria-hidden />
                {t({ en: 'Open share link', zh: '打开分享链接' })}
                <ExternalLinkIcon size={14} aria-hidden />
              </Anchor>
              <Menu position="bottom-end" width={192}>
                <Menu.Target>
                  <IconButton aria-label={t({ en: 'Manage link', zh: '管理链接' })} loading={busy}>
                    <MoreActionsIcon size={20} />
                  </IconButton>
                </Menu.Target>
                <Menu.Dropdown className={styles.messageActionMenu}>
                  <Menu.Item
                    leftSection={<ReloadIcon size={16} />}
                    disabled={busy}
                    onClick={() => replace.mutate()}
                  >
                    {t({ en: 'Replace link', zh: '替换链接' })}
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Item
                    leftSection={<TrashIcon size={16} />}
                    disabled={busy}
                    className="scTextDanger"
                    onClick={() => change.mutate(false)}
                  >
                    {t({ en: 'Revoke link', zh: '撤销链接' })}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
            <SdkButton
              color="primary"
              size="lg"
              block
              disabled={busy}
              onClick={() => void copy(new URL(href, window.location.href).href)}
            >
              {status === 'copied' ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
              <span aria-live="polite">{copyLabel}</span>
            </SdkButton>
          </>
        ) : (
          share.data && (
            <>
              <Radio.Group
                className={styles.shareVisibility}
                label={t({ en: 'Link access', zh: '链接访问权限' })}
                value={visibility}
                onChange={(value) => chooseVisibility(value)}
              >
                <Stack gap="lg" mt="sm">
                  <Radio
                    size="xs"
                    value="unlisted"
                    label={t({ en: 'Anyone with the link', zh: '任何拥有链接的人' })}
                    description={t({
                      en: 'No sign-in required. Anyone who has the link can view this conversation.',
                      zh: '无需登录。任何拥有链接的人都可以查看此对话。',
                    })}
                  />
                  <Radio
                    size="xs"
                    value="private"
                    label={t({ en: 'Only you', zh: '仅自己' })}
                    description={t({
                      en: 'Sign in to your account to view this conversation through the link.',
                      zh: '仍可通过链接打开此对话，但需要先登录你的账户。',
                    })}
                  />
                </Stack>
              </Radio.Group>
              <Group justify="flex-end" mt="xs" className={styles.shareActions}>
                <SdkButton
                  color="primary"
                  size="sm"
                  loading={change.isPending}
                  onClick={() => change.mutate(true)}
                >
                  {t({ en: 'Create share link', zh: '创建分享链接' })}
                </SdkButton>
              </Group>
            </>
          )
        )}
      </Stack>
    </Modal>
  );
}
