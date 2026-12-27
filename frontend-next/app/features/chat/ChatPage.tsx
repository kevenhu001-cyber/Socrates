import { buttonVariants } from '@heroui/styles';
import { Kbd } from '@heroui/react/kbd';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';
import {
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  ThreadPrimitive,
  useAui,
  useAuiEvent,
  useAuiState,
  useThreadViewportStore,
} from '@assistant-ui/react';

import { Drawer } from '../../ui/Drawer';
import { Menu } from '../../ui/Menu';
import { Alert } from '../../ui/Alert';
import { ButtonLink } from '../../ui/Button';
import { Radio } from '../../ui/ChoiceControls';
import { Textarea } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';

import { Disclosure } from '@heroui/react/disclosure';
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
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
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
import { platformShortcut } from '../../lib/shortcut';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { Skeleton } from '../../ui/Skeleton';
import { toast } from '../../ui/toast';
import { shouldReduceMotion } from '../../lib/motionPreference';
import { motion } from '../../lib/theme';
import { HistoryReveal } from './HistoryReveal';
import { IconButton } from '../../ui/IconButton';
import { Spinner } from '../../ui/Spinner';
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
  changeMode,
  ComposerModelControls,
  HeaderModelSelector,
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
import homeUi from './homeSuggestions.module.css';
import { TemplatesManager, useSlashTemplates } from './composerTools';
import { ResearchTimeline } from './ResearchExperience';
import { isResearchDirective, RESEARCH_MODE } from './researchMode';
import { ConnectorIcon, ComposerConnectors } from './ComposerConnectors';
import { useConversation, type QueuedPrompt } from './useConversation';
import { useSendAnchor } from './useSendAnchor';
import { useIncognito } from './incognito';
import { conversationQuery } from './sessionQueries';
import { fetchProjects } from '../projects/api';
import { ShareConversationContext, type MessageActionHandlers } from './sessionContext';
import {
  CopyIcon,
  ExternalLinkIcon,
  TrashIcon,
  MoreActionsIcon,
  BranchIcon,
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  CollapseArrowsIcon,
  DiagramIcon,
  ExamsIcon,
  GearIcon,
  ExpandArrowsIcon,
  FileTextIcon,
  ImageIcon,
  IncognitoIcon,
  LinkIcon,
  ListIcon,
  MoreAppsIcon,
  NewChatIcon,
  NotebookIcon,
  PaperclipIcon,
  PencilIcon,
  PhotosIcon,
  PluginsIcon,
  ComposerPlusIcon,
  ProjectsIcon,
  ReloadIcon,
  ResearchIcon,
  SearchIcon,
  ComposerSendIcon,
  ShareIcon,
  ProjectScopeIcon,
  StackIcon,
  StopIcon,
  TextIcon,
  WorkspaceIcon,
  XmarkIcon,
  ImageCreateColorIcon,
  ResearchTelescopeColorIcon,
  CanvasScribbleColorIcon,
} from '../../ui/icons';
import styles from './chat.module.css';
import menuStyles from './composerMenus.module.css';
import composerUi from './composerUi.module.css';

const sendButtonClass = buttonVariants({
  isIconOnly: true,
  className: styles.sendButton,
});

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

type ChatRouteState = {
  composePrompt?: unknown;
  incognitoComposePrompt?: unknown;
  composeSend?: unknown;
  adoptedFrom?: unknown;
  newDraft?: boolean;
  redoMistakeId?: unknown;
} | null;

function chatRouteEntry(routeState: ChatRouteState, incognito: boolean) {
  const standardPrompt =
    typeof routeState?.composePrompt === 'string' ? routeState.composePrompt : undefined;
  const incognitoPrompt =
    typeof routeState?.incognitoComposePrompt === 'string'
      ? routeState.incognitoComposePrompt
      : undefined;
  return {
    initialPrompt: incognito && incognitoPrompt ? incognitoPrompt : standardPrompt,
    initialAutoSend: routeState?.composeSend === true,
    redoMistakeId:
      typeof routeState?.redoMistakeId === 'string' ? routeState.redoMistakeId : undefined,
    adoptedFrom:
      typeof routeState?.adoptedFrom === 'string' ? routeState.adoptedFrom : undefined,
    newDraft: routeState?.newDraft === true,
  };
}

function revealPhase(loading: boolean, hasHistory: boolean): 'loading' | 'measuring' | 'ready' {
  if (loading) return 'loading';
  return hasHistory ? 'measuring' : 'ready';
}

function conversationKeyFor(
  chatId: string | undefined,
  adoptedFrom: string | undefined,
  incognito: boolean,
  baseKey: string,
): string {
  return chatId && adoptedFrom && !incognito ? adoptedFrom : baseKey;
}

export default function ChatPage() {
  const chatId = useMatch('/chat/:chatId')?.params.chatId;
  const [search] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as ChatRouteState;
  /* Toggling incognito re-keys the conversation: both directions reset to a
     fresh ephemeral (or fresh standard) draft, never carrying content across. */
  const incognito = useIncognito((state) => state.on);
  const { initialPrompt, initialAutoSend, redoMistakeId, adoptedFrom, newDraft } =
    chatRouteEntry(routeState, incognito);
  const account = useAccount();
  const t = useLanguage();
  const [draftGen, setDraftGen] = useState(0);
  const draftRoute = newDraft ? location.key : location.pathname;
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
    void Promise.resolve(
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null }),
    );
  }, [initialPrompt, location.pathname, location.search, navigate]);

  if (!account.data) {
    return (
      <div className={styles.guestHome}>
        <HomeTitle />
        <ButtonLink
          as={Link}
          to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`}
        >
          {t({ en: 'Sign in to start', zh: '登录以开始' })}
        </ButtonLink>
      </div>
    );
  }
  if (session.error)
    return (
      <div className="flex items-center justify-center" style={{ padding: '1rem', height: '100%' }}>
        <Alert color="red">{session.error.message}</Alert>
      </div>
    );
  const draftKey = `${search.get('project') ?? 'new'}#${draftGen}`;
  const baseKey = `${account.data.id}:${chatId ?? draftKey}:${incognito ? 'incognito' : 'standard'}`;
  const conversationKey = conversationKeyFor(chatId, adoptedFrom, incognito, baseKey);
  const loading = Boolean(chatId && session.isPending);
  const detail = incognito ? undefined : session.data;
  const hasHistory = detail?.messages?.some(isVisibleMessage);
  const phase = revealPhase(loading, Boolean(hasHistory));
  return (
    <HistoryReveal key={conversationKey} phase={phase}>
      {!loading && (
        <Conversation
          conversationKey={conversationKey}
          session={detail}
          userId={account.data.id}
          projectId={
            incognito ? undefined : (detail?.projectId ?? search.get('project') ?? undefined)
          }
          initialPrompt={initialPrompt}
          initialAutoSend={initialAutoSend}
          redoMistakeId={redoMistakeId}
        />
      )}
    </HistoryReveal>
  );
}

// Remember the transition on the mounted node. Clearing the temporary root
// marker must not restart its CSS entrance once the snapshot disappears.
function markModeEntrance(node: HTMLElement | null) {
  if (node && document.documentElement.dataset.chatMotion) node.dataset.modeEntrance = 'true';
}

function HomeTitle({ signedIn = false }: Readonly<{ signedIn?: boolean }>) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const invitation =
    signedIn && mode === 'tutor'
      ? t({ en: 'What can I help you learn?', zh: '我能帮你学些什么？' })
      : t({ en: 'What can I help with?', zh: '我能帮你做什么？' });
  return (
    <div className={styles.homeGreeting}>
      <Typography.Heading
        level={1}
        className={styles.homeTitle}
        key={invitation}
        ref={markModeEntrance}
      >
        {invitation}
      </Typography.Heading>
    </div>
  );
}

