import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton, Button as SdkButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { hasLocalColorScheme, useAppearance, useResolvedAppearance } from '../lib/display';
import { Drawer } from '../ui/Drawer';
import { libraryCreateLinks } from '../features/library/createLinks';
import { Menu } from '../ui/Menu';
import { Popover } from '../ui/Popover';
import { Alert } from '../ui/Alert';
import { TextInput, Input as SdkInput } from '../ui/Fields';
import { ButtonLink } from '../ui/Button';
import { Modal } from '../ui/Modal';
import {
  useClipboard,
  useDisclosure,
  useHotkeys,
  useLocalStorage,
  useMediaQuery,
} from '@mantine/hooks';

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useHref,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router';
import { RouterProvider as AriaRouterProvider } from 'react-aria-components';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import {
  changeMode,
  normalizeRetiredDirective,
  ProfileAvatar,
  useChatOptions,
} from '../features/chat/models';
import {
  conversationQuery,
  insertRow,
  patchRow,
  recentSessions,
  removeRow,
  type SessionRow,
  type SessionsInfiniteData,
} from '../features/chat/sessionQueries';
import { readStudioTarget } from '../features/library/studio/studioApi';
import { MoveConversation, sidebarProjects } from '../features/workspace/ConversationProjects';
import { ApiError, api } from '../lib/api';
import { platformShortcut } from '../lib/shortcut';
import { detachPushSubscription, ensureBrowserPush } from '../lib/pushSubscription';
import { shouldReduceMotion, useMotionSuppressed } from '../lib/motionPreference';

import { motion } from '../lib/theme';
import { useLanguage, usePreferences } from '../lib/language';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';
import { BrandMark } from '../ui/BrandMark';
import { ActionHint } from '../ui/ActionHint';
import { LoadingMark } from '../ui/LoadingMark';
import { Spinner } from '../ui/Spinner';
import { IconButton } from '../ui/IconButton';
import { toast, Toaster } from '../ui/toast';
import {
  AccountIcon,
  ArchiveIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChatIcon,
  CheckIcon,
  DisclosureChevronIcon,
  EllipsisIcon,
  ExamsIcon,
  FileTextIcon,
  GearIcon,
  HelpIcon,
  HomeIcon,
  PanelIcon,
  MoreAppsIcon,
  LanguageIcon,
  LearningIcon,
  LibraryIcon,
  LinkIcon,
  MoonIcon,
  NewChatIcon,
  PencilIcon,
  PinIcon,
  PluginsIcon,
  PlusIcon,
  ProjectsIcon,
  RestoreIcon,
  ScheduledIcon,
  SearchIcon,
  FilterIcon,
  SecurityIcon,
  SidebarIcon,
  SignInIcon,
  SignOutIcon,
  SlidersIcon,
  SunIcon,
  TagIcon,
  TrashIcon,
  UnpinIcon,
  XmarkIcon,
} from '../ui/icons';
import styles from './workspace.module.css';
import searchStyles from './workspaceSearch.module.css';

const libraryNavigation = {
  path: '/library',
  title: { en: 'Library', zh: '资料空间' },
  Icon: LibraryIcon,
};
const projectNavigation = {
  path: '/projects',
  title: { en: 'Projects', zh: '项目' },
  Icon: ProjectsIcon,
};
const navigation = [libraryNavigation, projectNavigation];
const pluginNavigation = {
  path: '/plugins',
  title: { en: 'Plugins', zh: '插件' },
  Icon: PluginsIcon,
};
const secondaryNavigation = [
  pluginNavigation,
  { path: '/exam', title: { en: 'Exams', zh: '考试' }, Icon: ExamsIcon },
  { path: '/scheduled', title: { en: 'Scheduled tasks', zh: '定时任务' }, Icon: ScheduledIcon },
];
const tutorNavigation = {
  path: '/learning',
  title: { en: 'Learning', zh: '学习中心' },
  Icon: LearningIcon,
};
const phoneTabs = [
  { path: '/', title: { en: 'Chat', zh: '主页' }, Icon: HomeIcon },
  tutorNavigation,
];
const phoneMore = [...navigation, ...secondaryNavigation];

type Translate = ReturnType<typeof useLanguage>;
type SessionListKey = readonly ['sessions' | 'sessions-archived', string];

function viewTransitionInProgress(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return document.documentElement.matches(':active-view-transition');
  } catch {
    return false;
  }
}

function scrollPageKey(pathname: string): string {
  if (pathname === '/' || pathname.startsWith('/chat/')) return '/chat';
  if (pathname.startsWith('/learning')) return '/learning';
  return pathname;
}

async function optimisticSessionUpdate(
  client: QueryClient,
  key: SessionListKey,
  update: (data: SessionsInfiniteData | undefined) => SessionsInfiniteData | undefined,
) {
  await client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<SessionsInfiniteData>(key);
  client.setQueryData<SessionsInfiniteData | undefined>(key, update);
  return { previous };
}

function restoreSessionSnapshot(
  client: QueryClient,
  key: SessionListKey,
  previous: SessionsInfiniteData | undefined,
) {
  if (previous === undefined) client.removeQueries({ queryKey: key, exact: true });
  else client.setQueryData(key, previous);
}

function mutationErrorMessage(error: unknown, t: ReturnType<typeof useLanguage>) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401 || status === 403)
    return t({
      en: 'You do not have permission to change this conversation. Sign in again and retry.',
      zh: '没有权限修改这条对话，请重新登录后重试。',
    });
  if (status === 404)
    return t({
      en: 'This conversation may have been removed. Refresh the list and try again.',
      zh: '这条对话可能已被删除，请刷新列表后重试。',
    });
  if (status === 429)
    return t({
      en: 'Too many attempts. Wait a moment and try again.',
      zh: '操作过于频繁，请稍等片刻后重试。',
    });
  return t({
    en: 'Could not update the conversation. Check your connection and try again.',
    zh: '无法更新对话，请检查网络连接后重试。',
  });
}

function mutationErrorToast(error: unknown, t: ReturnType<typeof useLanguage>) {
  toast({
    message: mutationErrorMessage(error, t),
    tone: 'error',
  });
}

function composingKey(event: globalThis.KeyboardEvent) {
  return event.isComposing || event.key === 'Process';
}

function phoneTabIndex(
  pathname: string,
  activeThread: boolean,
  tabs: readonly { path: string }[],
  moreIndex: number,
) {
  if (activeThread) return 0;
  const exact = tabs.findIndex(
    ({ path }) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)),
  );
  if (exact >= 0) return exact;
  return phoneMore.some(({ path }) => pathname.startsWith(path)) ? moreIndex : -1;
}

function prefetchConversation(client: QueryClient, user: string, id: string) {
  client.query(conversationQuery(user, id)).catch(() => undefined);
}

function useVisualViewportKeyboard(
  shellRef: RefObject<HTMLDivElement | null>,
  keyboardAware: boolean,
) {
  useEffect(() => {
    const shell = shellRef.current;
    const visual = window.visualViewport;
    if (!keyboardAware || !shell || !visual) return;
    // Some mobile browsers resize only the visual viewport for the keyboard.
    const sync = () => {
      if (visual.scale === 1 && visual.height + 1 < document.documentElement.clientHeight) {
        shell.style.setProperty('--sc-chat-screen', `${visual.height}px`);
      } else shell.style.removeProperty('--sc-chat-screen');
      /* The tab bar folds away only while the keyboard is genuinely open
         (a large visual-viewport shrink — browser chrome hiding never gets
         near 25%). Collapsing it on mere focus used to stretch the main
         area downward and drag the composer with it; focus growth belongs
         upward, so the bar stays put until the keyboard needs the room. */
      if (visual.scale === 1 && visual.height < document.documentElement.clientHeight * 0.75) {
        shell.dataset.keyboard = '';
      } else delete shell.dataset.keyboard;
    };
    sync();
    visual.addEventListener('resize', sync);
    return () => {
      visual.removeEventListener('resize', sync);
      shell.style.removeProperty('--sc-chat-screen');
      delete shell.dataset.keyboard;
    };
  }, [keyboardAware, shellRef]);
}

function MobileHeaderContent({
  showSlot,
  account,
  pending,
  signIn,
  setMobileHeaderSlot,
}: Readonly<{
  showSlot: boolean;
  account: Account | null | undefined;
  pending: boolean;
  signIn: string;
  setMobileHeaderSlot: (node: HTMLDivElement | null) => void;
}>) {
  const t = useLanguage();
  if (showSlot) return <div className={styles.headerSlot} ref={setMobileHeaderSlot} />;
  if (account) {
    return (
      <ButtonLink
        as={Link}
        to="/"
        variant="ghost"
        size="md"
        className={styles.chromeButton}
        aria-label={t({ en: 'New chat', zh: '新对话' })}
      >
        <NewChatIcon size={20} />
      </ButtonLink>
    );
  }
  if (pending) return null;
  return (
    <ButtonLink as={Link} to={signIn} size="md" className={styles.mobileSignIn}>
      {t({ en: 'Sign in', zh: '登录' })}
    </ButtonLink>
  );
}

/* React Router's useHref resolves absolute URLs against the current route;
   external destinations must pass through unchanged for React Aria links. */
function useAriaHref(href: string) {
  const resolved = useHref(href);
  return /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href) ? href : resolved;
}

function WorkspaceNavigationShell({
  mobile,
  drawerOpened,
  close,
  navLabel,
  rail,
}: Readonly<{
  mobile: boolean;
  drawerOpened: boolean;
  close: () => void;
  navLabel: string;
  rail: ReactElement;
}>) {
  if (!mobile) {
    return (
      <nav className={styles.rail} aria-label={navLabel}>
        {rail}
      </nav>
    );
  }
  return (
    <Drawer
      opened={drawerOpened}
      onClose={close}
      position="left"
      size="min(80vw, 20rem)"
      contentStyle={{ backgroundColor: 'var(--background)' }}
      withCloseButton={false}
      data-workspace-drawer
      aria-label={navLabel}
      classNames={{
        content: styles.drawer,
        body: styles.drawerBody,
      }}
    >
      {rail}
    </Drawer>
  );
}