function HomeActionSuggestions() {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const insertPrompt = (prompt: string) => {
    document.dispatchEvent(new CustomEvent('socrates:compose-prompt', { detail: { prompt } }));
  };
  const actions = [
    {
      tone: 'write',
      label: t({ en: 'Help me write', zh: '帮我写作' }),
      prompt: t({
        en: 'Help me write a clear, polished draft about ',
        zh: '帮我写一份清晰、完善的初稿，主题是',
      }),
      Icon: PencilIcon,
    },
    {
      tone: 'image',
      label: t({ en: 'Generate an image', zh: '生成图像' }),
      prompt: t({ en: 'Create an image of ', zh: '请生成一张关于以下内容的图片：' }),
      Icon: ImageCreateColorIcon,
    },
    {
      tone: 'summarize',
      label: t({ en: 'Summarize text', zh: '总结文本' }),
      prompt: t({
        en: 'Summarize the key points in this text: ',
        zh: '请总结这段文本的重点：',
      }),
      Icon: TextIcon,
    },
    {
      tone: 'analyze',
      label: t({ en: 'Analyze image', zh: '分析图片' }),
      prompt: t({
        en: 'Analyze the image I attach and describe its key details.',
        zh: '请分析我附上的图片，并说明其中的关键信息。',
      }),
      Icon: ImageIcon,
    },
  ];
  const mobileActions = [
    {
      label: t({ en: 'Website content audit', zh: '网站内容审查' }),
      description: t({ en: 'Structure for clarity', zh: '梳理结构与表达' }),
      prompt: t({
        en: 'Review the website content I share for clarity, structure, tone, and accessibility.',
        zh: '请从清晰度、结构、语气和无障碍角度审查我提供的网站内容。',
      }),
    },
    {
      label: t({ en: 'Weekly performance report', zh: '每周表现报告' }),
      description: t({ en: 'Summarize key metrics', zh: '总结关键指标' }),
      prompt: t({
        en: 'Summarize the weekly performance data I share and highlight the key metrics and trends.',
        zh: '请总结我提供的每周表现数据，并突出关键指标和趋势。',
      }),
    },
  ];

  return (
    <div
      className={homeUi.suggestions}
      role="group"
      aria-label={t({ en: 'Suggested prompts', zh: '推荐提示' })}
    >
      <div className={homeUi.desktopActions}>
        {actions.map(({ tone, label, prompt, Icon }) => (
          <HeroButton
            key={tone}
            variant="outline"
            size="sm"
            className={homeUi.action}
            data-tone={tone}
            onPress={() => insertPrompt(prompt)}
          >
            <Icon size={16} aria-hidden />
            <span>{label}</span>
          </HeroButton>
        ))}
        <Menu position="top">
          <Menu.Target>
            <button type="button" className={homeUi.moreAction}>
              {t({ en: 'More', zh: '更多' })}
            </button>
          </Menu.Target>
          <Menu.Dropdown className={styles.messageActionMenu} data-conversation-menu>
            <Menu.Item leftSection={<ResearchIcon size={16} />} onClick={() => insertPrompt(t({ en: 'Research this topic and summarize the most useful findings: ', zh: '请研究这个主题，并总结最有用的发现：' }))}>
              {t({ en: 'Research a topic', zh: '调研主题' })}
            </Menu.Item>
            <Menu.Item leftSection={<NotebookIcon size={16} />} onClick={() => insertPrompt(t({ en: 'Help me make a focused study plan for ', zh: '请帮我制定一份重点明确的学习计划，主题是' }))}>
              {t({ en: 'Make a study plan', zh: '制定学习计划' })}
            </Menu.Item>
            <Menu.Item leftSection={<ProjectsIcon size={16} />} onClick={() => insertPrompt(t({ en: 'Help me break this project into clear steps: ', zh: '请帮我把这个项目拆分成清晰的步骤：' }))}>
              {t({ en: 'Plan a project', zh: '规划项目' })}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Label className={homeUi.modeLabel}>
              {t({ en: 'Conversation mode', zh: '对话模式' })}
            </Menu.Label>
            <Menu.RadioGroup
              aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}
              value={mode}
              onChange={(value) => {
                if (value === 'chat' || value === 'tutor') changeMode(value, 'menu');
              }}
            >
              <Menu.Item value="chat">{t({ en: 'Chat', zh: '聊天' })}</Menu.Item>
              <Menu.Item value="tutor">{t({ en: 'Tutor', zh: '辅导' })}</Menu.Item>
            </Menu.RadioGroup>
            <Menu.Divider />
            <Menu.Item component={Link} to="/settings/models" leftSection={<GearIcon size={16} />}>
              {t({ en: 'Manage models', zh: '管理模型' })}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <div className={homeUi.mobileActions}>
        {mobileActions.map(({ label, description, prompt }) => (
          <button
            type="button"
            className={homeUi.mobileAction}
            key={label}
            onClick={() => insertPrompt(prompt)}
          >
            <span>{label}</span>
            <span>{description}</span>
          </button>
        ))}
      </div>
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
  const findBase = t({ en: 'Find in conversation', zh: '查找对话内容' });
  const findLabel = mobile ? findBase : `${findBase} (${platformShortcut('Ctrl+F')})`;
  const newChatLabel = t({ en: 'New chat', zh: '新对话' });
  const shareLabel = t({ en: 'Share this conversation', zh: '分享此对话' });
  const workspaceLabel = workspaceOpen
    ? t({ en: 'Close workspace', zh: '关闭工作区' })
    : t({ en: 'Open workspace', zh: '展开工作区' });
  const incognitoLabel = t({ en: 'Incognito chat', zh: '隐秘聊天' });
  const workspaceButton = (
    <IconButton
      ref={mobile ? undefined : workspaceTriggerRef}
      label={workspaceLabel}
      tooltip={workspaceLabel}
      aria-expanded={workspaceOpen}
      onClick={onWorkspace}
    >
      <WorkspaceIcon size={20} />
    </IconButton>
  );
  const findButton = (
    <IconButton
      ref={setFindButton}
      label={findLabel}
      tooltip={findLabel}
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
          <IconButton
            label={incognitoLabel}
            tooltip={incognitoLabel}
            aria-pressed={incognito}
            onClick={() => useIncognito.getState().setIncognito(!incognito)}
          >
            <IncognitoIcon size={20} />
          </IconButton>
          {/* The tools menu opens the workspace on phones. Keep its close action here. */}
          {workspaceOpen && workspaceButton}
          {outputsButton}
        </>,
        mobileHeaderSlot,
      );
    return createPortal(
      <>
        <Typography.Heading level={1} className={styles.mobileThreadTitle}>
          {title}
        </Typography.Heading>
        <div className={styles.mobileThreadBar} data-thread-actions>
          <HeaderModelSelector />
          <IconButton
            className={styles.threadNewChat}
            label={newChatLabel}
            tooltip={newChatLabel}
            onClick={() => {
              void Promise.resolve(
                navigate('/', { state: { newDraft: true }, viewTransition: true }),
              );
            }}
          >
            <NewChatIcon size={16} />
          </IconButton>
          <Menu position="bottom-end" width={244}>
            <Menu.Target>
              <button
                type="button"
                ref={setFindButton}
                className={styles.mobileThreadTitleButton}
                aria-label={t({ en: 'Conversation options', zh: '对话选项' })}
              >
                <MoreActionsIcon size={20} aria-hidden />
              </button>
            </Menu.Target>
            <Menu.Dropdown className={styles.messageActionMenu} data-conversation-menu>
              <Menu.Label className={styles.threadMenuTitle}>
                <Typography.Paragraph
                  size="sm"
                  style={{
                    display: '-webkit-box',
                    overflow: 'hidden',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: 2,
                  }}
                >
                  {title}
                </Typography.Paragraph>
              </Menu.Label>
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
          {outputsButton && <span className={styles.mobileThreadTrail}>{outputsButton}</span>}
        </div>
      </>,
      mobileHeaderSlot,
    );
  }
  return (
    <header className={styles.threadHeader} data-chat-header>
      {!session && (
        <div
          className={['flex items-center', styles.threadActions].filter(Boolean).join(' ')}
          style={{ gap: 4, flexWrap: 'nowrap' }}
        >
          <IconButton
            label={incognitoLabel}
            tooltip={incognitoLabel}
            aria-pressed={incognito}
            onClick={() => useIncognito.getState().setIncognito(!incognito)}
          >
            <IncognitoIcon size={20} />
          </IconButton>
          {workspaceButton}
          {outputsButton}
        </div>
      )}
      {session && (
        <>
          <Typography.Heading level={1} className={styles.threadTitle}>
            <Menu position="bottom-start" width={244}>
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
                  rightSection={
                    <span aria-hidden className="text-muted text-xs">
                      {platformShortcut('Ctrl+Shift+O')}
                    </span>
                  }
                  onClick={() => {
                    void Promise.resolve(
                      navigate('/', { state: { newDraft: true }, viewTransition: true }),
                    );
                  }}
                >
                  {newChatLabel}
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item
                  leftSection={<SearchIcon size={16} />}
                  rightSection={
                    <span aria-hidden className="text-muted text-xs">
                      {platformShortcut('Ctrl+F')}
                    </span>
                  }
                  onClick={onFind}
                >
                  {findBase}
                </Menu.Item>
                {showShare && (
                  <Menu.Item leftSection={<ShareIcon size={16} />} onClick={showShare}>
                    {shareLabel}
                  </Menu.Item>
                )}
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
          </Typography.Heading>
          <div
            className={['flex items-center', styles.threadActions].filter(Boolean).join(' ')}
            style={{ gap: 4, flexWrap: 'nowrap' }}
          >
            {workspaceButton}
            {findButton}
            {outputsButton}
            {showShare && (
              <IconButton
                label={shareLabel}
                tooltip={shareLabel}
                onClick={showShare}
              >
                <ShareIcon size={20} />
              </IconButton>
            )}
          </div>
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

/** Publish the viewport store's own scrollToBottom so the send anchor can hand
 *  follow-bottom back to assistant-ui once the answer fills the reserved space. */
function ViewportScrollBridge({
  target,
}: Readonly<{ target: RefObject<((behavior?: ScrollBehavior) => void) | null> }>) {
  const store = useThreadViewportStore();
  useEffect(() => {
    target.current = (behavior: ScrollBehavior = 'smooth') => {
      store.getState().scrollToBottom({ behavior });
    };
    return () => {
      target.current = null;
    };
  }, [store, target]);
  return null;
}

function overlayPanel(
  workspaceOpen: boolean,
  workspaceExpanded: boolean,
  canvasOpened: boolean,
): 'workspace-expanded' | 'workspace' | 'draft' | undefined {
  if (workspaceOpen) return workspaceExpanded ? 'workspace-expanded' : 'workspace';
  return canvasOpened ? 'draft' : undefined;
}

function ConversationSidePanel({
  previewFile,
  onClosePreview,
  workspaceOpen,
  closeWorkspace,
  workspaceExpanded,
  expandWorkspace,
  outputs,
  conversation,
  aui,
  dock,
  userId,
  canvasOpened,
  closeCanvas,
  canvasText,
  changeCanvas,
  canvasSaved,
  saving,
  saveError,
  incognito,
  onAsk,
  onSave,
}: Readonly<{
  previewFile: ConversationFile | null;
  onClosePreview: () => void;
  workspaceOpen: boolean;
  closeWorkspace: () => void;
  workspaceExpanded: boolean;
  expandWorkspace: (value: boolean) => void;
  outputs: ReturnType<typeof conversationOutputs>;
  conversation: ReturnType<typeof useConversation>;
  aui: ReturnType<typeof useAui>;
  dock: RefObject<HTMLDivElement | null>;
  userId: string;
  canvasOpened: boolean;
  closeCanvas: () => void;
  canvasText: string;
  changeCanvas: (value: string) => void;
  canvasSaved: boolean;
  saving: boolean;
  saveError: Error | null;
  incognito: boolean;
  onAsk: () => void;
  onSave: () => void;
}>) {
  if (previewFile) {
    return <ConversationFileDock file={previewFile} onClose={onClosePreview} />;
  }
  if (workspaceOpen) {
    return (
      <Suspense fallback={<div className={styles.canvasTrack} />}>
        <Workbench
          key={userId}
          close={closeWorkspace}
          expanded={workspaceExpanded}
          setExpanded={expandWorkspace}
          outputs={outputs}
          selected={conversation.selectedConnectors}
          toggle={conversation.toggleConnector}
          attach={(file) =>
            conversation.addLibraryFile({
              id: file.id,
              fileId: file.id,
              name: file.name,
              mime: file.mimeType ?? 'application/octet-stream',
              size: file.size ?? 0,
              kind: file.kind,
            })
          }
          cite={async (text, image) => {
            if (image) await aui.composer.addAttachment(image);
            const root = dock.current?.querySelector('[data-composer-root]') ?? null;
            const current = root?.querySelector('textarea')?.value;
            const next = current ? current + '\n\n' + text : text;
            setComposerText(root, next);
            requestAnimationFrame(() => {
              const input = root?.querySelector('textarea');
              input?.focus({ preventScroll: true });
              input?.setSelectionRange(next.length, next.length);
            });
          }}
        />
      </Suspense>
    );
  }
  return (
    <CanvasPanel
      opened={canvasOpened}
      onClose={closeCanvas}
      text={canvasText}
      onChange={changeCanvas}
      saved={canvasSaved}
      saving={saving}
      saveError={saveError}
      incognito={incognito}
      onAsk={onAsk}
      onSave={onSave}
    />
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
  const t = useLanguage();
  const incognito = useIncognito((state) => state.on);
  const viewport = useRef<HTMLDivElement>(null);
  const viewportScrollToBottom = useRef<((behavior?: ScrollBehavior) => void) | null>(null);
  const dock = useRef<HTMLDivElement>(null);
  const homeDockBottom = useRef<number | null>(null);
  const isEmpty = useAuiState((state) => state.thread.isEmpty);
  const sessionId = conversation.activeSessionId ?? session?.id;
  const home = isEmpty && !sessionId;
  const draftKey =
    session?.id ?? conversation.activeSessionId ?? (projectId ? `project:${projectId}` : 'new');
  const findButtonRef = useRef<HTMLButtonElement | null>(null);
  const sendAnchorHolding = useSendAnchor({
    viewport,
    messages: conversation.visibleMessages,
    running: conversation.running,
    scrollToBottom: viewportScrollToBottom,
  });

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
  const [workspaceExpanded, expandWorkspace] = useState(false);
  const aui = useAui();
  const workspaceTrigger = useRef<HTMLButtonElement | null>(null);
  const [canvasOpened, canvasDisclosure] = useDisclosure(false);
  const canvasOrigin = useRef<HTMLElement | null>(null);
  const [previewFile, setPreviewFile] = useState<ConversationFile | null>(null);
  const previewOrigin = useRef<HTMLElement | null>(null);
  const outputs = useMemo(
    () => conversationOutputs(conversation.visibleMessages),
    [conversation.visibleMessages],
  );
  const openPreview = (file: ConversationFile, origin?: HTMLElement) => {
    const active = document.activeElement;
    previewOrigin.current =
      origin ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    workspace.close();
    expandWorkspace(false);
    canvasDisclosure.close();
    setPreviewFile(file);
  };
  const closePreview = () => {
    setPreviewFile(null);
    const target = previewOrigin.current;
    previewOrigin.current = null;
    if (target)
      window.requestAnimationFrame(() => {
        if (target.isConnected) target.focus({ preventScroll: true });
      });
  };
  const closeWorkspace = (restoreFocus = true) => {
    workspace.close();
    expandWorkspace(false);
    // The desktop dock is not a dialog; once its close button is removed,
    // return keyboard focus to the opener. The mobile drawer owns its focus.
    if (restoreFocus && workspaceTrigger.current) {
      window.requestAnimationFrame(() => workspaceTrigger.current?.focus({ preventScroll: true }));
    }
  };
  const openWorkspace = () => {
    setPreviewFile(null);
    canvasDisclosure.close();
    workspace.open();
  };
  const [canvasText, setCanvasText] = useState('');
  const [canvasSaved, setCanvasSaved] = useState(false);
  const canvasKey =
    !incognito && userId && draftKey ? `socrates-next-canvas:${userId}:${draftKey}` : null;
  const openCanvas = (origin?: HTMLElement | null) => {
    canvasOrigin.current = origin ?? workspaceTrigger.current;
    setPreviewFile(null);
    if (canvasKey) {
      try {
        setCanvasText(localStorage.getItem(canvasKey) ?? '');
      } catch {
        setCanvasText('');
      }
    }
    setCanvasSaved(false);
    workspace.close();
    expandWorkspace(false);
    canvasDisclosure.open();
  };
  const closeCanvas = () => {
    canvasDisclosure.close();
    const target = canvasOrigin.current;
    canvasOrigin.current = null;
    if (target)
      window.requestAnimationFrame(() => {
        if (target.isConnected) target.focus({ preventScroll: true });
      });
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
    if (home) {
      const measure = () => {
        homeDockBottom.current = element.getBoundingClientRect().bottom;
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      observer.observe(scrollport);
      return () => observer.disconnect();
    }
    // The same composer moves to the thread footer instead of losing its
    // editor, focus and open UI to a second independently mounted composer.
    const previous = homeDockBottom.current;
    homeDockBottom.current = null;
    if (previous == null || shouldReduceMotion()) return;
    // The field can shrink as the sent draft clears. Its lower edge is the
    // docking anchor, including on phones where the footer is already there.
    const delta = previous - element.getBoundingClientRect().bottom;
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
          getComputedStyle(target).getPropertyValue('--ease-in-out').trim() ||
          'cubic-bezier(.4, 0, .2, 1)',
      },
    );
    return () => flight.cancel();
  }, [home]);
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

  const panel = overlayPanel(workspaceOpen, workspaceExpanded, canvasOpened);
  return (
    <div className={styles.chatFrame} data-canvas={panel}>
      <ConversationDraft
        storageKey={`socrates-next-draft:${userId}:${draftKey}`}
        persistent={!incognito}
      />
      <ShareConversationContext.Provider value={shareId ? showShare : undefined}>
        <ThreadPrimitive.Root
          className={styles.thread}
          inert={Boolean(previewFile || (workspaceOpen && workspaceExpanded)) || undefined}
        >
          <ThreadHeader
            workspaceOpen={workspaceOpen}
            workspaceTriggerRef={workspaceTrigger}
            onWorkspace={workspaceOpen ? () => closeWorkspace() : openWorkspace}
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
            autoScroll={sendAnchorHolding ? false : undefined}
            scrollToBottomOnRunStart={false}
          >
            <ViewportScrollBridge target={viewportScrollToBottom} />
            {isEmpty ? (
              home && (
                <div className={styles.home}>
                  <HomeTitle signedIn />
                </div>
              )
            ) : (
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
                  home={home}
                  sessionId={sessionId}
                  conversation={conversation}
                  draftKey={draftKey}
                  userId={userId}
                  projectId={projectId}
                  initialPrompt={pendingInitialPrompt?.text}
                  initialAutoSend={pendingInitialPrompt?.autoSend}
                  onInitialPromptConsumed={consumeInitialPrompt}
                  onOpenCanvas={openCanvas}
                  onWorkspace={openWorkspace}
                />
              </div>
            </ThreadPrimitive.ViewportFooter>
            {home && (
              <p className={homeUi.disclaimer}>
                {t({
                  en: 'Socrates can make mistakes. Check important information.',
                  zh: 'Socrates 也可能出错，请核对重要信息。',
                })}
              </p>
            )}
          </ThreadPrimitive.Viewport>
        </ThreadPrimitive.Root>
        <ConversationSidePanel
          previewFile={previewFile}
          onClosePreview={closePreview}
          workspaceOpen={workspaceOpen}
          closeWorkspace={closeWorkspace}
          workspaceExpanded={workspaceExpanded}
          expandWorkspace={expandWorkspace}
          outputs={outputs}
          conversation={conversation}
          aui={aui}
          dock={dock}
          userId={userId}
          canvasOpened={canvasOpened}
          closeCanvas={closeCanvas}
          canvasText={canvasText}
          changeCanvas={changeCanvas}
          canvasSaved={canvasSaved}
          saving={saveCanvasToLibrary.isPending}
          saveError={saveCanvasToLibrary.error}
          incognito={incognito}
          onAsk={askAboutCanvas}
          onSave={() => saveCanvasToLibrary.mutate()}
        />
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
    <div
      className={['flex flex-col', styles.canvasStack].filter(Boolean).join(' ')}
      style={{ gap: '1rem' }}
    >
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
        <output className="text-sm text-success">
          {t({ en: 'Saved to your library.', zh: '已存入资料空间。' })}
        </output>
      )}
      <div className="flex items-center flex-wrap" style={{ gap: '0.5rem', justifyContent: 'end' }}>
        <HeroButton variant="ghost" size="sm" isDisabled={!text.trim()} onPress={onAsk}>
          {t({ en: 'Ask AI about this', zh: '向 AI 提问' })}
        </HeroButton>
        <HeroButton
          size="sm"
          isDisabled={!text.trim() || incognito}
          isPending={saving}
          onPress={onSave}
        >
          {saving ? <HeroSpinner size="sm" color="current" /> : null}
          {t({ en: 'Save to library', zh: '存入资料空间' })}
        </HeroButton>
      </div>
    </div>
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
    <div className={styles.canvasTrack} inert={!opened} aria-hidden={!opened || undefined}>
      <aside className={styles.canvasPanel} aria-label={t({ en: 'Canvas', zh: '画布' })}>
        <header className={styles.canvasHeader}>
          <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
            {t({ en: 'Canvas', zh: '画布' })}
          </Typography.Paragraph>
          <IconButton compact onClick={onClose} label={t({ en: 'Close canvas', zh: '关闭画布' })}>
            <XmarkIcon size={16} />
          </IconButton>
        </header>
        <div className={styles.canvasBody}>{body}</div>
      </aside>
    </div>
  );
}

/* A follow-up widget button appends its user message straight to the thread,
   which still emits composer.send. That send consumes nothing from the
   composer, so the draft store must not treat it as the reader sending their
   draft. The sentinel is set for the synchronous append plus the microtask
   drain, covering both sync and deferred event emission. */
let followUpSendInFlight = false;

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
    if (messageId || !persistent || followUpSendInFlight) return;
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
        <Alert color="yellow" role="alert" mb="sm">
          {t({
            en: 'You are offline. Sending is paused; your draft is kept on this device.',
            zh: '当前离线，发送已暂停；草稿会保存在本机。',
          })}
        </Alert>
      )}
      {conversation.retryNotice && (
        <Alert component="output" color="gray" mb="sm">
          {t({
            en: `Connection hiccup — retrying (${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts})…`,
            zh: `连接波动，正在重试（${conversation.retryNotice.attempt}/${conversation.retryNotice.maxAttempts}）…`,
          })}
        </Alert>
      )}
      {conversation.approvalWaiting && (
        <Alert color="yellow" role="alert" mb="sm">
          {t({
            en: 'A tool is waiting for approval before it can run.',
            zh: '有一个工具正在等待批准后才能运行。',
          })}
        </Alert>
      )}
      {conversation.speedFallback && (
        <Alert component="output" color="gray" mb="sm">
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
    <Disclosure className={composerUi.queue} data-slot="queue">
      <div className={composerUi.queueHead}>
        <Disclosure.Trigger className={composerUi.queueTrigger}>
          <StackIcon size={16} aria-hidden />
          <output className={composerUi.queueLabel}>
            <span>{t({ en: `${count} queued`, zh: `${count} 条排队` })}</span>
            <strong dir="auto">{pendingText(head)}</strong>
          </output>
          <ChevronDownIcon size={14} className={composerUi.queueChevron} aria-hidden />
        </Disclosure.Trigger>
        <IconButton
          compact
          className={composerUi.queueQuickRemove}
          onClick={() => onRemove(head.id)}
          label={t({ en: 'Remove next queued message', zh: '移除下一条排队消息' })}
        >
          <XmarkIcon size={14} aria-hidden />
        </IconButton>
      </div>
      <Disclosure.Content className={composerUi.queueDetails}>
        <ol
          className={composerUi.queueList}
          aria-label={t({ en: 'Queued messages', zh: '排队消息' })}
        >
          {items.map((item) => (
            <li key={item.id} className={composerUi.queueItem}>
              <span className={composerUi.queueText} title={pendingText(item)} dir="auto">
                {pendingText(item)}
              </span>
              <HeroButton variant="ghost" size="sm" onPress={() => onRecall(item)}>
                {t({ en: 'Edit', zh: '编辑' })}
              </HeroButton>
              <IconButton
                compact
                onClick={() => onRemove(item.id)}
                label={t({ en: 'Remove queued message', zh: '移除排队消息' })}
              >
                <XmarkIcon size={14} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ol>
        {count > 1 && (
          <HeroButton variant="ghost" size="sm" className={composerUi.queueClear} onPress={onClear}>
            {t({ en: 'Clear all', zh: '全部清除' })}
          </HeroButton>
        )}
      </Disclosure.Content>
    </Disclosure>
  );
}

function composerHeight(rootEl: HTMLElement) {
  return rootEl.getBoundingClientRect().height;
}

type Translate = ReturnType<typeof useLanguage>;

function composerExamContext(
  draft: string,
  incognito: boolean,
  running: boolean,
  visibleMessages: ReturnType<typeof useConversation>['visibleMessages'],
) {
  if (incognito) return undefined;
  const examDraft = draft.trim();
  if (examDraft) return makeExamContext('draft', examDraft);
  if (running) return undefined;
  const reply = visibleMessages
    .slice()
    .reverse()
    .find((message) => message.role === 'assistant');
  if (reply && !reply.state && textOf(reply).trim()) {
    return makeExamContext('reply', textOf(reply));
  }
  return undefined;
}

function composerPlaceholderText({
  t,
  followUp,
  incognito,
  running,
  directive,
  mobile,
}: Readonly<{
  t: Translate;
  followUp: boolean;
  incognito: boolean;
  running: boolean;
  directive: string | null;
  mobile: boolean;
}>): { inputLabel: string; composerPlaceholder: string } {
  const inputLabel = followUp
    ? t({ en: 'Follow up', zh: '继续提问' })
    : t({ en: 'Ask anything', zh: '有什么想问的？' });
  if (incognito) {
    return {
      inputLabel,
      composerPlaceholder: t({ en: 'Incognito chat — not saved', zh: '隐秘聊天，不会被保存' }),
    };
  }
  let composerPlaceholder = t({ en: 'Ask anything', zh: '有什么想问的？' });
  if (running) {
    composerPlaceholder = t({
      en: mobile ? 'Follow up' : 'Queue a follow-up',
      zh: '继续跟进',
    });
  } else if (isResearchDirective(directive)) {
    composerPlaceholder = t({
      en: 'Describe what you want researched',
      zh: '说说你想调研的问题',
    });
  }
  return { inputLabel, composerPlaceholder };
}

const CLEAR_DIRECTIVE_MODES: Record<string, string> = {
  research: 'deep research',
  image: 'image',
  write: 'writing',
  site: 'site creation',
  explore: 'explore',
  analyze: 'analysis',
  study: 'study outline',
};

function clearDirectiveLabelText(
  starter: ReturnType<typeof presetForDirective>,
  directiveLabel: string,
  t: Translate,
): string {
  if (!starter) return t({ en: 'Clear mode', zh: '清除模式' });
  const mode = CLEAR_DIRECTIVE_MODES[starter.id] ?? 'mode';
  return t({ en: `Clear ${mode} mode`, zh: `清除${directiveLabel}模式` });
}

function projectColorValue(color: string | null | undefined): string | undefined {
  return color && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)
    ? color
    : undefined;
}

function composerMaxRows(expanded: boolean, multiline: boolean, draft: string): number | undefined {
  if (expanded || multiline) return undefined;
  return draft ? 8 : 1;
}

function composerInputPlaceholder(
  project: unknown,
  draft: string,
  placeholder: string,
): string {
  return project && !draft ? '' : placeholder;
}

function composerLayoutAttr(
  selectedCount: number,
  multilineDraft: boolean,
): 'stacked' | undefined {
  return selectedCount > 0 || multilineDraft ? 'stacked' : undefined;
}

function composerSubmitMode(mobile: boolean): 'ctrlEnter' | 'enter' {
  return mobile ? 'ctrlEnter' : 'enter';
}

function ComposerInlineContext({
  directive,
  project,
  projectColor,
  directiveLabel,
  clearDirectiveLabel,
  inlineContext,
  onClearDirective,
}: Readonly<{
  directive: string | null;
  project: { name: string } | undefined;
  projectColor: string | undefined;
  directiveLabel: string;
  clearDirectiveLabel: string;
  inlineContext: RefObject<HTMLDivElement | null>;
  onClearDirective: () => void;
}>) {
  if (!directive && !project) return null;
  return (
    <div className={styles.inlineContext} ref={inlineContext}>
      {project && (
        <span className={styles.projectPrefix}>
          <ProjectScopeIcon
            size={20}
            aria-hidden
            style={projectColor ? { color: projectColor } : undefined}
          />
          <span>{project.name}</span>
        </span>
      )}
      {directive && (
        <button
          type="button"
          className={styles.directivePrefix}
          title={clearDirectiveLabel}
          aria-label={clearDirectiveLabel}
          onClick={onClearDirective}
        >
          <span className={styles.directivePrefixLabel}>{directiveLabel}</span>
          <XmarkIcon size={12} aria-hidden />
        </button>
      )}
    </div>
  );
}

function ComposerExpandButton({
  expanded,
  onToggle,
  t,
}: Readonly<{ expanded: boolean; onToggle: () => void; t: Translate }>) {
  const label = expanded
    ? t({ en: 'Collapse', zh: '收起' })
    : t({ en: 'Expand', zh: '展开' });
  return (
    <HeroButton
      type="button"
      variant="ghost"
      isIconOnly
      className={styles.composerExpand}
      data-composer-expand
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      render={(attributes) => <button {...attributes} title={label} />}
    >
      {expanded ? <CollapseArrowsIcon size={20} /> : <ExpandArrowsIcon size={20} />}
    </HeroButton>
  );
}

function ComposerStarterExample({
  starter,
  draft,
  attachmentCount,
  running,
  onPick,
  t,
}: Readonly<{
  starter: ReturnType<typeof presetForDirective>;
  draft: string;
  attachmentCount: number;
  running: boolean;
  onPick: () => void;
  t: Translate;
}>) {
  if (!starter || draft.trim() || attachmentCount || running) return null;
  return (
    <HeroButton variant="ghost" size="sm" onPress={onPick}>
      {t(starter.example)}
    </HeroButton>
  );
}

function ComposerModelNotice({
  modelLoadFailure,
  disabled,
  t,
}: Readonly<{
  modelLoadFailure: ReturnType<typeof useModels>['loadFailure'];
  disabled: boolean;
  t: Translate;
}>) {
  if (modelLoadFailure) {
    return (
      <div className={styles.configureModel}>
        <ModelLookupNotice action={modelLoadFailure} />
      </div>
    );
  }
  if (disabled) {
    return (
      <HeroLink
        href="/settings/models"
        className={['text-sm', styles.configureModel].filter(Boolean).join(' ')}
      >
        {t({ en: 'Configure a model to send messages', zh: '配置模型后即可发送消息' })}
      </HeroLink>
    );
  }
  return null;
}

function ComposerSendControls({
  preparingSend,
  rejectedAttachments,
  draft,
  attachmentCount,
  root,
  t,
}: Readonly<{
  preparingSend: boolean;
  rejectedAttachments: boolean;
  draft: string;
  attachmentCount: number;
  root: RefObject<HTMLFormElement | null>;
  t: Translate;
}>) {
  return (
    <div className={`${styles.sendControl} ${composerUi.sendActions}`}>
      <AuiIf condition={(state) => state.thread.isRunning || Boolean(state.composer.submission)}>
        <ComposerPrimitive.Cancel
          className={sendButtonClass}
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
        </ComposerPrimitive.Cancel>
      </AuiIf>
      <AuiIf condition={(state) => !state.thread.isRunning && !state.composer.submission}>
        <ComposerPrimitive.Send
          disabled={rejectedAttachments || (!draft.trim() && attachmentCount === 0)}
          className={sendButtonClass}
          aria-label={t({ en: 'Send message', zh: '发送消息' })}
        >
          <ComposerSendIcon size={20} data-no-autosize />
        </ComposerPrimitive.Send>
      </AuiIf>
    </div>
  );
}

function ConversationComposer({
  disabled,
  modelLoadFailure,
  followUp,
  home,
  conversation,
  initialPrompt,
  initialAutoSend = false,
  onInitialPromptConsumed,
  draftKey,
  userId,
  projectId,
  onOpenCanvas,
  onWorkspace,
}: Readonly<{
  disabled: boolean;
  modelLoadFailure: ReturnType<typeof useModels>['loadFailure'];
  followUp: boolean;
  home: boolean;
  sessionId?: string;
  conversation: ReturnType<typeof useConversation>;
  initialPrompt?: string;
  initialAutoSend?: boolean;
  onInitialPromptConsumed?: () => void;
  draftKey?: string;
  userId?: string;
  projectId?: string;
  onWorkspace: () => void;
  onOpenCanvas: (origin?: HTMLElement | null) => void;
}>) {
  const t = useLanguage();
  const aui = useAui();
  const { addLibraryFile, selectedConnectors, toggleConnector } = conversation;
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
  /* A surface's `follow_up` button sends its text as a new turn immediately —
     the label already declares the intent, so the click is the confirmation.
     A draft the reader typed is user work: stash it across the programmatic
     send and put it back, the same hand-off the initial-prompt send uses. */
  useEffect(() => {
    const onSend = (event: Event) => {
      const { prompt } = (event as CustomEvent<{ prompt?: string }>).detail ?? {};
      const text = prompt?.trim();
      if (!text || sendBlocked) return;
      /* Append the follow-up directly to the thread instead of routing it
         through the composer: the reader's draft — text, attachments,
         connector picks — is not the button's message and must stay exactly
         as it was. */
      followUpSendInFlight = true;
      try {
        aui.thread.append({ role: 'user', content: [{ type: 'text', text }] });
      } finally {
        setTimeout(() => {
          followUpSendInFlight = false;
        }, 0);
      }
    };
    document.addEventListener('socrates:send-prompt', onSend);
    return () => document.removeEventListener('socrates:send-prompt', onSend);
  }, [aui, sendBlocked]);
  useEffect(() => {
    /* Voice mode parks the typed draft in its own key because spoken turns
       overwrite the composer; when a reload interrupts voice mode the normal
       restore path never runs, so the composer adopts the stash on mount. */
    try {
      const stashKey = `socrates-voice-parked-draft:${userId}:${draftKey ?? ''}`;
      const parked = userId ? localStorage.getItem(stashKey) : null;
      if (parked != null) {
        /* consume unconditionally: a draft the user deliberately cleared must
           not resurrect from a stale stash on the next reload */
        localStorage.removeItem(stashKey);
        if (parked && !aui.composer.getState().text) aui.composer.setText(parked);
      }
    } catch {
      /* empty-catch: intentional — the voice draft stash is best-effort */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only recovery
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
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const directive = useChatOptions((state) => state.directive);
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: fetchProjects,
    enabled: Boolean(projectId),
  });
  const project = projectId
    ? projects.data?.projects.find((item) => item.id === projectId)
    : undefined;
  const projectColor = projectColorValue(project?.color);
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
  const composerLayout = useRef<number | null>(null);
  const composerMorph = useRef<Animation | null>(null);
  const composerMorphFrame = useRef<number | null>(null);
  const composerFlipFrame = useRef<number | null>(null);
  const composerFlipAt = useRef(new Map<HTMLElement, { x: number; y: number }>());
  const composerFlipRuns = useRef(new Map<HTMLElement, Animation>());
  const composerFlipShape = useRef<string | null>(null);
  const lineProbe = useRef<HTMLDivElement | null>(null);
  const inlineEditorWidth = useRef(0);
  const [multilineDraft, setMultilineDraft] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  useEffect(() => {
    if (!multilineDraft) setComposerExpanded(false);
  }, [multilineDraft]);
  const expandedComposer = composerExpanded && multilineDraft;
  /* The footer owns the composer's bottom anchoring. Mirroring expansion onto
     it in a layout effect keeps the tall card anchored in the same commit;
     a :has() rule can invalidate a frame late and visibly shift the card. */
  useLayoutEffect(() => {
    const footer = root.current?.closest('[data-chat-footer]');
    const viewport = root.current?.closest('[data-chat-viewport]');
    if (!(footer instanceof HTMLElement) || !(viewport instanceof HTMLElement)) return undefined;
    footer.toggleAttribute('data-expanded-composer', expandedComposer);
    viewport.toggleAttribute('data-expanded-composer', expandedComposer);
    return () => {
      delete footer.dataset.expandedComposer;
      delete viewport.dataset.expandedComposer;
    };
  }, [expandedComposer]);
  // Measure after textarea sizing and the grid shape have both committed.
  // When the draft changes mid-transition, start from the visible height.
  useLayoutEffect(() => {
    const rootEl = root.current;
    if (!rootEl || composerMorphFrame.current != null) return;
    composerMorphFrame.current = requestAnimationFrame(() => {
      composerMorphFrame.current = null;
      if (!rootEl.isConnected) return;
      const running = composerMorph.current;
      const effect = running?.effect;
      const previous = composerLayout.current;
      const current = composerHeight(rootEl);
      // Temporarily detach the height effect to measure the natural grid size.
      let next = current;
      if (effect instanceof KeyframeEffect) {
        effect.target = null;
        next = composerHeight(rootEl);
        effect.target = rootEl;
      }
      composerLayout.current = next;
      if (previous === null) return;
      const reduce = shouldReduceMotion();
      if (!reduce && Math.abs(previous - next) <= 0.5) return;
      running?.cancel();
      const from = running ? current : previous;
      if (reduce || Math.abs(from - next) <= 0.5) return;
      rootEl.dataset.morphing = 'true';
      const animation = rootEl.animate([{ height: `${from}px` }, { height: `${next}px` }], {
        duration: motion.editor,
        easing: getComputedStyle(rootEl).getPropertyValue('--ease-out-quint').trim(),
      });
      composerMorph.current = animation;
      const settle = () => {
        if (composerMorph.current !== animation) return;
        composerMorph.current = null;
        delete rootEl.dataset.morphing;
      };
      animation.finished.then(settle, settle);
    });
  });
  /* Positional continuity while the composer reshapes: when the draft wraps
     and the capsule morphs into the stacked shape (or back), the editor track
     and every control slide to their new row instead of teleporting, in time
     with the frame's height easing. Compensation only fires when the grid
     structure itself changes — growing the composer line by line is not a
     rearrangement, and the bottom-anchored controls do not move at all, so
     animating them would be a ghost bounce. Positions are measured in
     absolute viewport coordinates: relative-to-frame measurement mistakes
     the frame's own growth for child movement, which read as exactly that
     bounce. The running transform is subtracted back out so a keystroke
     mid-slide chains from the true layout position. */
  useLayoutEffect(() => {
    const rootEl = root.current;
    if (!rootEl || composerFlipFrame.current != null) return;
    composerFlipFrame.current = requestAnimationFrame(() => {
      composerFlipFrame.current = null;
      if (!rootEl.isConnected) return;
      const shape = getComputedStyle(rootEl).gridTemplateAreas;
      const reshaped = composerFlipShape.current !== null && shape !== composerFlipShape.current;
      composerFlipShape.current = shape;
      const previous = composerFlipAt.current;
      const next = new Map<HTMLElement, { x: number; y: number }>();
      const reduce = shouldReduceMotion();
      for (const part of rootEl.children) {
        if (!(part instanceof HTMLElement)) continue;
        const rect = part.getBoundingClientRect();
        let liftX = 0;
        let liftY = 0;
        const transform = getComputedStyle(part).transform;
        if (transform.startsWith('matrix(')) {
          const values = transform.slice(7, -1).split(',').map(Number);
          liftX = values[4] || 0;
          liftY = values[5] || 0;
        }
        const at = { x: rect.x - liftX, y: rect.y - liftY };
        if (rect.width && rect.height) next.set(part, at);
        const before = previous.get(part);
        if (!before || reduce || !reshaped || !rect.width || !rect.height) continue;
        const moveX = before.x - at.x;
        const moveY = before.y - at.y;
        if (Math.abs(moveX) < 0.5 && Math.abs(moveY) < 0.5) continue;
        /* Chain from wherever the previous slide visibly reached: the running
           transform still applies on top of the new layout position. */
        const dx = moveX + liftX;
        const dy = moveY + liftY;
        composerFlipRuns.current.get(part)?.cancel();
        const animation = part.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
          {
            duration: motion.editor,
            easing:
              getComputedStyle(rootEl).getPropertyValue('--ease-out-quint').trim() || 'ease-out',
          },
        );
        composerFlipRuns.current.set(part, animation);
        const settle = () => {
          if (composerFlipRuns.current.get(part) === animation)
            composerFlipRuns.current.delete(part);
        };
        animation.finished.then(settle, settle);
      }
      composerFlipAt.current = next;
    });
  });
  /* textarea-autosize listens to window resizing, not grid-track resizing.
     Reissue that signal when the sidebar or viewport changes the editor track. */
  useLayoutEffect(() => {
    const textarea = root.current?.querySelector('textarea');
    if (!textarea) return undefined;
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      const next = textarea.clientWidth;
      if (!next || next === width) return;
      width = next;
      window.dispatchEvent(new Event('resize'));
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, []);
  const slashQuery = /^\/([^\s/]*)$/.exec(draft)?.[1] ?? null;
  useEffect(() => {
    if (mobile && conversation.running) root.current?.querySelector('textarea')?.blur();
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
  const { inputLabel, composerPlaceholder } = composerPlaceholderText({
    t,
    followUp,
    incognito,
    running: conversation.running,
    directive,
    mobile,
  });
  const examContext = composerExamContext(
    draft,
    incognito,
    conversation.running,
    conversation.visibleMessages,
  );
  const directiveLabel = t(starter?.label ?? { en: 'Mode', zh: '模式' });
  const clearDirectiveLabel = clearDirectiveLabelText(starter, directiveLabel, t);
  const inlineContext = useRef<HTMLDivElement | null>(null);
  const [directiveIndent, setDirectiveIndent] = useState(0);
  useLayoutEffect(() => {
    if (!directive && !project) {
      setDirectiveIndent(0);
      return undefined;
    }
    const node = inlineContext.current;
    if (!node) return undefined;
    const measure = () => {
      setDirectiveIndent(Math.ceil(node.getBoundingClientRect().width + 6));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [directive, directiveLabel, project]);
  /* Inline context belongs to the first visual line, so it scrolls with the
     textarea instead of floating over whichever line reaches the top. Direct
     style writes keep the high-frequency scroll path out of React state. */
  const syncInlineContextScroll = useCallback((textarea: HTMLTextAreaElement) => {
    inlineContext.current?.style.setProperty('transform', `translateY(${-textarea.scrollTop}px)`);
  }, []);
  useLayoutEffect(() => {
    const textarea = root.current?.querySelector('textarea');
    if (textarea) syncInlineContextScroll(textarea);
  }, [draft, directive, project, syncInlineContextScroll]);
  /* A draft that wraps past one line in the inline capsule needs the stacked
     layout: the editor takes the full width and the controls drop to their own
     row instead of squeezing wrapped text between the buttons. Measuring in
     the current layout would oscillate — text that wraps in the narrow inline
     track can fit on one full-width line once stacked — so the line count is
     always measured at the inline width in a hidden probe, which makes the
     layout decision independent of the layout itself. */
  useLayoutEffect(() => {
    const textarea = root.current?.querySelector('textarea');
    const probe = lineProbe.current;
    if (!textarea || !probe) return;
    if (root.current?.dataset.layout !== 'stacked') {
      inlineEditorWidth.current = textarea.clientWidth;
    }
    const width = inlineEditorWidth.current;
    if (!width) {
      if (multilineDraft) setMultilineDraft(false);
      return;
    }
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 26;
    probe.style.width = `${width}px`;
    probe.style.lineHeight = `${lineHeight}px`;
    probe.style.textIndent = `${directiveIndent}px`;
    probe.textContent = draft ? `${draft}\u200b` : '';
    const height = probe.getBoundingClientRect().height;
    const next = Boolean(draft) && height > lineHeight * 1.5;
    if (next !== multilineDraft) setMultilineDraft(next);
  }, [directiveIndent, draft, multilineDraft]);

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
      <div className={home ? homeUi.homeStack : undefined}>
        <ComposerPrimitive.AttachmentDropzone asChild disabled={incognito}>
          <ComposerPrimitive.Root
            className={styles.composer}
            data-composer-root
            data-home={home || undefined}
            ref={root}
            data-draft={Boolean(draft.trim() || attachmentCount) || undefined}
            data-layout={composerLayoutAttr(selectedConnectors.length + attachmentCount, multilineDraft)}
            data-can-expand={multilineDraft || undefined}
            data-expanded={expandedComposer || undefined}
            onClick={(event) => {
              // The blank part of the writing surface is also a target for the editor.
              const target = event.target;
              if (
                target === event.currentTarget ||
                (target instanceof HTMLElement && target.classList.contains(styles.input))
              ) {
                root.current?.querySelector('textarea')?.focus({ preventScroll: true });
              }
            }}
            onSubmit={(event) => {
              if (rejectedAttachments) event.preventDefault();
            }}
          >
          <ComposerAttachmentList uploads={conversation.uploads} queueing={conversation.running} />
          <div className={styles.addControl}>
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
          <div
            className={styles.input}
            style={
              {
                '--composer-directive-indent': `${directiveIndent}px`,
              } as CSSProperties
            }
          >
            <ComposerInlineContext
              directive={directive}
              project={project}
              projectColor={projectColor}
              directiveLabel={directiveLabel}
              clearDirectiveLabel={clearDirectiveLabel}
              inlineContext={inlineContext}
              onClearDirective={() => {
                setDirective(null);
                root.current?.querySelector('textarea')?.focus({ preventScroll: true });
              }}
            />
            <ComposerPrimitive.Input
              {...slash.inputProps}
              minRows={1}
              maxRows={composerMaxRows(expandedComposer, multilineDraft, draft)}
              placeholder={composerInputPlaceholder(project, draft, composerPlaceholder)}
              aria-label={inputLabel}
              submitMode={composerSubmitMode(mobile)}
              cancelOnEscape={!slash.menu}
              onScroll={(event) => syncInlineContextScroll(event.currentTarget)}
              onKeyDown={(event) => {
                slash.inputProps.onKeyDown(event);
                if (
                  event.defaultPrevented ||
                  event.nativeEvent.isComposing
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
            <div ref={lineProbe} aria-hidden className={styles.lineProbe} />
          </div>
          {multilineDraft && (
            <ComposerExpandButton
              expanded={expandedComposer}
              onToggle={() => {
                setComposerExpanded((current) => !current);
                root.current?.querySelector('textarea')?.focus({ preventScroll: true });
              }}
              t={t}
            />
          )}
          <div className={styles.composerModel}>
            <ComposerModelControls
              mobile={Boolean(mobile)}
              docked={Boolean(followUp || conversation.running)}
            />
          </div>
          <div className={styles.composerContext}>
            {selectedConnectors.map((connector) => (
              <HeroButton
                variant="ghost"
                size="sm"
                key={connector.id}
                className={`${styles.composerChip} ${styles.contextChip}`}
                aria-label={t({
                  en: `Remove ${connector.name} from next message`,
                  zh: `不在下一条消息中使用 ${connector.name}`,
                })}
                onPress={() => toggleConnector(connector)}
              >
                {<ConnectorIcon id={connector.id} />}
                {connector.name}
                {<XmarkIcon size={12} />}
              </HeroButton>
            ))}
          </div>
          <div className={styles.composerOptions}>
            <DictationButton
              composer={root}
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
          <ComposerSendControls
            preparingSend={preparingSend}
            rejectedAttachments={rejectedAttachments}
            draft={draft}
            attachmentCount={attachmentCount}
            root={root}
            t={t}
          />
          </ComposerPrimitive.Root>
        </ComposerPrimitive.AttachmentDropzone>
        {home && (!mobile || !draft.trim()) && !attachmentCount && !conversation.running && (
          <HomeActionSuggestions />
        )}
      </div>
      <ComposerStarterExample
        starter={starter}
        draft={draft}
        attachmentCount={attachmentCount}
        running={conversation.running}
        onPick={() => {
          setComposerText(root.current, t(starter!.example));
          root.current?.querySelector('textarea')?.focus({ preventScroll: true });
        }}
        t={t}
      />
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
      <ComposerModelNotice modelLoadFailure={modelLoadFailure} disabled={disabled} t={t} />
    </div>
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
      en: 'You are in image creation mode. The user has just submitted an image brief. Do not generate anything until the user submits a prompt. For each submitted request, call generate_image with a detailed visual prompt preserving the subject, style, composition, language, and constraints the user asked for. The tool returns exact Markdown for the stored image — include it verbatim on its own line in your reply, then briefly acknowledge. Never claim success or invent an image URL. If generate_image is unavailable or fails as unconfigured, say in one plain sentence that no image model is configured and point to Settings; only then fall back to a connected image app when one exists.',
      zh: '你处于图像生成模式。用户会提交图像需求，在用户提交前不要生成任何内容。每次收到需求时，调用 generate_image，编写详细的视觉描述，保留用户要求的主题、风格、构图、语言与约束。工具会返回所存图片的精确 Markdown——在回复中原样独占一行嵌入，再简要确认。绝不要声称成功或编造图片链接。如果 generate_image 不可用或提示未配置，用一句话说明尚未配置图像模型并指向设置；仅在此之后才回退到已连接的图像应用。',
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

/* Directives are stored in whichever language was active when picked, so a
   preset matches when either locale's instruction is the stored directive. */
function presetForDirective(directive: string | null) {
  return MODE_PRESETS.find(
    (preset) => directive === preset.instruction.en || directive === preset.instruction.zh,
  );
}

function examSourceLabel(examContext: ExamContext | undefined, t: Translate): string {
  if (examContext?.source === 'draft') return t({ en: 'From draft', zh: '用草稿出题' });
  if (examContext?.source === 'reply') return t({ en: 'Latest reply', zh: '围绕回答' });
  return t({ en: 'Scored quiz', zh: '评分练习' });
}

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
  onOpenCanvas: (origin?: HTMLElement | null) => void;
}>) {
  const directive = useChatOptions((state) => state.directive);
  const setDirective = useChatOptions((state) => state.setDirective);
  const t = useLanguage();
  const [open, { open: show, close }] = useDisclosure(false);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const aui = useAui();
  const research = presetForDirective(directive)?.id === 'research';
  const toolsTrigger = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [menuOverflow, setMenuOverflow] = useState(false);
  const [placement, setPlacement] = useState<{
    position: 'top-start' | 'bottom-start';
    offset: { mainAxis: number; crossAxis: number };
    width: number;
  }>();
  const measureMenuAnchor = useCallback(() => {
    const trigger = toolsTrigger.current;
    const composer = trigger?.closest('[data-composer-root]');
    if (!trigger || !composer) return;
    const button = trigger.getBoundingClientRect();
    const field = composer.getBoundingClientRect();
    const width = mobile ? field.width : Math.min(field.width, 416);
    const spaceBelow = document.documentElement.clientHeight - field.bottom;
    const openBelow = !mobile && (spaceBelow >= 160 || spaceBelow >= field.top);
    const position = openBelow ? 'bottom-start' : 'top-start';
    const mainAxis = (openBelow ? field.bottom - button.bottom : button.top - field.top) + 4;
    const crossAxis = field.left - button.left;
    const padding = mobile ? 64 : 12;
    const available = Math.max(
      0,
      openBelow
        ? document.documentElement.clientHeight - button.bottom - mainAxis - padding
        : button.top - mainAxis - padding,
    );
    dropdownRef.current?.style.setProperty('--tool-menu-available', `${available}px`);
    setPlacement((previous) =>
      previous?.position === position &&
      previous.width === width &&
      previous.offset.mainAxis === mainAxis &&
      previous.offset.crossAxis === crossAxis
        ? previous
        : { position, offset: { mainAxis, crossAxis }, width },
    );
  }, [mobile]);
  useLayoutEffect(() => {
    const composer = toolsTrigger.current?.closest('[data-composer-root]');
    if (!toolsOpen || !composer) return undefined;
    measureMenuAnchor();
    const observer = new ResizeObserver(measureMenuAnchor);
    observer.observe(composer);
    window.addEventListener('resize', measureMenuAnchor);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureMenuAnchor);
    };
  }, [measureMenuAnchor, toolsOpen]);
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
    typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent) ? '⌘U' : 'Ctrl+U';
  const menuRow = (icon: ReactNode, label: string, hint?: string, trailing?: ReactNode) => (
    <span className={menuStyles.menuRow}>
      <span className={menuStyles.menuIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={menuStyles.menuRowTitle} title={hint}>
        {label}
      </span>
      {hint && <span className={menuStyles.menuRowHint}>{hint}</span>}
      {trailing}
    </span>
  );
  const activePreset = presetForDirective(directive);
  function selectToolMode(next: string | null) {
    setDirective(next);
    // Keep the phone keyboard closed and restore the invoking desktop editor.
    if (mobile) return;
    const composer = toolsTrigger.current?.closest('[data-composer-root]');
    requestAnimationFrame(() => composer?.querySelector('textarea')?.focus());
  }
  /* Activating the selected mode again clears the directive. */
  const preset = (id: (typeof MODE_PRESETS)[number]['id']) => {
    const item = MODE_PRESETS.find((entry) => entry.id === id)!;
    const instruction = t(item.instruction);
    const active = activePreset === item;
    return (
      <Menu.RadioItem
        key={item.id}
        data-preset={item.id}
        value={item.id}
        checked={active}
        closeMenuOnClick
        onClick={() => selectToolMode(active ? null : instruction)}
      >
        {menuRow(
          mobile && item.id === 'image' ? (
            <ImageCreateColorIcon size={20} />
          ) : (
            <item.Icon size={20} />
          ),
          t(item.label),
          'hint' in item ? t(item.hint) : undefined,
        )}
      </Menu.RadioItem>
    );
  };
  const libraryItem = (
    <Menu.Item onClick={show} disabled={incognito}>
      {menuRow(
        <StackIcon size={20} />,
        mobile
          ? t({ en: 'Add from library', zh: '从资料空间添加' })
          : t({ en: 'Add library files', zh: '添加资料空间文件' }),
        t({ en: 'Browse and search your files', zh: '浏览并搜索你的文件' }),
      )}
    </Menu.Item>
  );
  const researchItem = (
    <Menu.CheckboxItem
      checked={research}
      closeMenuOnClick
      disabled={incognito}
      data-preset="research"
      onChange={(checked) => selectToolMode(checked ? t(RESEARCH_MODE) : null)}
    >
      {menuRow(
        mobile ? <ResearchTelescopeColorIcon size={20} /> : <ResearchIcon size={20} />,
        t({ en: 'Deep research', zh: '深度调研' }),
        t({ en: 'Get a detailed report', zh: '获取详细报告' }),
      )}
    </Menu.CheckboxItem>
  );
  const workProjectItem = (
    <Menu.Item component={Link} to="/projects" disabled={incognito}>
      {menuRow(
        <ProjectsIcon size={20} />,
        t({ en: 'Work in a project', zh: '在项目中工作' }),
        t({ en: 'Start a chat in a project', zh: '在项目中开始聊天' }),
      )}
    </Menu.Item>
  );
  const canvasItem = (
    <Menu.Item data-tool="canvas" onClick={() => onOpenCanvas(toolsTrigger.current)}>
      {menuRow(
        mobile ? <CanvasScribbleColorIcon size={20} /> : <FileTextIcon size={20} />,
        t({ en: 'Canvas', zh: '草稿画布' }),
        t({ en: 'Scratchpad', zh: '草稿纸' }),
      )}
    </Menu.Item>
  );
  const practiceExamItem = (
    <Menu.Item
      data-tool="exam"
      component={Link}
      to="/exam"
      state={examContext ? { examContext } : undefined}
    >
      {menuRow(
        <ExamsIcon size={20} />,
        t({ en: 'Practice exam', zh: '练习考试' }),
        examSourceLabel(examContext, t),
      )}
    </Menu.Item>
  );
  const connectedAppsItem = (
    <Menu.Item data-tool="apps" onClick={onOpenConnectors}>
      {menuRow(
        <PluginsIcon size={20} />,
        t({ en: 'Connected apps', zh: '已连接的应用' }),
        t({ en: 'Context', zh: '上下文' }),
      )}
    </Menu.Item>
  );
  const templatesItem = (
    <Menu.Item data-tool="templates" onClick={onOpenTemplates}>
      {menuRow(
        <TextIcon size={20} />,
        t({ en: 'Prompt templates', zh: '提示词模板' }),
        t({ en: 'Reusable', zh: '可复用' }),
      )}
    </Menu.Item>
  );
  const workspaceItem = (
    <Menu.Item onClick={onWorkspace}>
      {menuRow(
        <MoreAppsIcon size={20} />,
        t({ en: 'Files, web and plugins', zh: '文件、网页与插件' }),
        mobile ? undefined : t({ en: 'Open the workspace', zh: '打开工作区' }),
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
        aria-hidden="true"
        accept="image/*"
        multiple
        onChange={addImages}
      />
      <input
        type="file"
        ref={camera}
        className={styles.fileInput}
        tabIndex={-1}
        aria-hidden="true"
        accept="image/*"
        capture="environment"
        onChange={addImages}
      />
      <input
        type="file"
        ref={files}
        className={styles.fileInput}
        tabIndex={-1}
        aria-hidden="true"
        multiple
        onChange={addImages}
      />
      <Menu
        position={placement?.position ?? 'top-start'}
        opened={toolsOpen}
        onChange={setToolsOpen}
        offset={placement?.offset ?? 4}
        onOpen={measureMenuAnchor}
        width={placement?.width}
        classNames={{
          dropdown: menuStyles.toolsPopover,
          itemIndicator: menuStyles.menuChecked,
        }}
      >
        <Menu.Target>
          <HeroButton
            variant="ghost"
            size="lg"
            ref={toolsTrigger}
            isIconOnly
            className={styles.composerIconButton}
            aria-label={t({ en: 'Tools and attachments', zh: '工具与附件' })}
          >
            <ComposerPlusIcon size={20} />
          </HeroButton>
        </Menu.Target>
        <Menu.Dropdown
          ref={dropdownRef}
          shouldFlip={false}
          inert={!toolsOpen}
          data-composer-popup
          data-overflow={menuOverflow || undefined}
          onScroll={syncMenuOverflow}
          aria-label={t({ en: 'Tools and attachments', zh: '工具与附件' })}
          menuClassName={`${menuStyles.composerMenu} ${menuStyles.toolsMenu} ${
            mobile ? menuStyles.mobileToolsList : menuStyles.desktopToolsList
          }`}
        >
          {mobile ? (
            /* Keep the full row tappable around the compact glyph and label. */
            <>
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Add to chat', zh: '添加到对话' })}
              </Menu.Label>
              <Menu.Item disabled={incognito} onClick={() => images.current?.click()}>
                {menuRow(<PhotosIcon size={20} />, t({ en: 'Photos', zh: '照片' }))}
              </Menu.Item>
              <Menu.Item disabled={incognito} onClick={openFilePicker}>
                {menuRow(<PaperclipIcon size={20} />, t({ en: 'Files', zh: '文件' }))}
              </Menu.Item>
              <Menu.Item disabled={incognito} onClick={() => camera.current?.click()}>
                {menuRow(<CameraIcon size={20} />, t({ en: 'Camera', zh: '相机' }))}
              </Menu.Item>
              {libraryItem}
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Modes', zh: '回答模式' })}
              </Menu.Label>
              {preset('image')}
              {researchItem}
              {preset('write')}
              {preset('site')}
              {preset('study')}
              {preset('analyze')}
              {preset('explore')}
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Tools', zh: '工具' })}
              </Menu.Label>
              {workProjectItem}
              {canvasItem}
              {practiceExamItem}
              {workspaceItem}
              {connectedAppsItem}
              {templatesItem}
            </>
          ) : (
            /* Show inline hints as space allows. */
            <>
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Add to chat', zh: '添加到对话' })}
              </Menu.Label>
              <Menu.Item disabled={incognito} onClick={openFilePicker}>
                {menuRow(
                  <PaperclipIcon size={20} />,
                  t({ en: 'Add photos and files', zh: '添加照片和文件' }),
                  undefined,
                  <Kbd className={styles.menuKbd}>
                    <Kbd.Content>{uploadShortcut}</Kbd.Content>
                  </Kbd>,
                )}
              </Menu.Item>
              {libraryItem}
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Modes', zh: '回答模式' })}
              </Menu.Label>
              {preset('image')}
              {researchItem}
              {preset('write')}
              {preset('site')}
              {preset('study')}
              {preset('analyze')}
              {preset('explore')}
              <Menu.Label className={menuStyles.menuGroupLabel}>
                {t({ en: 'Tools', zh: '工具' })}
              </Menu.Label>
              {workProjectItem}
              {canvasItem}
              {practiceExamItem}
              {connectedAppsItem}
              {templatesItem}
              {workspaceItem}
            </>
          )}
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
  const copyIcon = status === 'copied' ? <CheckIcon size={16} /> : <CopyIcon size={16} />;
  const createPending = change.isPending ? <HeroSpinner size="sm" color="current" /> : null;
  return (
    <Modal
      opened={open}
      onClose={close}
      title={title}
      aria-label={title}
      size={400}
      padding={24}
      styles={{ header: { marginBottom: 0, paddingBottom: '0.75rem' } }}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        {share.isPending && (
          <Spinner
            size={18}
            label={t({ en: 'Loading share settings', zh: '正在加载分享设置' })}
            delayed={false}
          />
        )}
        {(share.error || change.error || replace.error) && (
          <Alert color="red">
            {share.error?.message ?? change.error?.message ?? replace.error?.message}
          </Alert>
        )}
        {href ? (
          <>
            <Typography.Paragraph size="sm" color="muted">
              {accessDescription}
            </Typography.Paragraph>
            <div
              className={['flex items-center', styles.shareLinkRow].filter(Boolean).join(' ')}
              style={{ gap: '0.5rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
            >
              <HeroLink
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.openShare}
              >
                <LinkIcon size={18} aria-hidden />
                {t({ en: 'Open share link', zh: '打开分享链接' })}
                <ExternalLinkIcon size={14} aria-hidden />
              </HeroLink>
              <Menu position="bottom-end" width={192}>
                <Menu.Target>
                  <IconButton label={t({ en: 'Manage link', zh: '管理链接' })} isPending={busy}>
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
                    className="text-danger"
                    onClick={() => change.mutate(false)}
                  >
                    {t({ en: 'Revoke link', zh: '撤销链接' })}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
            <HeroButton
              size="lg"
              fullWidth
              isDisabled={busy}
              onPress={() => void copy(new URL(href, window.location.href).href)}
            >
              {copyIcon}
              <span aria-live="polite">{copyLabel}</span>
            </HeroButton>
          </>
        ) : (
          share.data && (
            <>
              <Radio.Group
                label={t({ en: 'Link access', zh: '链接访问权限' })}
                value={visibility}
                onChange={(value) => chooseVisibility(value)}
              >
                <div className="flex flex-col" style={{ gap: '1.25rem', marginTop: '0.75rem' }}>
                  <Radio
                    value="unlisted"
                    label={t({ en: 'Anyone with the link', zh: '任何拥有链接的人' })}
                    description={t({
                      en: 'No sign-in required. Anyone who has the link can view this conversation.',
                      zh: '无需登录。任何拥有链接的人都可以查看此对话。',
                    })}
                  />
                  <Radio
                    value="private"
                    label={t({ en: 'Only you', zh: '仅自己' })}
                    description={t({
                      en: 'Sign in to your account to view this conversation through the link.',
                      zh: '仍可通过链接打开此对话，但需要先登录你的账户。',
                    })}
                  />
                </div>
              </Radio.Group>
              <div
                className={['flex items-center flex-wrap gap-4', styles.shareActions]
                  .filter(Boolean)
                  .join(' ')}
                style={{ marginTop: '0.5rem', justifyContent: 'flex-end' }}
              >
                <HeroButton
                  size="sm"
                  isPending={change.isPending}
                  onPress={() => change.mutate(true)}
                >
                  {createPending}
                  {t({ en: 'Create share link', zh: '创建分享链接' })}
                </HeroButton>
              </div>
            </>
          )
        )}
      </div>
    </Modal>
  );
}