function WorkspaceMainContent({
  account,
  mobileHeaderSlot,
  openSearch,
}: Readonly<{
  account: ReturnType<typeof useAccount>;
  mobileHeaderSlot: HTMLDivElement | null;
  openSearch: () => void;
}>) {
  const t = useLanguage();
  // Only the first attempt has the boot veil. Keep retries in the pane and
  // don't unmount an open workspace when a background refresh times out.
  if (account.isPending && !account.isFetched) return null;
  if (account.isPending || account.isLoadingError) {
    return (
      <div className="flex items-center justify-center" style={{ padding: '1rem', height: '100%' }}>
        <div className="flex flex-col" style={{ gap: '1rem', alignItems: 'center' }}>
          <Typography.Paragraph style={{ textAlign: 'center' }} role="status">
            {account.isPending
              ? t({ en: 'Reconnecting…', zh: '正在重新连接…' })
              : t({ en: 'Couldn’t open your workspace.', zh: '暂时无法打开工作区。' })}
          </Typography.Paragraph>
          <HeroButton
            size="lg"
            isPending={account.isPending}
            onPress={() => void account.refetch()}
          >
            {account.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </div>
      </div>
    );
  }
  return <Outlet context={{ mobileHeaderSlot, openSearch } satisfies WorkspaceOutletContext} />;
}

function useAccountColorScheme(
  accountTheme: string | undefined,
  setColorScheme: (scheme: 'light' | 'dark' | 'auto') => void,
) {
  useEffect(() => {
    if (hasLocalColorScheme()) return;
    if (accountTheme === 'light' || accountTheme === 'dark') setColorScheme(accountTheme);
    if (accountTheme === 'system') setColorScheme('auto');
  }, [accountTheme, setColorScheme]);
}

// A portalled menu, dialog, or search sheet owns its own shortcuts.
// The mobile Drawer itself handles Escape and focus return.
function ownsWorkspaceShortcut(event: globalThis.KeyboardEvent) {
  return (
    !event.defaultPrevented &&
    !composingKey(event) &&
    !event
      .composedPath()
      .some(
        (node) =>
          node instanceof Element &&
          node.matches('[role="menu"], [role="dialog"]:not([data-workspace-drawer])'),
      )
  );
}

function useWorkspaceHotkeys({
  settingsPage,
  mobile,
  drawerOpened,
  close,
  open,
  openSearch,
  toggleRail,
  signedIn,
  navigate,
}: Readonly<{
  settingsPage: boolean;
  mobile: boolean;
  drawerOpened: boolean;
  close: () => void;
  open: () => void;
  openSearch: () => void;
  toggleRail: () => void;
  signedIn: boolean;
  navigate: ReturnType<typeof useNavigate>;
}>) {
  useHotkeys(
    [
      [
        'mod+,',
        (event) => {
          if (settingsPage || !ownsWorkspaceShortcut(event)) return;
          event.preventDefault();
          if (drawerOpened) close();
          void navigate('/settings', {
            state: { settingsFrom: window.location.pathname + window.location.search },
          });
        },
        { preventDefault: false },
      ],
      [
        'mod+k',
        (event) => {
          if (settingsPage || !ownsWorkspaceShortcut(event)) return;
          event.preventDefault();
          openSearch();
        },
        { preventDefault: false },
      ],
      [
        'mod+\\',
        (event) => {
          if (settingsPage || !ownsWorkspaceShortcut(event)) return;
          event.preventDefault();
          if (mobile) {
            if (drawerOpened) close();
            else open();
          } else {
            if (event.target instanceof Element) {
              event.target
                .closest('[data-workspace-rail]')
                ?.querySelector<HTMLButtonElement>('[data-rail-toggle]')
                ?.focus({ preventScroll: true });
            }
            toggleRail();
          }
        },
        { preventDefault: false },
      ],
      [
        'mod+shift+O',
        (event) => {
          if (!signedIn || !ownsWorkspaceShortcut(event)) return;
          event.preventDefault();
          void navigate('/');
        },
        { preventDefault: false },
      ],
    ],
    [],
  );
}

export interface WorkspaceOutletContext {
  mobileHeaderSlot: HTMLDivElement | null;
  openSearch?: () => void;
}

/* Frequent workspace destinations use a single, interruptible compositor
   fade. Keeping the new content visible from the first paint avoids a blank
   frame and lets the sidebar and mobile drawer respond during navigation.
   Detail links that request a native crossfade skip this animation below. */
function enterPage(el: HTMLElement, restoring: boolean) {
  if (shouldReduceMotion() || document.documentElement.dataset.chatMotion) return;
  const style = getComputedStyle(el);
  const easing = style.getPropertyValue('--ease-out-fluid').trim() || 'ease-out';
  const rise = style.getPropertyValue('--sc-enter-rise').trim() || '4px';
  // History restores an exact reading position. Only forward navigation
  // gets a slight lift, and the rail stays outside the animated stage.
  const start = restoring ? { opacity: 0.84 } : { opacity: 0.78, translate: `0 ${rise}` };
  return el.animate?.([start, { opacity: 1, translate: 'none' }], {
    duration: motion.route,
    easing,
  });
}

function useWorkspaceScroll(pathname: string, key: string) {
  const ref = useRef<HTMLElement>(null);
  const positions = useRef(new Map<string, number>());
  const previous = useRef<string | undefined>(undefined);
  const type = useNavigationType();
  const transitioning = viewTransitionInProgress();
  // Chat owns its scrollbox and keeps one composer across home/thread routes.
  // Learning tabs are one page as well: only their panel changes.
  const page = scrollPageKey(pathname);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let entrance: Animation | undefined;
    if (previous.current && previous.current !== page) {
      el.scrollTop = type === 'POP' ? (positions.current.get(key) ?? 0) : 0;
      // The browser already fades the stage. Fading its contents as well
      // makes the incoming page start transparent and delays readable text.
      if (!transitioning) entrance = enterPage(el, type === 'POP');
    }
    previous.current = page;
    const remember = () => {
      positions.current.set(key, el.scrollTop);
    };
    remember();
    el.addEventListener('scroll', remember, { passive: true });
    return () => {
      entrance?.cancel();
      el.removeEventListener('scroll', remember);
    };
  }, [key, page, type, transitioning]);
  return ref;
}

export default function Workspace() {
  const t = useLanguage();
  const account = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const shellRef = useRef<HTMLDivElement>(null);
  const pageScroll = useWorkspaceScroll(location.pathname, location.key);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [drawerOpened, { open, close }] = useDisclosure(false);
  const [searchOpened, { open: openSearch, close: closeSearch }] = useDisclosure(false);
  const [railCollapsed, setRailCollapsed] = useLocalStorage({
    key: 'socrates-next-sidebar-collapsed',
    defaultValue: false,
  });
  const [mobileHeaderSlot, setMobileHeaderSlot] = useState<HTMLDivElement | null>(null);
  const { setColorScheme } = useAppearance();
  const accountTheme = account.data?.preferences?.theme;
  const activeThread = location.pathname.startsWith('/chat/');
  const homePage = location.pathname === '/';
  const morePage = location.pathname === '/more';

  const settingsPage =
    location.pathname === '/settings' || location.pathname.startsWith('/settings/');
  const keyboardAware = Boolean(mobile && (homePage || activeThread));
  /* The tab bar is gone; the tab list survives only to decide which pages
     wear the floating-sheet chrome. */
  const shellTabs = [...phoneTabs, { path: '/more' }];
  const phoneTab = phoneTabIndex(location.pathname, activeThread, shellTabs, shellTabs.length - 1);
  const tabbed = phoneTab >= 0 && Boolean(account.data);
  const navLabel = t({ en: 'Navigation', zh: '导航' });
  const signIn = `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

  useEffect(() => {
    void useChatOptions.persist.rehydrate().then(() => {
      const state = useChatOptions.getState();
      const directive = normalizeRetiredDirective(state.directive);
      if (directive !== state.directive) state.setDirective(directive);
    });
  }, []);
  /* Push self-heal: sign-out detaches this browser for shared-device hygiene,
     so a later sign-in restores the subscription here rather than depending
     on the user reopening notification settings. ensureBrowserPush no-ops
     unless the browser permission is already granted. */
  const pushEnabled = Boolean(account.data && account.data.preferences?.notifications !== false);
  useEffect(() => {
    if (pushEnabled) void ensureBrowserPush();
  }, [pushEnabled]);
  useAccountColorScheme(accountTheme, setColorScheme);
  useEffect(close, [location.key, mobile, close]);
  useVisualViewportKeyboard(shellRef, keyboardAware);

  const toggleRail = () => setRailCollapsed((previous) => !previous);
  useWorkspaceHotkeys({
    settingsPage,
    mobile: Boolean(mobile),
    drawerOpened,
    close,
    open,
    openSearch,
    toggleRail,
    signedIn: Boolean(account.data),
    navigate,
  });

  const collapsed = Boolean(railCollapsed && !mobile);
  const rail = (
    <Navigation
      key={mobile ? account.data?.id : undefined}
      account={account.data}
      signIn={signIn}
      mobile={Boolean(mobile)}
      collapsed={collapsed}
      loading={account.isPending}
      onToggle={toggleRail}
      onNavigate={close}
      onOpenSearch={openSearch}
    />
  );

  return (
    <AriaRouterProvider navigate={navigate} useHref={useAriaHref}>
      <div
        ref={shellRef}
        className={styles.shell}
        inert={(mobile && drawerOpened) || undefined}
        data-settings-shell={settingsPage || undefined}
        data-rail-collapsed={collapsed || undefined}
        data-quiet-chrome={(!activeThread && !morePage) || undefined}
        data-flat-chrome={morePage || undefined}
        data-tabbed={tabbed || undefined}
        data-phone-chat={(keyboardAware && tabbed) || undefined}
      >
        <a className={styles.skipLink} href="#workspace-main">
          {t({ en: 'Skip to content', zh: '跳到主要内容' })}
        </a>
        {!settingsPage && (
          <header
            className={styles.header}
            data-chat-header={homePage || activeThread || undefined}
            data-thread={activeThread || undefined}
          >
            <IconButton
              className={styles.chromeButton}
              onClick={open}
              label={t({ en: 'Open navigation', zh: '打开导航' })}
              aria-expanded={drawerOpened}
              aria-haspopup="dialog"
            >
              {homePage || activeThread ? <PanelIcon size={20} /> : <SidebarIcon size={20} />}
            </IconButton>
            <MobileHeaderContent
              showSlot={
                activeThread || Boolean(account.data && homePage)
              }
              account={account.data}
              pending={account.isPending}
              signIn={signIn}
              setMobileHeaderSlot={setMobileHeaderSlot}
            />
          </header>
        )}

        {!settingsPage && (
          <WorkspaceNavigationShell
            mobile={Boolean(mobile)}
            drawerOpened={drawerOpened}
            close={close}
            navLabel={navLabel}
            rail={rail}
          />
        )}

        <main
          ref={pageScroll}
          className={styles.main}
          data-route-stage
          data-settings-stage={settingsPage || undefined}
          data-shell-header={!settingsPage || undefined}
          id="workspace-main"
          tabIndex={-1}
        >
          <WorkspaceMainContent
            account={account}
            mobileHeaderSlot={mobileHeaderSlot}
            openSearch={openSearch}
          />
        </main>
        <SearchPalette
          opened={searchOpened}
          onClose={closeSearch}
          onNavigate={close}
          account={account.data}
        />
        <BootOverlay
          pending={account.isPending}
          label={t({ en: 'Loading workspace', zh: '正在加载工作区' })}
        />
        <Toaster />
      </div>
    </AriaRouterProvider>
  );
}

/** Boot loading is a single full-viewport overlay rather than a loader inside
 *  main landmark: the prerendered `HydrateFallback` centers its mark on the
 *  viewport, so a same-sized mark at the same position replaces it in the very
 *  first commit with no horizontal jump and no blank-main gap. Once the
 *  account resolves, one shared fade-out reveals whatever the shell already
 *  has — cached content or route-shaped skeletons — instead of a second round
 *  of independent spinners. */
function BootOverlay({ pending, label }: Readonly<{ pending: boolean; label: string }>) {
  const [state, setState] = useState<'waiting' | 'leaving' | 'gone'>(pending ? 'waiting' : 'gone');
  useEffect(() => {
    if (!pending && state === 'waiting') setState('leaving');
  }, [pending, state]);
  useEffect(() => {
    if (state !== 'leaving') return undefined;
    const timer = window.setTimeout(() => setState('gone'), motion.base);
    return () => window.clearTimeout(timer);
  }, [state]);
  if (state === 'gone') return null;
  return (
    <div className={styles.bootOverlay} data-leaving={state === 'leaving' || undefined}>
      <LoadingMark size={56} label={label} />
    </div>
  );
}

function Navigation({
  account,
  signIn,
  mobile,
  collapsed,
  loading,
  onToggle,
  onNavigate,
  onOpenSearch,
}: Readonly<{
  account: Account | null | undefined;
  signIn: string;
  mobile: boolean;
  collapsed: boolean;
  loading: boolean;
  onToggle: () => void;
  onNavigate: () => void;
  onOpenSearch: () => void;
}>) {
  const t = useLanguage();
  const location = useLocation();
  const reduceMotion = useMotionSuppressed();
  const [historyOpen, setHistoryOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);
  const historyCloseTimer = useRef<number | undefined>(undefined);
  const historyTriggerRef = useRef<HTMLButtonElement>(null);
  const primaryNavigation = [tutorNavigation, libraryNavigation, pluginNavigation];
  const menuNavigation = [projectNavigation, ...secondaryNavigation].filter(
    (item) => item !== pluginNavigation,
  );
  const settingsLinkState = { settingsFrom: location.pathname + location.search };
  const newChat = t({ en: 'New chat', zh: '新对话' });
  const search = t({ en: 'Search chats', zh: '搜索对话' });
  const signInLabel = t({ en: 'Sign in', zh: '登录' });
  const settings = t({ en: 'Settings', zh: '设置' });
  const searchHint = `${search} (${platformShortcut('Ctrl+K')})`;
  const newChatHint = `${newChat} (${platformShortcut('Ctrl+Shift+O')})`;
  const collapseLabel = collapsed
    ? t({ en: 'Expand sidebar', zh: '展开侧边栏' })
    : t({ en: 'Collapse sidebar', zh: '收起侧边栏' });
  const collapseHint = `${collapseLabel} (${platformShortcut('Ctrl+\\')})`;
  const closeNavigationLabel = t({ en: 'Close navigation', zh: '关闭导航' });
  const railToggleLabel = mobile ? closeNavigationLabel : collapseLabel;
  const railToggleHint = mobile ? closeNavigationLabel : collapseHint;
  const historyLabel = t({ en: 'Recents', zh: '最近' });
  const mode = useChatOptions((state) => state.mode);
  const modeLabel = t({ en: 'Conversation mode', zh: '对话模式' });
  const openHistory = () => {
    window.clearTimeout(historyCloseTimer.current);
    setHistoryOpen(true);
  };
  const closeHistorySoon = () => {
    window.clearTimeout(historyCloseTimer.current);
    historyCloseTimer.current = window.setTimeout(() => setHistoryOpen(false), 180);
  };
  const closeRailOverlay = () => {
    setHistoryOpen(false);
    onNavigate();
  };
  useEffect(() => () => window.clearTimeout(historyCloseTimer.current), []);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const handleClick = (event: MouseEvent) => {
      if (!collapsed || !(event.target instanceof Element)) return;
      if (
        event.target.closest('button, a, input, textarea, select, [role="button"], [role="link"]')
      ) {
        return;
      }
      onToggle();
    };
    nav.addEventListener('click', handleClick);
    return () => nav.removeEventListener('click', handleClick);
  }, [collapsed, onToggle]);
  // The rail keeps only the glyph, so the row's name moves into a hover tip.
  const rowTip = (label: string, node: ReactElement) => (
    <ActionHint key={label} label={label} side="right" disabled={!collapsed}>
      {node}
    </ActionHint>
  );
  const searchRow = rowTip(
    searchHint,
    <button
      type="button"
      className={styles.navLink}
      data-rail-search
      onClick={onOpenSearch}
      aria-label={search}
      aria-keyshortcuts="Control+K Meta+K"
      title={collapsed ? undefined : searchHint}
    >
      <span className={styles.navRowBody}>
        <SearchIcon size={20} />
        <span>{search}</span>
      </span>
    </button>,
  );
  const directoryRows = (
    <>
      {primaryNavigation.map(({ path, title, Icon }) => {
        const link = rowTip(
          t(title),
          <NavLink
            key={path}
            to={path}
            prefetch="intent"
            onClick={onNavigate}
            className={styles.navLink}
            aria-label={t(title)}
          >
            <span className={styles.navRowBody}>
              <Icon size={20} />
              <span>{t(title)}</span>
            </span>
          </NavLink>,
        );
        if (path !== libraryNavigation.path || collapsed) return link;
        const createInLibrary = t({ en: 'Create in library', zh: '在资料空间中创建' });
        return (
          <div key={path} className={styles.navRowWithAction}>
            {link}
            <Menu position="right-start" width={238} offset={8}>
              <Menu.Target>
                <button
                  type="button"
                  className={styles.navRowAction}
                  aria-label={createInLibrary}
                  title={createInLibrary}
                >
                  <PlusIcon size={18} />
                </button>
              </Menu.Target>
              <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
                {libraryCreateLinks.map(({ to, Icon, label }) => (
                  <Menu.Item
                    key={to}
                    component={Link}
                    to={to}
                    onClick={onNavigate}
                    leftSection={<Icon size={18} />}
                  >
                    {t(label)}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          </div>
        );
      })}
      <Menu position="right-start" width={196} offset={8}>
        <Menu.Target>
          <button
            type="button"
            className={styles.navLink}
            aria-label={t({ en: 'More', zh: '更多' })}
            data-workspace-more
            data-active={
              menuNavigation.some(
                ({ path }) =>
                  (collapsed || path !== projectNavigation.path) &&
                  location.pathname.startsWith(path),
              ) || undefined
            }
          >
            <span className={styles.navRowBody}>
              <MoreAppsIcon size={20} />
              <span>{t({ en: 'More', zh: '更多' })}</span>
            </span>
          </button>
        </Menu.Target>
        <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
          {menuNavigation.map(({ path, title, Icon }) => (
            <Menu.Item
              key={path}
              component={Link}
              to={path}
              prefetch="intent"
              leftSection={<Icon size={19} />}
              onClick={onNavigate}
              aria-current={location.pathname.startsWith(path) ? 'page' : undefined}
            >
              {t(title)}
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Label>{modeLabel}</Menu.Label>
          <Menu.RadioGroup
            aria-label={modeLabel}
            value={mode}
            onChange={(next) => {
              if (next === 'chat' || next === 'tutor') changeMode(next);
            }}
          >
            <Menu.RadioItem value="chat" closeMenuOnClick>
              <span className={styles.sidebarMenuRow}>
                <ChatIcon size={19} aria-hidden />
                <span>{t({ en: 'Chat', zh: '聊天' })}</span>
              </span>
            </Menu.RadioItem>
            <Menu.RadioItem value="tutor" closeMenuOnClick>
              <span className={styles.sidebarMenuRow}>
                <LearningIcon size={19} aria-hidden />
                <span>{t({ en: 'Tutor', zh: '辅导' })}</span>
              </span>
            </Menu.RadioItem>
          </Menu.RadioGroup>
          <Menu.Divider />
          <Menu.Item
            component={Link}
            to="/settings"
            prefetch="intent"
            viewTransition={!reduceMotion}
            state={settingsLinkState}
            onClick={onNavigate}
            leftSection={<GearIcon size={19} />}
          >
            {settings}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </>
  );
  const accountRows = (
    <>
      {account === null &&
        rowTip(
          signInLabel,
          <Link
            to={signIn}
            onClick={onNavigate}
            className={styles.navLink}
            aria-label={signInLabel}
          >
            <span className={styles.navRowBody}>
              <SignInIcon size={20} />
              <span>{signInLabel}</span>
            </span>
          </Link>,
        )}
      <AccountMenu account={account} close={onNavigate} settingsLinkState={settingsLinkState} />
    </>
  );
  const header = (
    <div className={styles.navHeader}>
      <NavLink
        className={styles.brand}
        to="/"
        end
        aria-label={mobile ? t({ en: 'Home', zh: '主页' }) : undefined}
        onClick={onNavigate}
      >
        <span>Socrates</span>
      </NavLink>
      <div className={styles.navHeaderActions}>
        <ActionHint label={railToggleHint} side="bottom">
          <SdkButton
            variant="ghost"
            isIconOnly
            size="md"
            className={styles.chromeButton}
            data-rail-toggle
            onClick={mobile ? onNavigate : onToggle}
            aria-label={railToggleLabel}
            aria-keyshortcuts={mobile ? undefined : 'Control+\\ Meta+\\'}
            aria-expanded={mobile ? undefined : !collapsed}
            render={(attributes) => <button {...attributes} title={railToggleHint} />}
          >
            {collapsed && <BrandMark />}
            {mobile ? <XmarkIcon size={20} /> : <SidebarIcon size={20} />}
          </SdkButton>
        </ActionHint>
      </div>
    </div>
  );
  if (mobile) {
    const more = t({ en: 'More', zh: '更多' });
    return (
      <div className={styles.nav} data-workspace-rail>
        {header}
        <div className={styles.navScroll}>
          <nav className={styles.phoneDirectory} aria-label={t({ en: 'Sections', zh: '栏目' })}>
            <p className={styles.navGroupLabel}>{t({ en: 'Workspace', zh: '工作空间' })}</p>
            {primaryNavigation.map(({ path, title, Icon }) => (
              <NavLink
                key={path}
                to={path}
                prefetch="intent"
                className={styles.navLink}
                onClick={onNavigate}
              >
                <span className={styles.navRowBody}>
                  <Icon />
                  <span>{t(title)}</span>
                </span>
              </NavLink>
            ))}
            <NavLink to="/more" prefetch="intent" className={styles.navLink} onClick={onNavigate}>
              <span className={styles.navRowBody}>
                <MoreAppsIcon />
                <span>{more}</span>
              </span>
            </NavLink>
          </nav>
          {account && <SidebarProjects user={account.id} close={onNavigate} />}
          {(account || loading) && (
            <RecentConversations user={account?.id ?? ''} close={onNavigate} mobile />
          )}
        </div>
        <div className={styles.phoneCommandDock}>
          <NavLink to="/" end className={styles.newChat} onClick={onNavigate}>
            <NewChatIcon size={18} />
            <span>{newChat}</span>
          </NavLink>
          <ActionHint label={searchHint}>
            <IconButton label={search} onClick={onOpenSearch} className={styles.dockSearch}>
              <SearchIcon size={20} />
            </IconButton>
          </ActionHint>
        </div>
        <div className={styles.navFooter}>
          <AccountMenu account={account} close={onNavigate} settingsLinkState={settingsLinkState} />
        </div>
      </div>
    );
  }
  return (
    <div
      ref={navRef}
      className={styles.nav}
      data-workspace-rail
      data-collapsed={collapsed || undefined}
    >
      {header}
      <div className={styles.navRows}>
        <div className={styles.railCommands}>
        {rowTip(
          newChatHint,
          <NavLink
            to="/"
            end
            onClick={onNavigate}
            className={styles.newChat}
            aria-label={newChat}
            aria-keyshortcuts="Control+Shift+O Meta+Shift+O"
            title={newChatHint}
          >
            <span className={styles.navRowBody}>
              <NewChatIcon size={20} />
              <span>{newChat}</span>
            </span>
          </NavLink>,
        )}
        {searchRow}
        </div>
        {!collapsed && <p className={styles.navGroupLabel}>{t({ en: 'Workspace', zh: '工作空间' })}</p>}
        {!collapsed && directoryRows}
        {collapsed && account && (
          <Popover
            opened={historyOpen}
            onChange={setHistoryOpen}
            position="right-start"
            offset={8}
            width={304}
            styles={{ dropdown: { padding: 0, overflow: 'hidden' } }}
          >
            <Popover.Target>
              <button
                ref={historyTriggerRef}
                type="button"
                className={styles.navLink}
                aria-label={historyLabel}
                title={historyLabel}
                aria-haspopup="dialog"
                aria-expanded={historyOpen}
                onMouseEnter={openHistory}
                onMouseLeave={closeHistorySoon}
                onFocus={openHistory}
                onClick={() => setHistoryOpen((shown) => !shown)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && historyOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setHistoryOpen(false);
                  }
                }}
              >
                <span className={styles.navRowBody}>
                  <ChatIcon size={20} />
                  <span>{historyLabel}</span>
                </span>
              </button>
            </Popover.Target>
            <Popover.Dropdown
              className={styles.railHistoryFlyout}
              onMouseEnter={openHistory}
              onMouseLeave={closeHistorySoon}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setHistoryOpen(false);
                  historyTriggerRef.current?.focus({ preventScroll: true });
                }
              }}
            >
              <div className={styles.railHistoryScroll}>
                <SidebarProjects user={account.id} close={closeRailOverlay} />
                <RecentConversations user={account.id} close={closeRailOverlay} mobile={false} />
              </div>
            </Popover.Dropdown>
          </Popover>
        )}
      </div>
      <div className={styles.navScroll}>
        {!collapsed && location.pathname.startsWith('/library/studio/') && (
          <ActiveStudioDocument id={location.pathname.split('/')[3]} />
        )}
        {account && <SidebarProjects user={account.id} close={onNavigate} />}
        {(account || loading) && (
          <RecentConversations user={account?.id ?? ''} close={onNavigate} mobile={false} />
        )}
      </div>
      <div className={styles.navFooter}>
        {accountRows}
      </div>
    </div>
  );
}

function ActiveStudioDocument({ id }: Readonly<{ id: string }>) {
  const t = useLanguage();
  const { data } = useQuery({
    queryKey: ['studio', id],
    queryFn: ({ signal }) => readStudioTarget(id, signal),
    enabled: Boolean(id),
    staleTime: 30_000,
  });
  const artifact = data?.kind === 'artifact' ? data.artifact : null;
  if (artifact?.type !== 'studio-slides') return null;
  return (
    <div className={styles.activeStudio} aria-current="page" title={artifact.title}>
      <span>{artifact.title || t({ en: 'Untitled presentation', zh: '未命名演示文稿' })}</span>
      <FileTextIcon size={15} />
    </div>
  );
}

interface SearchHit {
  kind: 'session' | 'message';
  id: string;
  sessionId: string;
  title?: string | null;
  topic?: string | null;
  snippet?: string | null;
}

/** The endpoint wraps matches in <mark>; rebuild it as plain React children
 * so the snippet can highlight without ever parsing HTML. */
function Highlighted({ snippet }: Readonly<{ snippet: string }>) {
  const parts = snippet.split(/<\/?mark>/);
  const seen = new Map<string, number>();
  return (
    <>
      {parts.map((part, index) => {
        const occurrence = seen.get(part) ?? 0;
        seen.set(part, occurrence + 1);
        const key = `${part}:${occurrence}`;
        return index % 2 ? <mark key={key}>{part}</mark> : <span key={key}>{part}</span>;
      })}
    </>
  );
}

function SearchPalette({
  opened,
  onClose,
  onNavigate,
  account,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
  onNavigate: () => void;
  account: Account | null | undefined;
}>) {
  const t = useLanguage();
  const navigate = useNavigate();
  const client = useQueryClient();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [query, setQuery] = useState('');
  const [remoteQuery, setRemoteQuery] = useState('');
  const sessions = useInfiniteQuery({
    ...recentSessions(account?.id ?? ''),
    enabled: opened && Boolean(account?.id),
  });
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  const needle = query.trim().toLowerCase();
  useEffect(() => {
    const timer = setTimeout(() => setRemoteQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const remote = useQuery({
    queryKey: ['search-palette', account?.id, remoteQuery],
    queryFn: ({ signal }) =>
      api<{ hits: SearchHit[] }>('/api/v2/search', {
        method: 'POST',
        signal,
        body: JSON.stringify({ q: remoteQuery, limit: 6 }),
      }),
    enabled: opened && Boolean(account) && remoteQuery.length >= 2,
    staleTime: 30_000,
  });
  const sections = [tutorNavigation, ...navigation, ...(needle ? secondaryNavigation : [])];
  const localIds = new Set(rows.map((row) => row.id));
  const titles = new Map(
    rows.filter((row) => row.title || row.topic).map((row) => [row.id, row.title || row.topic!]),
  );
  const currentSearch =
    Boolean(account) && remoteQuery.length >= 2 && remoteQuery.toLocaleLowerCase() === needle;
  const searching = Boolean(account) && needle.length >= 2 && (!currentSearch || remote.isFetching);
  const searchFailed = currentSearch && remote.isError;
  const hits = (currentSearch ? (remote.data?.hits ?? []) : [])
    .filter((hit) => hit.sessionId && (hit.kind === 'message' || !localIds.has(hit.id)))
    .slice(0, 6);
  const matchingSections = sections.filter(
    ({ title }) => !needle || t(title).toLowerCase().includes(needle),
  );
  const conversations = rows
    .filter((row) => !needle || (row.title || row.topic || '').toLowerCase().includes(needle))
    .slice(0, 8);
  const go = (href: string) => {
    onClose();
    onNavigate();
    void navigate(href);
  };
  const prefetch = (href: string) => {
    const id = /^\/chat\/([^/?#]+)/.exec(href)?.[1];
    if (!id || !account?.id) return;
    try {
      prefetchConversation(client, account.id, decodeURIComponent(id));
    } catch {
      prefetchConversation(client, account.id, id);
    }
  };
  const options: {
    key: string;
    href: string;
    group: 'page' | 'chat' | 'hit';
    remote?: boolean;
    content: ReactElement;
  }[] = [
    ...matchingSections.map(({ path, title, Icon }) => ({
      key: `section:${path}`,
      href: path,
      group: 'page' as const,
      content: (
        <>
          <span className={searchStyles.paletteIcon}>
            <Icon size={20} />
          </span>
          <span className={searchStyles.paletteText}>{t(title)}</span>
        </>
      ),
    })),
    ...conversations.map((row) => ({
      key: `chat:${row.id}`,
      href: sessionHref(row),
      group: 'chat' as const,
      content: (
        <>
          <span className={searchStyles.paletteIcon}>
            <ChatIcon size={20} />
          </span>
          <span className={`${searchStyles.paletteText} ${styles.recentTitle}`}>
            {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
          </span>
        </>
      ),
    })),
    ...hits.map((hit) => ({
      key: `hit:${hit.kind}:${hit.id}`,
      href: `/chat/${encodeURIComponent(hit.sessionId)}`,
      group: 'hit' as const,
      remote: true,
      content: (
        <>
          <span className={searchStyles.paletteIcon}>
            <ChatIcon size={20} />
          </span>
          <span className={searchStyles.paletteText}>
            {hit.kind === 'session' || titles.has(hit.sessionId) ? (
              <span>{titles.get(hit.sessionId) || hit.title || hit.topic}</span>
            ) : null}
            {hit.snippet && (
              <small>
                <Highlighted snippet={hit.snippet} />
              </small>
            )}
          </span>
        </>
      ),
    })),
  ];
  const resultsId = useId();
  const resultsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [needle]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeIndex = options.findIndex(({ key }) => key === activeKey);
  const activeId = activeIndex < 0 ? undefined : `${resultsId}-${activeIndex}`;
  useEffect(() => {
    if (!opened) setActiveKey(null);
  }, [opened]);
  useEffect(() => {
    if (opened && activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [opened, activeId]);
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      !options.length ||
      event.defaultPrevented ||
      composingKey(event.nativeEvent) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      let next: number;
      if (activeIndex < 0) next = event.key === 'ArrowDown' ? 0 : options.length - 1;
      else
        next =
          (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      setActiveKey(options[next]!.key);
    } else if (event.key === 'Enter' && (activeIndex >= 0 || needle)) {
      event.preventDefault();
      go(options[Math.max(0, activeIndex)]!.href);
    }
  };
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={720}
      fullScreen={mobile}
      transitionProps={{ duration: 0, exitDuration: 0 }}
      styles={{
        content: {
          backgroundColor: 'var(--overlay)',
          boxShadow: '0 16px 32px -8px rgb(0 0 0 / 19%)',
        },
        overlay: { backgroundColor: 'transparent', backdropFilter: 'none' },
      }}
      withCloseButton={false}
      title={t({ en: 'Search', zh: '搜索' })}
      classNames={{
        content: searchStyles.paletteSheet,
        body: searchStyles.paletteBody,
        header: styles.srOnly,
      }}
    >
      <div className={searchStyles.paletteHeader}>
        <TextInput
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActiveKey(null);
          }}
          className={searchStyles.paletteField}
          classNames={{ input: searchStyles.paletteInput }}
          variant="unstyled"
          placeholder={t({ en: 'Search…', zh: '搜索…' })}
          data-autofocus
          role="combobox"
          aria-expanded={opened}
          aria-controls={resultsId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          onKeyDown={onSearchKeyDown}
          aria-label={t({ en: 'Search', zh: '搜索' })}
        />
        <HeroButton
          variant="ghost"
          size="lg"
          isIconOnly
          aria-label={t({ en: 'Close search', zh: '关闭搜索' })}
          className={searchStyles.paletteClose}
          onPress={onClose}
        >
          <XmarkIcon />
        </HeroButton>
      </div>
      <div ref={resultsRef} className={searchStyles.paletteResults}>
        <div
          className="flex flex-col"
          style={{ gap: 0 }}
          id={resultsId}
          role="listbox"
          aria-label={t({ en: 'Search results', zh: '搜索结果' })}
        >
          {options.map((option, index) => (
            <Fragment key={option.key}>
              {option.group !== options[index - 1]?.group && (
                <p className={searchStyles.paletteSection} aria-hidden="true">
                  {option.group === 'page' && t({ en: 'Pages', zh: '页面' })}
                  {option.group === 'chat' && t({ en: 'Recent chats', zh: '最近对话' })}
                  {option.group === 'hit' && t({ en: 'In messages', zh: '消息内容' })}
                </p>
              )}
              <button
                type="button"
                role="option"
                tabIndex={-1}
                id={`${resultsId}-${index}`}
                aria-selected={index === activeIndex}
                className={
                  option.remote
                    ? `${styles.paletteResult} ${searchStyles.paletteHit}`
                    : styles.paletteResult
                }
                onPointerEnter={() => prefetch(option.href)}
                onPointerDown={() => prefetch(option.href)}
                onFocus={() => prefetch(option.href)}
                onClick={() => go(option.href)}
              >
                {option.content}
              </button>
            </Fragment>
          ))}
        </div>
        {searching && !hits.length && (
          <output className={searchStyles.paletteEmpty}>
            {t({ en: 'Searching…', zh: '正在搜索…' })}
          </output>
        )}
        {searchFailed && (
          <HeroButton variant="ghost" onPress={() => void remote.refetch()}>
            {t({ en: 'Retry message search', zh: '重新搜索消息' })}
          </HeroButton>
        )}
        {!matchingSections.length &&
          !conversations.length &&
          !hits.length &&
          !searching &&
          !searchFailed && (
            <output className={searchStyles.paletteEmpty}>
              {needle
                ? t({
                    en: `No matches for “${query.trim()}”`,
                    zh: `没有「${query.trim()}」的匹配项`,
                  })
                : t({ en: 'No matches', zh: '没有匹配项' })}
              <small className={searchStyles.paletteEmptyHint}>
                {t({
                  en: 'Search covers pages, chat titles and message text.',
                  zh: '搜索范围包括页面、对话标题和消息内容。',
                })}
              </small>
            </output>
          )}
      </div>
    </Modal>
  );
}

type Organization = 'list' | 'projects';

function ConversationListOptions({
  user,
  organization,
  organize,
  mobile,
}: Readonly<{
  user: string;
  organization: Organization;
  organize: (value: Organization) => void;
  mobile: boolean;
}>) {
  const t = useLanguage();
  const client = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const archived = useInfiniteQuery({
    queryKey: ['sessions-archived', user],
    initialPageParam: '',
    enabled: opened,
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams({ archivedOnly: 'true', limit: '40', cursorVersion: '2' });
      if (pageParam) search.set('cursor', pageParam);
      return api<{ sessions: SessionRow[]; nextCursor?: string | null }>(
        `/api/v2/sessions?${search}`,
        { signal },
      );
    },
    getNextPageParam: (page) => page.nextCursor || undefined,
  });
  const archivedRows = archived.data?.pages.flatMap((page) => page.sessions);
  const [deleteTarget, setDeleteTarget] = useState<SessionRow | null>(null);
  const destroy = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v2/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onMutate: async (id) => {
      const archivedKey = ['sessions-archived', user] as const;
      await client.cancelQueries({ queryKey: archivedKey });
      const previousArchived = client.getQueryData<SessionsInfiniteData>(archivedKey);
      client.setQueryData<SessionsInfiniteData | undefined>(archivedKey, (old) =>
        removeRow(old, id),
      );
      return { previousArchived };
    },
    onError: (error, _id, context) => {
      restoreSessionSnapshot(client, ['sessions-archived', user], context?.previousArchived);
      mutationErrorToast(error, t);
    },
    onSettled: () => {
      setDeleteTarget(null);
      void client.invalidateQueries({ queryKey: ['sessions-archived', user] });
    },
  });
  const restore = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v2/sessions/${encodeURIComponent(id)}/archive`, { method: 'DELETE' }),
    onMutate: async (id) => {
      const archivedKey = ['sessions-archived', user] as const;
      const activeKey = ['sessions', user] as const;
      await Promise.all([
        client.cancelQueries({ queryKey: archivedKey }),
        client.cancelQueries({ queryKey: activeKey }),
      ]);
      const previousArchived = client.getQueryData<SessionsInfiniteData>(archivedKey);
      const previousActive = client.getQueryData<SessionsInfiniteData>(activeKey);
      const row = previousArchived?.pages
        .flatMap((page) => page.sessions)
        .find((item) => item.id === id);
      client.setQueryData<SessionsInfiniteData | undefined>(archivedKey, (old) =>
        removeRow(old, id),
      );
      if (row)
        client.setQueryData<SessionsInfiniteData | undefined>(activeKey, (old) =>
          insertRow(old, row),
        );
      return { previousArchived, previousActive };
    },
    onError: (error, _id, context) => {
      restoreSessionSnapshot(client, ['sessions-archived', user], context?.previousArchived);
      restoreSessionSnapshot(client, ['sessions', user], context?.previousActive);
      mutationErrorToast(error, t);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['sessions-archived', user] });
      void client.invalidateQueries({ queryKey: ['sessions', user] });
    },
  });
  return (
    <>
      <Menu position="bottom-start">
        <Menu.Target>
          <SdkButton
            variant="ghost"
            isIconOnly
            size="md"
            className={mobile ? styles.drawerAction : styles.chromeButton}
            aria-label={t({ en: 'Conversation list options', zh: '对话列表选项' })}
            render={(attributes) => (
              <button
                {...attributes}
                title={t({ en: 'Conversation list options', zh: '对话列表选项' })}
              />
            )}
          >
            {mobile ? <SlidersIcon size={20} /> : <EllipsisIcon size={18} />}
          </SdkButton>
        </Menu.Target>
        <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
          <Menu.RadioItem
            value="list"
            checked={organization === 'list'}
            checkIcon={<CheckIcon size={16} />}
            closeMenuOnClick
            onChange={() => organize('list')}
          >
            {t({ en: 'By date', zh: '按时间排列' })}
          </Menu.RadioItem>
          <Menu.RadioItem
            value="projects"
            checked={organization === 'projects'}
            checkIcon={<CheckIcon size={16} />}
            closeMenuOnClick
            onChange={() => organize('projects')}
          >
            {t({ en: 'Group by project', zh: '按项目分组' })}
          </Menu.RadioItem>
          <Menu.Divider />
          <Menu.Item leftSection={<ArchiveIcon width={16} height={16} />} onClick={open}>
            {t({ en: 'Archived conversations', zh: '已归档的对话' })}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Modal
        opened={opened}
        onClose={close}
        title={t({ en: 'Archived conversations', zh: '已归档的对话' })}
        size="md"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem' }}>
          {restore.error && (
            <Alert color="red" role="alert">
              {mutationErrorMessage(restore.error, t)}
            </Alert>
          )}
          {archived.isPending && (
            <Spinner
              size={18}
              label={t({ en: 'Loading archived conversations', zh: '正在加载归档对话' })}
              delayed={false}
            />
          )}
          {archived.error && (
            <Alert color="red">
              {t({
                en: 'Could not load archived conversations. Check your connection and try again.',
                zh: '无法加载归档对话，请检查网络连接后重试。',
              })}
            </Alert>
          )}
          {archivedRows?.length === 0 && (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'No archived conversations.', zh: '暂无归档对话。' })}
            </Typography.Paragraph>
          )}
          {archivedRows?.map((row) => (
            <div
              className="flex items-center"
              style={{ gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
              key={row.id}
            >
              <Typography.Paragraph size="sm" truncate title={row.title || row.topic || undefined}>
                {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
              </Typography.Paragraph>
              <div className="flex items-center" style={{ gap: 4, flexWrap: 'nowrap' }}>
                <HeroButton
                  variant="ghost"
                  size="sm"
                  isPending={restore.isPending && restore.variables === row.id}
                  onPress={() => restore.mutate(row.id)}
                >
                  {restore.isPending && restore.variables === row.id ? (
                    <HeroSpinner size="sm" color="current" />
                  ) : null}
                  <RestoreIcon size={16} />
                  {t({ en: 'Restore', zh: '恢复' })}
                </HeroButton>
                <IconButton
                  compact
                  label={t({
                    en: `Delete ${row.title || row.topic || 'conversation'} forever`,
                    zh: `永久删除 ${row.title || row.topic || '对话'}`,
                  })}
                  onClick={() => setDeleteTarget(row)}
                >
                  <TrashIcon size={16} />
                </IconButton>
              </div>
            </div>
          ))}
          {archived.hasNextPage && (
            <HeroButton
              variant="ghost"
              isPending={archived.isFetchingNextPage}
              onPress={() => void archived.fetchNextPage()}
            >
              {archived.isFetchingNextPage ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Show more', zh: '显示更多' })}
            </HeroButton>
          )}
        </div>
        <Modal
          opened={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          centered
          title={t({ en: 'Delete forever?', zh: '永久删除？' })}
          closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
        >
          <div className="flex flex-col" style={{ gap: '1rem' }}>
            <Typography.Paragraph size="sm">
              {deleteTarget
                ? t({
                    en: `“${deleteTarget.title || deleteTarget.topic || 'Untitled conversation'}” and all of its messages will be permanently deleted. This cannot be undone.`,
                    zh: `“${deleteTarget.title || deleteTarget.topic || '未命名对话'}”及其全部消息将被永久删除。此操作无法撤销。`,
                  })
                : null}
            </Typography.Paragraph>
            {destroy.isError && (
              <Alert color="red" role="alert">
                {mutationErrorMessage(destroy.error, t)}
              </Alert>
            )}
            <div
              className={['flex items-center flex-wrap', styles.modalActions]
                .filter(Boolean)
                .join(' ')}
              style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
            >
              <HeroButton variant="secondary" onPress={() => setDeleteTarget(null)}>
                {t({ en: 'Cancel', zh: '取消' })}
              </HeroButton>
              <HeroButton
                variant="danger"
                isPending={destroy.isPending}
                onPress={() => {
                  if (deleteTarget) destroy.mutate(deleteTarget.id);
                }}
              >
                {destroy.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Delete forever', zh: '永久删除' })}
              </HeroButton>
            </div>
          </div>
        </Modal>
      </Modal>
    </>
  );
}

type RecentGroup = 'pinned' | 'today' | 'yesterday' | 'week' | 'month' | 'older';

const recentLabels = {
  pinned: { en: 'Priorities', zh: '优先事项' },
  today: { en: 'Today', zh: '今天' },
  yesterday: { en: 'Yesterday', zh: '昨天' },
  week: { en: 'Previous 7 days', zh: '过去 7 天' },
  month: { en: 'Previous 30 days', zh: '过去 30 天' },
  older: { en: 'Older', zh: '更早' },
} satisfies Record<RecentGroup, { en: string; zh: string }>;

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

function recentGroup(row: SessionRow, today: number): RecentGroup {
  if (row.pinned) return 'pinned';
  const age = today - calendarDay(new Date(row.updatedAt || row.createdAt || ''));
  if (age <= 0) return 'today';
  if (age === 1) return 'yesterday';
  if (age <= 7) return 'week';
  if (age <= 30) return 'month';
  return 'older';
}

function groupRecentRows(
  rows: readonly SessionRow[],
  byProject: boolean,
  today: number,
): Map<string, SessionRow[]> {
  const groups = new Map<string, SessionRow[]>();
  for (const row of rows) {
    const group = byProject && !row.pinned ? row.projectId || 'unsorted' : recentGroup(row, today);
    const items = groups.get(group);
    if (items) items.push(row);
    else groups.set(group, [row]);
  }
  return groups;
}

function recentGroupOrder(byProject: boolean, groups: Map<string, SessionRow[]>): string[] {
  if (!byProject) return Object.keys(recentLabels);
  return [
    'pinned',
    ...[...groups.keys()].filter((key) => key !== 'pinned' && key !== 'unsorted'),
    'unsorted',
  ];
}

function RecentLoading() {
  const t = useLanguage();
  return (
    <output
      className={styles.recentSkeleton}
      aria-label={t({ en: 'Loading conversations', zh: '正在加载对话' })}
    >
      <span aria-hidden />
      <span aria-hidden />
      <span aria-hidden />
      <span aria-hidden />
    </output>
  );
}

const projectPreviewLimit = 5;

/* Dragging a recent chat onto a project folder moves it there. A plain
   DataTransfer MIME keeps the drag local to the sidebar and avoids colliding
   with file or link drops. */
const SESSION_DRAG_MIME = 'application/x-socrates-session';

function useMoveSessionToProject(user: string) {
  const t = useLanguage();
  const client = useQueryClient();
  const move = useMutation({
    mutationFn: ({ sessionId, projectId }: { sessionId: string; projectId: string | null }) =>
      api(`/api/v2/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectId }),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['sessions', user] });
      void client.invalidateQueries({ queryKey: ['sessions', 'recent'] });
    },
    onError: (error) => mutationErrorToast(error, t),
  });
  return move.mutate;
}

/* A chat opened from the sidebar morphs its title into the thread heading.
   The sidebar row carries the shared view-transition name only in the
   outgoing frame, and only when no thread title already owns it; navigating
   between two chats pairs the old and new headings directly. */
function startSessionTitleTransition(
  event: {
    defaultPrevented: boolean;
    button: number;
    metaKey: boolean;
    altKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    currentTarget: EventTarget & HTMLElement;
    preventDefault(): void;
  },
  href: string,
  navigate: ReturnType<typeof useNavigate>,
): boolean {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey
  ) {
    return false;
  }
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    return false;
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const source = event.currentTarget.querySelector<HTMLElement>('[data-session-title]');
  if (!source) return false;
  event.preventDefault();
  if (document.querySelector('[data-thread-title]')) {
    navigate(href, { viewTransition: true });
    return true;
  }
  source.style.viewTransitionName = 'session-title';
  const transition = document.startViewTransition(() => {
    navigate(href, { flushSync: true });
    source.style.viewTransitionName = '';
  });
  transition.finished.finally(() => {
    source.style.viewTransitionName = '';
  });
  return true;
}

function SidebarProjects({ user, close }: Readonly<{ user: string; close: () => void }>) {
  const t = useLanguage();
  const navigate = useNavigate();
  const projects = useQuery(sidebarProjects(user));
  // Folders and Recent share the same paginated history.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set());
  const folderIdPrefix = useId();
  const location = useLocation();
  const sessions = useInfiniteQuery({ ...recentSessions(user), enabled: Boolean(user) });
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  const [byName, setByName] = useState(false);
  const [closed, setClosed] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const moveToProject = useMoveSessionToProject(user);
  const label = t(projectNavigation.title);
  const items = projects.data?.projects ?? [];
  const ordered = byName ? [...items].sort((a, b) => a.name.localeCompare(b.name)) : items;
  return (
    <nav className={styles.recents} aria-label={label}>
      <div className={`${styles.drawerHeading} ${styles.sectionHead}`}>
        <button
          type="button"
          className={styles.sectionLabel}
          aria-expanded={!closed}
          onClick={() => setClosed((shown) => !shown)}
        >
          {label}
          <DisclosureChevronIcon size={12} aria-hidden />
        </button>
        <div className={styles.sectionActions}>
          <Menu position="bottom-start">
            <Menu.Target>
              <HeroButton
                variant="ghost"
                className={styles.drawerAction}
                aria-label={t({ en: 'Project list options', zh: '项目列表选项' })}
              >
                <SlidersIcon size={16} />
              </HeroButton>
            </Menu.Target>
            <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
              <Menu.RadioItem
                value="default"
                checked={!byName}
                checkIcon={<CheckIcon size={16} />}
                closeMenuOnClick
                onChange={() => setByName(false)}
              >
                {t({ en: 'Default order', zh: '默认排序' })}
              </Menu.RadioItem>
              <Menu.RadioItem
                value="name"
                checked={byName}
                checkIcon={<CheckIcon size={16} />}
                closeMenuOnClick
                onChange={() => setByName(true)}
              >
                {t({ en: 'By name', zh: '按名称排列' })}
              </Menu.RadioItem>
              <Menu.Divider />
              <Menu.Item component={Link} to="/projects" onClick={close}>
                {t({ en: 'Manage projects', zh: '管理项目' })}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Link
            className={styles.drawerAction}
            to="/projects?create=1"
            onClick={close}
            aria-label={t({ en: 'Create project', zh: '创建项目' })}
            title={t({ en: 'Create project', zh: '创建项目' })}
          >
            <PlusIcon size={16} />
          </Link>
        </div>
      </div>
      {!closed && (
      <div className={styles.sectionBody}>
      {projects.isPending && (
        <SkeletonGroup aria-busy="true">
          <Skeleton />
        </SkeletonGroup>
      )}
      {projects.isError && (
        <HeroButton
          variant="ghost"
          className={styles.showMore}
          onClick={() => void projects.refetch()}
        >
          {t({ en: 'Retry projects', zh: '重新加载项目' })}
        </HeroButton>
      )}
      {projects.isSuccess && !items.length && (
        <div className={styles.sectionEmpty}>{t({ en: 'No projects', zh: '没有项目' })}</div>
      )}
      {ordered.map((project) => {
        const chats = rows.filter((row) => row.projectId === project.id);
        const open = expanded.has(project.id);
        const folderClosed = collapsedFolders.has(project.id);
        const folderContentId = folderIdPrefix + '-folder-' + project.id;
        const preview = chats.slice(0, projectPreviewLimit);
        // Keep a selected older chat visible even after collapsing its folder.
        const active = chats.find((row) => sessionHref(row) === location.pathname);
        if (active && !preview.includes(active)) preview[projectPreviewLimit - 1] = active;
        return (
          <div
            key={project.id}
            className={styles.projectGroup}
            data-drop-target={dropTarget === project.id || undefined}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(SESSION_DRAG_MIME)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setDropTarget(project.id);
            }}
            onDragLeave={(event) => {
              const next = event.relatedTarget as Node | null;
              if (!next || !event.currentTarget.contains(next)) {
                setDropTarget((current) => (current === project.id ? null : current));
              }
            }}
            onDrop={(event) => {
              const sessionId = event.dataTransfer.getData(SESSION_DRAG_MIME);
              setDropTarget(null);
              if (!sessionId) return;
              event.preventDefault();
              moveToProject({ sessionId, projectId: project.id });
            }}
          >
            <div className={styles.projectFolderRow} data-contained-current={folderClosed && Boolean(active) || undefined}>
              <NavLink
              className={styles.recentLink}
              to={`/projects/${encodeURIComponent(project.id)}`}
              prefetch="intent"
              onClick={(event) => {
                if (
                  event.defaultPrevented ||
                  event.button !== 0 ||
                  event.metaKey ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.shiftKey
                ) {
                  close();
                  return;
                }
                event.preventDefault();
                close();
                void navigate(`/projects/${encodeURIComponent(project.id)}`, {
                  viewTransition: true,
                });
              }}
              aria-description={
                chats.length === 0 && sessions.isSuccess
                  ? t({ en: 'No chats yet', zh: '暂无聊天' })
                  : undefined
              }
            >
              <ProjectsIcon size={16} />
              <span title={project.name} className={styles.recentTitle}>
                {project.name}
              </span>
              </NavLink>
              {chats.length > 0 && (
                <button
                  type="button"
                  className={styles.projectDisclosure}
                  aria-label={t({
                    en: folderClosed ? 'Expand project chats' : 'Collapse project chats',
                    zh: folderClosed ? '展开项目对话' : '收起项目对话',
                  }) + ': ' + project.name}
                  aria-expanded={!folderClosed}
                  aria-controls={folderContentId}
                  onClick={() => setCollapsedFolders((previous) => {
                    const next = new Set(previous);
                    if (next.has(project.id)) next.delete(project.id);
                    else next.add(project.id);
                    return next;
                  })}
                >
                  <DisclosureChevronIcon size={14} aria-hidden />
                </button>
              )}
            </div>
            {chats.length > 0 ? (
              <div id={folderContentId} className={styles.projectChats} hidden={folderClosed}>
                {(open ? chats : preview).map((row) => (
                  <NavLink
                    key={row.id}
                    className={styles.projectChat}
                    to={sessionHref(row)}
                    prefetch="intent"
                    onClick={(event) => {
                      startSessionTitleTransition(event, sessionHref(row), navigate);
                      close();
                    }}
                  >
                    <span
                      className={styles.recentTitle}
                      data-session-title
                      title={row.title || row.topic || undefined}
                    >
                      {row.title ||
                        row.topic ||
                        t({ en: 'Untitled conversation', zh: '未命名对话' })}
                    </span>
                  </NavLink>
                ))}
                {chats.length > projectPreviewLimit && (
                  <HeroButton
                    variant="ghost"
                    type="button"
                    className={`${styles.projectChat} ${styles.projectToggle}`}
                    aria-expanded={open}
                    onPress={() =>
                      setExpanded((previous) => {
                        const next = new Set(previous);
                        if (next.has(project.id)) next.delete(project.id);
                        else next.add(project.id);
                        return next;
                      })
                    }
                  >
                    {open
                      ? t({ en: 'Show less', zh: '收起' })
                      : t({ en: 'Show more', zh: '展开显示' })}
                  </HeroButton>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
      </div>
      )}
    </nav>
  );
}

function RecentFilters({
  mobile,
  filterOpen,
  filterLabel,
  query,
  onQueryChange,
  allTags,
  tagFilter,
  onTagChange,
  onEscape,
  t,
}: Readonly<{
  mobile: boolean;
  filterOpen: boolean;
  filterLabel: string;
  query: string;
  onQueryChange: (value: string) => void;
  allTags: readonly string[];
  tagFilter: string | null;
  onTagChange: (tag: string | null) => void;
  onEscape: () => void;
  t: Translate;
}>) {
  if (mobile || !filterOpen) return null;
  return (
    <>
      <SdkInput
        type="search"
        autoFocus
        value={query}
        className={styles.recentFilter}
        aria-label={filterLabel}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !composingKey(event.nativeEvent)) {
            event.preventDefault();
            onEscape();
          }
        }}
        placeholder={filterLabel}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      {allTags.length > 0 && (
        <fieldset
          className="flex items-center flex-wrap"
          style={{
            gap: 4,
            marginBlock: 0,
            marginInline: 0,
            marginBlockEnd: 4,
            padding: 0,
            border: 0,
            minInlineSize: 0,
          }}
          aria-label={t({ en: 'Filter by tag', zh: '按标签筛选' })}
        >
          {allTags.map((tag) => (
            <HeroButton
              variant="ghost"
              size="sm"
              key={tag}
              className={styles.filterTag}
              aria-pressed={tagFilter === tag}
              onPress={() => onTagChange(tagFilter === tag ? null : tag)}
            >
              <span className={styles.recentTitle} title={tag}>
                {tag}
              </span>
            </HeroButton>
          ))}
        </fieldset>
      )}
    </>
  );
}

function RecentFooter({
  error,
  hasRows,
  moreLoaded,
  hasNextPage,
  fetchingNextPage,
  mobile,
  onRetry,
  onShowMore,
  t,
}: Readonly<{
  error: boolean;
  hasRows: boolean;
  moreLoaded: boolean;
  hasNextPage: boolean;
  fetchingNextPage: boolean;
  mobile: boolean;
  onRetry: () => void;
  onShowMore: () => void;
  t: Translate;
}>) {
  if (error && !hasRows) {
    return (
      <HeroButton variant="ghost" size="sm" onPress={onRetry}>
        {t({ en: 'Retry conversations', zh: '重新加载对话' })}
      </HeroButton>
    );
  }
  if (!moreLoaded && !hasNextPage) return null;
  return (
    <HeroButton
      variant="ghost"
      size="sm"
      isPending={fetchingNextPage}
      className={mobile ? styles.showMore : undefined}
      onPress={onShowMore}
    >
      {fetchingNextPage ? <HeroSpinner size="sm" color="current" /> : null}
      {t({ en: 'Show more', zh: '显示更多' })}
    </HeroButton>
  );
}

function RecentConversations({
  user,
  close,
  mobile,
}: Readonly<{ user: string; close: () => void; mobile: boolean }>) {
  const t = useLanguage();
  const sessions = useInfiniteQuery({ ...recentSessions(user), enabled: Boolean(user) });
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  const [recentLimit, setRecentLimit] = useState(10);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [filterOpen, filter] = useDisclosure(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const filterLabel = t({ en: 'Filter recent conversations', zh: '筛选最近对话' });
  const closeFilter = () => {
    setQuery('');
    setTagFilter(null);
    filter.close();
    filterButton.current?.focus({ preventScroll: true });
  };
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const [organization, organize] = useLocalStorage<Organization>({
    key: 'socrates-sidebar-organization-v1',
    defaultValue: 'list',
    serialize: (value) => value,
    deserialize: (value) => (value === 'projects' ? 'projects' : 'list'),
  });
  const byProject = organization === 'projects';
  const projects = useQuery({ ...sidebarProjects(user), enabled: Boolean(user) });
  /* Project chats live under their folder in the default list, so they do
     not repeat in Recent. Grouped view still filters by project as before. */
  const projectIds = new Set((projects.data?.projects ?? []).map((project) => project.id));
  const visible = rows.filter(
    (row) =>
      (byProject || !row.projectId || !projectIds.has(row.projectId)) &&
      (!tagFilter || row.tags?.includes(tagFilter)) &&
      (!needle || (row.title || row.topic || '').toLocaleLowerCase().includes(needle)),
  );
  const names = new Map(
    (projects.data?.projects ?? []).map((project) => [project.id, project.name]),
  );
  const today = calendarDay(new Date());
  const limitedOnPhone = mobile && !byProject;
  const groups = groupRecentRows(limitedOnPhone ? visible.slice(0, recentLimit) : visible, byProject, today);
  const groupOrder = recentGroupOrder(byProject, groups);
  const groupLabel = (key: string) => {
    if (!byProject || key === 'pinned') return t(recentLabels[key as RecentGroup]);
    return key === 'unsorted'
      ? t({ en: 'No project', zh: '未归入项目' })
      : names.get(key) || t({ en: 'Project', zh: '项目' });
  };
  const allTags = [...new Set(rows.flatMap((row) => row.tags ?? []))].sort((left, right) =>
    left.localeCompare(right),
  );
  const label = t({ en: 'Chats', zh: '聊天' });
  const flatList = mobile && !byProject;
  const moreLoaded = flatList && visible.length > recentLimit;
  const [closed, setClosed] = useState(false);
  return (
    <nav className={styles.recents} aria-label={label}>
      <div className={`${styles.drawerHeading} ${styles.sectionHead}`}>
        <button
          type="button"
          className={styles.sectionLabel}
          aria-expanded={!closed}
          onClick={() => setClosed((shown) => !shown)}
        >
          {byProject ? label : t({ en: 'Recents', zh: '最近' })}
          <DisclosureChevronIcon size={12} aria-hidden />
        </button>
        {user && (
          <div className={styles.sectionActions}>
            {!mobile && (
              <ActionHint label={filterLabel}>
                <HeroButton
                  variant="ghost"
                  ref={filterButton}
                  isIconOnly
                  className={styles.chromeButton}
                  aria-label={filterLabel}
                  aria-expanded={filterOpen}
                  aria-pressed={filterOpen}
                  onPress={filterOpen ? closeFilter : filter.open}
                >
                  <FilterIcon size={16} />
                </HeroButton>
              </ActionHint>
            )}
            <ConversationListOptions
              user={user}
              organization={organization}
              organize={organize}
              mobile={mobile}
            />
          </div>
        )}
      </div>
      {!closed && (
      <div className={styles.sectionBody}>
      <RecentFilters
        mobile={mobile}
        filterOpen={filterOpen}
        filterLabel={filterLabel}
        query={query}
        onQueryChange={setQuery}
        allTags={allTags}
        tagFilter={tagFilter}
        onTagChange={setTagFilter}
        onEscape={closeFilter}
        t={t}
      />
      {sessions.isPending && <RecentLoading />}
      {byProject && projects.error && (
        <HeroButton variant="ghost" size="sm" onPress={() => void projects.refetch()}>
          {t({ en: 'Retry project names', zh: '重新加载项目名称' })}
        </HeroButton>
      )}
      {groupOrder.map((group) => {
            const items = groups.get(group);
            if (!items?.length) return null;
            return (
              <section key={group} className={styles.recentGroup} aria-label={groupLabel(group)}>
                <p title={groupLabel(group)}>{groupLabel(group)}</p>
                {items.map((row) => (
                  <RecentLink key={row.id} row={row} user={user} close={close} mobile={mobile} />
                ))}
              </section>
            );
          })}
      {(tagFilter || needle) && !visible.length && (
        <Typography.Paragraph size="xs" color="muted">
          {t({ en: 'No matching recent conversations.', zh: '没有匹配的最近对话。' })}
        </Typography.Paragraph>
      )}
      {/* A signed-in account with no history yet is an ordinary state, not a
          blank column: say what belongs here instead of rendering nothing. */}
      {user && !sessions.isPending && !sessions.error && !rows.length && !tagFilter && !needle && (
        <Typography.Paragraph
          size="xs"
          color="muted"
          className={styles.recentEmpty}
          style={{ marginTop: 6 }}
        >
          {t({ en: 'Your conversations will appear here.', zh: '你的对话会显示在这里。' })}
        </Typography.Paragraph>
      )}
      <RecentFooter
        error={Boolean(sessions.error)}
        hasRows={rows.length > 0}
        moreLoaded={moreLoaded}
        hasNextPage={sessions.hasNextPage}
        fetchingNextPage={sessions.isFetchingNextPage}
        mobile={mobile}
        onRetry={() => void sessions.refetch()}
        onShowMore={() => {
          if (flatList) setRecentLimit((limit) => limit + 10);
          if (!moreLoaded) void sessions.fetchNextPage();
        }}
        t={t}
      />
      </div>
      )}
    </nav>
  );
}

function sessionHref(row: SessionRow) {
  return `/${row.kind === 'exam' ? 'exam' : 'chat'}/${encodeURIComponent(row.id)}`;
}

function RecentLink({
  row,
  user,
  close,
  mobile,
}: Readonly<{ row: SessionRow; user: string; close: () => void; mobile: boolean }>) {
  const t = useLanguage();
  const clipboard = useClipboard({ timeout: 1600 });
  const client = useQueryClient();
  const navigate = useNavigate();
  const [menuOpened, setMenuOpened] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useDisclosure(false);
  const [moving, setMoving] = useDisclosure(false);
  const [title, setTitle] = useState(row.title || row.topic || '');
  const linkRef = useRef<HTMLAnchorElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const returnToRow = useRef(false);
  const renameDone = useRef(false);
  /* Press-and-hold opens the row menu on touch devices, where the overflow
     button stays hidden to keep the rows quiet. */
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const holdFired = useRef(false);
  const holdStart = useRef<{ x: number; y: number } | null>(null);
  const cancelHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
    holdStart.current = null;
  };
  useEffect(() => cancelHold, []);
  const href = sessionHref(row);
  const baseTitle = row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' });
  const copyLabel = clipboard.copied
    ? t({ en: 'Link copied', zh: '链接已复制' })
    : t({ en: 'Copy conversation link', zh: '复制对话链接' });
  const sessionsKey = ['sessions', user] as const;
  const invalidate = () => void client.invalidateQueries({ queryKey: ['sessions', user] });
  const prefetch = () => {
    if (row.kind !== 'exam') prefetchConversation(client, user, row.id);
  };
  useEffect(() => {
    if (renaming) {
      renameDone.current = false;
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    } else if (returnToRow.current) {
      returnToRow.current = false;
      linkRef.current?.focus({ preventScroll: true });
    }
  }, [renaming]);
  const rollback = (error: unknown, previous: SessionsInfiniteData | undefined) => {
    restoreSessionSnapshot(client, sessionsKey, previous);
    mutationErrorToast(error, t);
  };
  const rename = useMutation({
    mutationFn: (next: string) =>
      api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: next }),
      }),
    onMutate: (next) =>
      optimisticSessionUpdate(client, sessionsKey, (old) => patchRow(old, row.id, { title: next })),
    onError: (error, _next, context) => rollback(error, context?.previous),
    onSettled: () => {
      invalidate();
      void client.invalidateQueries({ queryKey: ['sessions', 'recent'] });
      void client.invalidateQueries({ queryKey: ['conversation', user, row.id] });
    },
  });
  const pin = useMutation({
    mutationFn: () =>
      api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !row.pinned }),
      }),
    onMutate: () =>
      optimisticSessionUpdate(client, sessionsKey, (old) =>
        patchRow(old, row.id, { pinned: !row.pinned }),
      ),
    onError: (error, _input, context) => rollback(error, context?.previous),
    onSettled: invalidate,
  });
  const undoArchive = () => {
    void (async () => {
      await client.cancelQueries({ queryKey: sessionsKey });
      client.setQueryData<SessionsInfiniteData | undefined>(sessionsKey, (old) =>
        insertRow(old, row),
      );
      try {
        await api(`/api/v2/sessions/${encodeURIComponent(row.id)}/archive`, { method: 'DELETE' });
      } catch (error) {
        client.setQueryData<SessionsInfiniteData | undefined>(sessionsKey, (old) =>
          removeRow(old, row.id),
        );
        mutationErrorToast(error, t);
      } finally {
        invalidate();
        void client.invalidateQueries({ queryKey: ['sessions-archived', user] });
      }
    })();
  };
  const archive = useMutation({
    mutationFn: () =>
      api(`/api/v2/sessions/${encodeURIComponent(row.id)}/archive`, { method: 'POST' }),
    onMutate: async () => {
      setMenuOpened(false);
      if (window.location.pathname === href) void navigate('/', { replace: true });
      return optimisticSessionUpdate(client, sessionsKey, (old) => removeRow(old, row.id));
    },
    onError: (error, _input, context) => rollback(error, context?.previous),
    onSuccess: () => {
      toast({
        message: t({ en: 'Conversation archived', zh: '对话已归档' }),
        action: { label: t({ en: 'Undo', zh: '撤销' }), onClick: undoArchive },
      });
    },
    onSettled: invalidate,
  });
  const [tagging, { open: openTagging, close: closeTagging }] = useDisclosure(false);
  const [tagDraft, setTagDraft] = useState('');
  useEffect(() => {
    if (tagging) setTagDraft((row.tags ?? []).join(', '));
  }, [tagging, row.tags]);
  const saveTags = useMutation({
    mutationFn: (tags: string[]) =>
      api(`/api/v2/sessions/${encodeURIComponent(row.id)}/tags`, {
        method: 'PUT',
        body: JSON.stringify({ tags }),
      }),
    onMutate: (tags) =>
      optimisticSessionUpdate(client, sessionsKey, (old) => patchRow(old, row.id, { tags })),
    onError: (error, _tags, context) => rollback(error, context?.previous),
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, { method: 'DELETE' }),
    onMutate: async () => {
      setConfirming.close();
      setMenuOpened(false);
      if (window.location.pathname === href) void navigate('/', { replace: true });
      return optimisticSessionUpdate(client, sessionsKey, (old) => removeRow(old, row.id));
    },
    onError: (error, _input, context) => rollback(error, context?.previous),
    onSuccess: () => {
      client.removeQueries({ queryKey: ['conversation', user, row.id] });
    },
    onSettled: invalidate,
  });
  const finishRename = (action: 'submit' | 'blur' | 'cancel') => {
    if (!renaming || renameDone.current) return;
    renameDone.current = true;
    returnToRow.current = action !== 'blur';
    const next = title.trim();
    setRenaming(false);
    if (action !== 'cancel' && next && next !== (row.title || row.topic || '')) rename.mutate(next);
  };
  return (
    <div
      className={styles.recentRow}
      onTouchStart={(event) => {
        if (!mobile || renaming) return;
        const touch = event.touches[0];
        holdStart.current = { x: touch.clientX, y: touch.clientY };
        holdTimer.current = setTimeout(() => {
          holdFired.current = true;
          setMenuOpened(true);
        }, 500);
      }}
      onTouchMove={(event) => {
        const start = holdStart.current;
        if (!start) return;
        const touch = event.touches[0];
        if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10)
          cancelHold();
      }}
      onTouchEnd={cancelHold}
      onTouchCancel={cancelHold}
    >
      {renaming ? (
        <form
          className={styles.recentRename}
          onSubmit={(event) => {
            event.preventDefault();
            finishRename('submit');
          }}
        >
          <input
            ref={renameInputRef}
            value={title}
            maxLength={200}
            aria-label={t({ en: 'Conversation name', zh: '对话名称' })}
            onChange={(event) => setTitle(event.currentTarget.value)}
            onBlur={() => finishRename('blur')}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !composingKey(event.nativeEvent)) {
                event.preventDefault();
                finishRename('cancel');
              }
            }}
          />
        </form>
      ) : (
        <NavLink
          ref={linkRef}
          to={href}
          prefetch="intent"
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(SESSION_DRAG_MIME, row.id);
            event.dataTransfer.effectAllowed = 'move';
          }}
          onClick={(event) => {
            if (holdFired.current) {
              holdFired.current = false;
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            startSessionTitleTransition(event, href, navigate);
            close();
          }}
          className={styles.recentLink}
          title={baseTitle}
          onPointerEnter={prefetch}
          onPointerDown={prefetch}
          onFocus={prefetch}
        >
          {row.pinned && <PinIcon size={12} className={styles.pinMark} />}
          <span key={baseTitle} className={styles.recentTitle} data-session-title>
            {baseTitle}
          </span>
          {mobile && row.kind === 'exam' && <ExamsIcon size={16} />}
        </NavLink>
      )}
      <Menu
        opened={menuOpened}
        onChange={setMenuOpened}
        position={mobile ? 'bottom-start' : 'right-start'}
        width={240}
        offset={mobile ? 6 : 8}
      >
        <Menu.Target>
          <SdkButton
            className={styles.recentAction}
            variant="ghost"
            size="sm"
            isIconOnly
            aria-label={t({ en: 'Conversation actions', zh: '对话操作' })}
            aria-expanded={menuOpened}
            aria-haspopup="menu"
            render={(attributes) => <button {...attributes} aria-description={baseTitle} />}
          >
            <EllipsisIcon size={14} />
          </SdkButton>
        </Menu.Target>
        <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
          <Menu.Item
            leftSection={row.pinned ? <UnpinIcon size={16} /> : <PinIcon size={16} />}
            disabled={pin.isPending}
            onClick={() => pin.mutate()}
          >
            {row.pinned ? t({ en: 'Unpin', zh: '取消置顶' }) : t({ en: 'Pin', zh: '置顶' })}
          </Menu.Item>
          <Menu.Item
            leftSection={<PencilIcon size={16} />}
            onClick={() => {
              if (!rename.isError) setTitle(row.title || row.topic || '');
              rename.reset();
              setRenaming(true);
              setMenuOpened(false);
            }}
          >
            {t({ en: 'Rename', zh: '重命名' })}
          </Menu.Item>
          <Menu.Item
            leftSection={<LinkIcon size={15} />}
            onClick={() => {
              clipboard.copy(`${window.location.origin}${href}`);
              toast({ message: t({ en: 'Link copied', zh: '链接已复制' }) });
            }}
          >
            {copyLabel}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item leftSection={<ProjectsIcon size={16} />} onClick={setMoving.open}>
            {t({ en: 'Move to project', zh: '移至项目' })}
          </Menu.Item>
          <Menu.Item
            leftSection={<TagIcon size={16} />}
            onClick={openTagging}
            rightSection={
              row.tags?.length ? (
                <span className={styles.accountMenuValue}>{row.tags.length}</span>
              ) : undefined
            }
          >
            {t({ en: 'Tags', zh: '标签' })}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            leftSection={<ArchiveIcon width={16} height={16} />}
            onClick={() => archive.mutate()}
          >
            {t({ en: 'Archive', zh: '归档' })}
          </Menu.Item>
          <Menu.Item
            color="red"
            className="text-danger"
            leftSection={<TrashIcon size={15} />}
            onClick={setConfirming.open}
          >
            {t({ en: 'Delete', zh: '删除' })}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {moving && <MoveConversation row={row} user={user} close={setMoving.close} />}
      <Modal
        opened={tagging}
        onClose={closeTagging}
        title={t({ en: 'Conversation tags', zh: '对话标签' })}
        size="sm"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const tags = [
              ...new Set(
                tagDraft
                  .split(/[,，]/)
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              ),
            ].slice(0, 12);
            closeTagging();
            setMenuOpened(false);
            saveTags.mutate(tags);
          }}
        >
          <TextInput
            value={tagDraft}
            onChange={(event) => setTagDraft(event.currentTarget.value)}
            data-autofocus
            maxLength={200}
            label={t({ en: 'Tags (comma separated)', zh: '标签（用逗号分隔）' })}
            aria-label={t({ en: 'Tags', zh: '标签' })}
            mb="sm"
          />
          {saveTags.error && (
            <Alert color="red" mb="sm" role="alert">
              {mutationErrorMessage(saveTags.error, t)}
            </Alert>
          )}
          <div
            className={['flex items-center flex-wrap gap-4', styles.modalActions]
              .filter(Boolean)
              .join(' ')}
            style={{ justifyContent: 'flex-end' }}
          >
            <HeroButton variant="secondary" onPress={closeTagging}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton type="submit" isPending={saveTags.isPending}>
              {saveTags.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Save', zh: '保存' })}
            </HeroButton>
          </div>
        </form>
      </Modal>
      <Modal
        opened={confirming}
        onClose={setConfirming.close}
        title={t({ en: 'Delete conversation', zh: '删除对话' })}
        size="sm"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <Typography.Paragraph size="sm" style={{ marginBottom: '1rem' }}>
          {t({
            en:
              'Delete “' +
              baseTitle +
              '”? Messages, artifacts and share links of this conversation are removed too.',
            zh: '删除「' + baseTitle + '」？对话的消息、产物和分享链接都会一并移除。',
          })}
        </Typography.Paragraph>
        {remove.error && (
          <Alert color="red" mb="sm" role="alert">
            {mutationErrorMessage(remove.error, t)}
          </Alert>
        )}
        <div
          className={['flex items-center flex-wrap gap-4', styles.modalActions]
            .filter(Boolean)
            .join(' ')}
          style={{ justifyContent: 'flex-end' }}
        >
          <HeroButton variant="secondary" onPress={setConfirming.close}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton variant="danger" isPending={remove.isPending} onPress={() => remove.mutate()}>
            {remove.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Delete', zh: '删除' })}
          </HeroButton>
        </div>
      </Modal>
      <output className={styles.srOnly}>{clipboard.copied ? copyLabel : null}</output>
    </div>
  );
}

function AccountTriggerContent({
  account,
  name,
}: Readonly<{
  account: Account | null | undefined;
  name: string;
}>) {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : name;
  return (
    <>
      {account ? <ProfileAvatar name={initials} size={24} /> : <AccountIcon />}
      <span className={styles.accountIdentity}>
        <strong title={name}>{name}</strong>
        {account?.tier && <span className={styles.accountPlan}>{account.tier}</span>}
      </span>
    </>
  );
}

function AccountMenu({
  account,
  close,
  settingsLinkState,
}: Readonly<{
  account: Account | null | undefined;
  close: () => void;
  settingsLinkState: { settingsFrom: string };
}>) {
  const t = useLanguage();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const signIn = `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;
  const dark = useResolvedAppearance() === 'dark';
  const { changeColorScheme } = useAppearance();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const [opened, setOpened] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const name = account?.displayName || account?.email || t({ en: 'Preferences', zh: '偏好设置' });
  const shortcuts = [
    { keys: platformShortcut('Ctrl+,'), label: t({ en: 'Settings', zh: '设置' }) },
    { keys: platformShortcut('Ctrl+K'), label: t({ en: 'Search chats', zh: '搜索对话' }) },
    {
      keys: platformShortcut('Ctrl+\\'),
      label: t({ en: 'Collapse or expand sidebar', zh: '收起或展开侧边栏' }),
    },
    { keys: platformShortcut('Ctrl+Shift+O'), label: t({ en: 'New chat', zh: '新对话' }) },
    {
      keys: platformShortcut('Ctrl+F'),
      label: t({ en: 'Find in conversation', zh: '查找对话内容' }),
    },
    { keys: platformShortcut('Ctrl+U'), label: t({ en: 'Add files', zh: '添加文件' }) },
  ];
  const logout = useMutation({
    mutationFn: async () => {
      /* Detach before the session ends: unregistering needs the auth cookie,
         and a shared browser must not keep receiving this account's pushes. */
      await detachPushSubscription();
      return api('/api/v2/auth/logout', { method: 'POST' });
    },
    onSuccess: async () => {
      await client.cancelQueries();
      client.clear();
      client.setQueryData(accountQuery.queryKey, null);
      setOpened(false);
      close();
      void navigate('/', { replace: true });
    },
  });

  return (
    <>
      <Menu opened={opened} onChange={setOpened} position="top-start" width={244} offset={5}>
        <Menu.Target>
          <HeroButton
            variant="ghost"
            className={styles.accountTrigger}
            aria-label={t({ en: 'Account and preferences', zh: '账户与偏好设置' })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !opened || event.nativeEvent.isComposing) return;
              /* Focus moves into the portalled menu one tick after it opens.
                 Until then the trigger still owns Escape; consume it here so
                 the workspace drawer does not treat the same keypress as its
                 own close shortcut. */
              event.preventDefault();
              event.stopPropagation();
              setOpened(false);
            }}
          >
            <AccountTriggerContent account={account} name={name} />
            <ChevronDownIcon className={styles.accountChevron} size={14} />
          </HeroButton>
        </Menu.Target>
        <Menu.Dropdown className={styles.sidebarMenu} data-workspace-menu>
          {account && (
            <>
              <Menu.Label className={styles.accountMenuIdentity}>
                <ProfileAvatar name={name} size={20} />
                <div className={styles.accountMenuDetails}>
                  <strong title={name}>{name}</strong>
                  {(account.tier || (account.email && account.email !== name)) && (
                    <span title={account.tier ? undefined : account.email}>
                      {account.tier || account.email}
                    </span>
                  )}
                </div>
                <ChevronRightIcon size={16} className={styles.accountMenuChevron} aria-hidden />
              </Menu.Label>
              <Menu.Divider />
            </>
          )}
          {!account && (
            <Menu.Item
              component={Link}
              to={signIn}
              onClick={close}
              leftSection={<SignInIcon size={18} />}
            >
              {t({ en: 'Sign in', zh: '登录' })}
            </Menu.Item>
          )}
          <Menu.Item
            component={Link}
            to="/settings"
            prefetch="intent"
            viewTransition
            state={settingsLinkState}
            onClick={close}
            leftSection={<GearIcon size={18} />}
            rightSection={
              <span aria-hidden className={styles.accountMenuValue}>{platformShortcut('Ctrl+,')}</span>
            }
          >
            {t({ en: 'Settings', zh: '设置' })}
          </Menu.Item>
          <Menu.Item
            component={Link}
            to="/admin"
            viewTransition
            onClick={close}
            leftSection={<SecurityIcon size={18} />}
          >
            {t({ en: 'Admin console', zh: '管理控制台' })}
          </Menu.Item>
          <Menu.Item
            leftSection={<HelpIcon size={18} />}
            onClick={() => {
              setOpened(false);
              setShortcutsOpen(true);
            }}
          >
            {t({ en: 'Keyboard shortcuts', zh: '键盘快捷键' })}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            leftSection={dark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
            aria-label={
              dark
                ? t({ en: 'Use light theme', zh: '切换为浅色' })
                : t({ en: 'Use dark theme', zh: '切换为深色' })
            }
            rightSection={
              <span className={styles.accountMenuValue}>
                {dark ? t({ en: 'Light', zh: '浅色' }) : t({ en: 'Dark', zh: '深色' })}
              </span>
            }
            onClick={() => changeColorScheme(dark ? 'light' : 'dark')}
          >
            {t({ en: 'Switch theme', zh: '切换主题' })}
          </Menu.Item>
          <Menu.Item
            leftSection={<LanguageIcon size={18} />}
            aria-label={language === 'zh' ? 'Switch to English' : '切换为中文'}
            rightSection={
              <span className={styles.accountMenuValue}>
                {language === 'zh' ? 'English' : '中文'}
              </span>
            }
            onClick={() => setLanguage(language === 'zh' ? 'en' : 'zh')}
          >
            {t({ en: 'Switch language', zh: '切换语言' })}
          </Menu.Item>
          {account && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<SignOutIcon size={18} />}
                closeMenuOnClick={false}
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                {t({ en: 'Sign out', zh: '退出登录' })}
              </Menu.Item>
            </>
          )}
          {logout.error && (
            <Menu.Label className="text-danger" role="alert">
              {t({
                en: 'Could not sign out. Check your connection and try again.',
                zh: '退出登录失败，请检查网络连接后重试。',
              })}
            </Menu.Label>
          )}
        </Menu.Dropdown>
      </Menu>
      <Modal
        opened={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title={t({ en: 'Keyboard shortcuts', zh: '键盘快捷键' })}
        size="sm"
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem' }}>
          {shortcuts.map(({ keys, label }) => (
            <div
              className="flex items-center"
              style={{ gap: '1rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
              key={label}
            >
              <Typography.Paragraph size="sm">{label}</Typography.Paragraph>
              <kbd className={styles.shortcutChord}>{keys}</kbd>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
