import {
  ActionIcon, Alert, AppShell, Button, Center, Drawer, Group, Loader, Menu, Modal,
  Stack, Text, TextInput, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme,
} from '@mantine/core';
import { useClipboard, useDisclosure, useHotkeys, useLocalStorage, useMediaQuery, useOs, useReducedMotion } from '@mantine/hooks';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { Input as SdkInput } from '@openai/apps-sdk-ui/components/Input';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import logo from '../../../frontend/public/logo.png?url';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import { ProfileAvatar, useChatOptions } from '../features/chat/models';
import { recentSessions, type SessionRow } from '../features/chat/sessionQueries';
import { MoveConversation, sidebarProjects } from '../features/workspace/ConversationProjects';
import { api } from '../lib/api';
import { hasLocalColorScheme, useAppearance } from '../lib/display';
import { motion } from '../lib/theme';
import { useLanguage, usePreferences } from '../lib/language';
import { IconButton } from '../ui/IconButton';
import {
  AccountIcon, ArchiveIcon, ChatIcon, CheckIcon, ChevronDownIcon, DisplayIcon, EllipsisIcon, ExamsIcon, GearIcon,
  LanguageIcon, LearningIcon, LibraryIcon, LinkIcon, MoonIcon, NewChatIcon, PencilIcon, PinIcon, PluginsIcon,
  ProjectsIcon, RestoreIcon, ScheduledIcon, SearchIcon, SecurityIcon, SidebarCollapseIcon, SidebarIcon,
  SignInIcon, SignOutIcon, SunIcon, TagIcon, TrashIcon, UnpinIcon, XmarkIcon,
} from '../ui/icons';
import styles from './workspace.module.css';

const navigation = [
  { path: '/library', title: { en: 'Library', zh: '资料库' }, Icon: LibraryIcon },
  { path: '/projects', title: { en: 'Projects', zh: '项目' }, Icon: ProjectsIcon },
];
const secondaryNavigation = [
  { path: '/plugins', title: { en: 'Plugins', zh: '插件' }, Icon: PluginsIcon },
  { path: '/exam', title: { en: 'Exams', zh: '考试' }, Icon: ExamsIcon },
  { path: '/scheduled', title: { en: 'Scheduled tasks', zh: '定时任务' }, Icon: ScheduledIcon },
];
const tutorNavigation = { path: '/learning', title: { en: 'Learning', zh: '学习中心' }, Icon: LearningIcon };

export interface WorkspaceOutletContext {
  mobileHeaderSlot: HTMLDivElement | null;
}

export default function Workspace() {
  const t = useLanguage();
  const account = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const shellRef = useRef<HTMLDivElement>(null);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useReducedMotion();
  const [drawerOpened, { open, close }] = useDisclosure(false);
  const [railCollapsed, setRailCollapsed] = useLocalStorage({ key: 'socrates-next-sidebar-collapsed', defaultValue: false });
  const [mobileHeaderSlot, setMobileHeaderSlot] = useState<HTMLDivElement | null>(null);
  const { setColorScheme } = useMantineColorScheme();
  const accountTheme = account.data?.preferences?.theme;
  const activeThread = location.pathname.startsWith('/chat/');
  const homePage = location.pathname === '/';
  const pluginsPage = location.pathname === '/plugins';
  const settingsPage = location.pathname === '/settings' || location.pathname.startsWith('/settings/');
  const keyboardAware = mobile && (homePage || activeThread);
  const newChat = t({ en: 'New chat', zh: '新对话' });
  const navLabel = t({ en: 'Navigation', zh: '导航' });
  const signIn = `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

  useEffect(() => { void useChatOptions.persist.rehydrate(); }, []);
  useEffect(() => {
    if (hasLocalColorScheme()) return;
    if (accountTheme === 'light' || accountTheme === 'dark') setColorScheme(accountTheme);
    if (accountTheme === 'system') setColorScheme('auto');
  }, [accountTheme, setColorScheme]);
  useEffect(close, [location.key, mobile, close]);
  useEffect(() => {
    const shell = shellRef.current;
    const visual = window.visualViewport;
    if (!keyboardAware || !shell || !visual) return;
    // Some mobile browsers resize only the visual viewport for the keyboard.
    const sync = () => {
      if (visual.scale === 1 && visual.height + 1 < document.documentElement.clientHeight) {
        shell.style.setProperty('--sc-chat-screen', `${visual.height}px`);
      } else shell.style.removeProperty('--sc-chat-screen');
    };
    sync();
    visual.addEventListener('resize', sync);
    return () => {
      visual.removeEventListener('resize', sync);
      shell.style.removeProperty('--sc-chat-screen');
    };
  }, [keyboardAware]);

  const toggleRail = () => setRailCollapsed((previous) => !previous);
  useHotkeys([
    ['mod+\\', (event) => {
      if (settingsPage || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (mobile) { if (drawerOpened) close(); else open(); }
      else toggleRail();
    }, { preventDefault: false }],
    ['mod+shift+O', (event) => {
      if (!account.data || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      void navigate('/');
    }, { preventDefault: false }],
  ], []);

  const collapsed = Boolean(railCollapsed && !mobile);
  const rail = (
    <Navigation account={account.data} signIn={signIn} mobile={Boolean(mobile)} collapsed={collapsed}
      onToggle={toggleRail} onNavigate={close} />
  );

  return (
    <AppShell ref={shellRef} className={styles.shell} withBorder={false} disabled={settingsPage} data-reference-chrome={homePage || pluginsPage || undefined}
      transitionDuration={reduceMotion ? 0 : motion.panel} transitionTimingFunction="var(--sc-ease-panel)"
      header={{ height: { base: 'var(--sc-topbar-height, 56px)', sm: 0 }, offset: false }}
      navbar={{ width: collapsed ? 52 : 260, breakpoint: 'sm', collapsed: { mobile: true } }}>
      <a className={styles.skipLink} href="#workspace-main">{t({ en: 'Skip to content', zh: '跳到主要内容' })}</a>
      {!settingsPage && <AppShell.Header className={styles.header} hiddenFrom="sm">
        <IconButton className={styles.chromeButton} onClick={open}
          aria-label={t({ en: 'Open navigation', zh: '打开导航' })} aria-expanded={drawerOpened}
          aria-haspopup="dialog">
          <SidebarIcon size={20} />
        </IconButton>
        {activeThread ? <>
          <ActionIcon component={Link} to="/" variant="subtle" color="gray" className={styles.chromeButton}
            aria-label={newChat}><NewChatIcon size={20} /></ActionIcon>
          <div className={styles.headerSlot} ref={setMobileHeaderSlot} />
        </> : pluginsPage ? <>
          <div className={styles.headerSlot} ref={setMobileHeaderSlot} />
        </> : <>
          {homePage && account.data && <div className={styles.mobileMode} ref={setMobileHeaderSlot} />}
          {account.data && homePage ? (
            <ActionIcon component={Link} to="/plugins" variant="subtle" color="gray"
              className={styles.chromeButton} aria-label={t({ en: 'Plugins', zh: '插件' })}>
              <PluginsIcon size={21} />
            </ActionIcon>
          ) : account.data ? (
            <ActionIcon component={Link} to="/" variant="subtle" color="gray"
              className={styles.chromeButton} aria-label={newChat}>
              <NewChatIcon size={20} />
            </ActionIcon>
          ) : !account.isPending && <Button component={Link} to={signIn} size="compact-sm" radius="xl">
            {t({ en: 'Sign in', zh: '登录' })}
          </Button>}
        </>}
      </AppShell.Header>}

      {!settingsPage && (mobile ? (
        <Drawer.Root opened={drawerOpened} onClose={close} position="left" size="min(85vw, 20rem)"
          transitionProps={{ duration: reduceMotion ? 0 : motion.drawer, timingFunction: 'var(--sc-ease-panel)' }}>
          <Drawer.Overlay backgroundOpacity={0.38} />
          <Drawer.Content aria-label={navLabel} className={styles.drawer}>
            <Drawer.Body className={styles.drawerBody}>{rail}</Drawer.Body>
          </Drawer.Content>
        </Drawer.Root>
      ) : (
        <AppShell.Navbar visibleFrom="sm" className={styles.rail} aria-label={navLabel}>{rail}</AppShell.Navbar>
      ))}

      <AppShell.Main className={styles.main} data-shell-header={!settingsPage || undefined} id="workspace-main" tabIndex={-1}>
        {account.isPending ? (
          <Center h="100%"><Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} /></Center>
        ) : account.error ? (
          <Center h="100%" p="md"><Alert color="red" title={t({ en: 'Could not load account', zh: '无法加载账户' })}>
            <Stack><Text>{account.error.message}</Text><Button onClick={() => void account.refetch()}>{t({ en: 'Retry', zh: '重试' })}</Button></Stack>
          </Alert></Center>
        ) : <Outlet context={{ mobileHeaderSlot } satisfies WorkspaceOutletContext} />}
      </AppShell.Main>
    </AppShell>
  );
}

function Navigation({ account, signIn, mobile, collapsed, onToggle, onNavigate }: {
  account: Account | null | undefined; signIn: string; mobile: boolean; collapsed: boolean;
  onToggle: () => void; onNavigate: () => void;
}) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const moreNavigation = mode === 'tutor' ? [...secondaryNavigation, tutorNavigation] : secondaryNavigation;
  const location = useLocation();
  const settingsLinkState = { settingsFrom: location.pathname + location.search };
  const dark = useComputedColorScheme('dark', { getInitialValueInEffect: true }) === 'dark';
  const { changeColorScheme } = useAppearance();
  const [searchOpened, { open: openSearch, close: closeSearch }] = useDisclosure(false);
  const os = useOs();
  useHotkeys([['mod+K', (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    openSearch();
  }, { preventDefault: false }]], ['SELECT']);
  const newChat = t({ en: 'New chat', zh: '新对话' });
  const search = t({ en: 'Search chats', zh: '搜索对话' });
  const signInLabel = t({ en: 'Sign in', zh: '登录' });
  const settings = t({ en: 'Settings', zh: '设置' });
  const collapseLabel = collapsed ? t({ en: 'Expand sidebar', zh: '展开侧边栏' })
    : t({ en: 'Collapse sidebar', zh: '收起侧边栏' });
  // The rail keeps only the glyph, so the row's name moves into a hover tip.
  const rowTip = (label: string, node: ReactElement) => (
    <Tooltip key={label} label={label} position="right" withArrow={false} disabled={!collapsed}
      events={{ hover: true, focus: true, touch: false }}>{node}</Tooltip>
  );
  return (
    <div className={styles.nav} data-collapsed={collapsed || undefined}>
      <div className={styles.navHeader}>
        <Link className={styles.brand} to="/" onClick={onNavigate}>
          <img src={logo} width={20} height={20} alt="" /><span>Socrates</span>
        </Link>
        <div className={styles.navHeaderActions}>
          {mobile ? (
            <SdkButton color="secondary" variant="ghost" uniform size="2xl" iconSize="lg"
              onClick={onNavigate} aria-label={t({ en: 'Close navigation', zh: '关闭导航' })}><XmarkIcon /></SdkButton>
          ) : (
            <Tooltip label={collapseLabel} position="bottom" withArrow={false}
              events={{ hover: true, focus: true, touch: false }}>
              <SdkButton color="secondary" variant="ghost" uniform size="md" className={styles.chromeButton}
                onClick={onToggle} aria-label={collapseLabel} aria-expanded={!collapsed}>
                {collapsed ? <SidebarIcon size={20} /> : <SidebarCollapseIcon size={20} />}
              </SdkButton>
            </Tooltip>
          )}
        </div>
      </div>
      <div className={styles.navRows}>
        {rowTip(newChat,
          <Link to="/" onClick={onNavigate} className={styles.newChat} aria-label={newChat}>
            <NewChatIcon size={20} /><span>{newChat}</span>
          </Link>)}
        {rowTip(search,
          <button type="button" className={styles.navLink} onClick={openSearch} aria-label={search}
            aria-keyshortcuts="Control+K Meta+K" data-autofocus={mobile || undefined}>
            <SearchIcon size={20} /><span>{search}</span>
            <kbd aria-hidden className={styles.shortcut}>{os === 'macos' || os === 'ios' ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>)}
        {navigation.map(({ path, title, Icon }) => rowTip(t(title),
          <NavLink key={path} to={path} onClick={onNavigate} className={styles.navLink} aria-label={t(title)}>
            <Icon size={20} /><span>{t(title)}</span>
          </NavLink>))}
        <Menu position="bottom-start" width={180} withinPortal={!mobile}>
          <Menu.Target>
            <button type="button" className={styles.navLink}
              aria-label={t({ en: 'More', zh: '更多' })}
              data-active={moreNavigation.some(({ path }) => location.pathname.startsWith(path)) || undefined}>
              <EllipsisIcon size={20} /><span>{t({ en: 'More', zh: '更多' })}</span>
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            {moreNavigation.map(({ path, title, Icon }) => (
              <Menu.Item key={path} component={Link} to={path} leftSection={<Icon size={18} />} onClick={onNavigate}>
                {t(title)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>
      <div className={styles.navScroll}>
        {account && <RecentConversations user={account.id} close={onNavigate} />}
      </div>
      <div className={styles.navFooter}>
        {account === null && rowTip(signInLabel,
          <Link to={signIn} onClick={onNavigate} className={styles.navLink} aria-label={signInLabel}>
            <SignInIcon size={18} /><span>{signInLabel}</span>
          </Link>)}
        <AccountMenu account={account} close={onNavigate} settingsLinkState={settingsLinkState} />
        {!mobile && !collapsed && (
          <IconButton compact className={styles.footerAction}
            aria-label={t({ en: 'Toggle theme', zh: '切换主题' })}
            onClick={() => changeColorScheme(dark ? 'light' : 'dark')}>
            {dark ? <MoonIcon size={18} /> : <SunIcon size={18} />}
          </IconButton>
        )}
        <Tooltip label={settings} position="top" withArrow={false}
          events={{ hover: true, focus: true, touch: false }}>
          <ActionIcon component={Link} to="/settings" state={settingsLinkState} onClick={onNavigate} variant="subtle" color="gray"
            className={styles.footerAction} aria-label={settings}><GearIcon size={20} /></ActionIcon>
        </Tooltip>
      </div>
      <SearchPalette opened={searchOpened} onClose={closeSearch} onNavigate={onNavigate}
        account={account} showTutor={mode === 'tutor'} />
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
function Highlighted({ snippet }: { snippet: string }) {
  const parts = snippet.split(/<\/?mark>/);
  return <>{parts.map((part, index) => index % 2
    ? <mark key={index}>{part}</mark>
    : <span key={index}>{part}</span>)}</>;
}

function SearchPalette({ opened, onClose, onNavigate, account, showTutor }: {
  opened: boolean; onClose: () => void; onNavigate: () => void; account: Account | null | undefined;
  showTutor: boolean;
}) {
  const t = useLanguage();
  const navigate = useNavigate();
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
    queryFn: ({ signal }) => api<{ hits: SearchHit[] }>('/api/v2/search', {
      method: 'POST', signal, body: JSON.stringify({ q: remoteQuery, limit: 6 }),
    }),
    enabled: opened && Boolean(account) && remoteQuery.length >= 2,
    staleTime: 30_000,
  });
  const sections = [...navigation, ...(needle ? secondaryNavigation : []), ...(showTutor ? [tutorNavigation] : [])];
  const localIds = new Set(rows.map((row) => row.id));
  const titles = new Map(rows.filter((row) => row.title || row.topic).map((row) => [row.id, row.title || row.topic!]));
  const currentSearch = Boolean(account) && remoteQuery.length >= 2 && remoteQuery.toLocaleLowerCase() === needle;
  const searching = Boolean(account) && needle.length >= 2 && (!currentSearch || remote.isFetching);
  const searchFailed = currentSearch && remote.isError;
  const hits = (currentSearch ? remote.data?.hits ?? [] : [])
    .filter((hit) => hit.sessionId && (hit.kind === 'message' || !localIds.has(hit.id)))
    .slice(0, 6);
  const matchingSections = sections.filter(({ title }) =>
    !needle || t(title).toLowerCase().includes(needle));
  const conversations = rows.filter((row) =>
    !needle || (row.title || row.topic || '').toLowerCase().includes(needle)).slice(0, 8);
  const go = (href: string) => {
    onClose();
    onNavigate();
    void navigate(href);
  };
  const options: { key: string; href: string; remote?: boolean; content: ReactElement }[] = [
    ...matchingSections.map(({ path, title, Icon }) => ({
      key: `section:${path}`, href: path,
      content: <><Icon size={16} />{t(title)}</>,
    })),
    ...conversations.map((row) => ({
      key: `chat:${row.id}`, href: sessionHref(row),
      content: <><ChatIcon size={18} /><span className={styles.recentTitle}>{row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}</span></>,
    })),
    ...hits.map((hit) => ({
      key: `hit:${hit.kind}:${hit.id}`, href: `/chat/${encodeURIComponent(hit.sessionId)}`, remote: true,
      content: <><ChatIcon size={18} /><span>{hit.kind === 'session' || titles.has(hit.sessionId) ? <span>{titles.get(hit.sessionId) || hit.title || hit.topic}</span> : null}{hit.snippet && <small><Highlighted snippet={hit.snippet} /></small>}</span></>,
    })),
  ];
  const resultsId = useId();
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
    if (!options.length || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = activeIndex < 0 ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
        : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      setActiveKey(options[next]!.key);
    } else if (event.key === 'Enter' && (activeIndex >= 0 || needle)) {
      event.preventDefault();
      go(options[Math.max(0, activeIndex)]!.href);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} radius="lg" size={600} withCloseButton={false}
      title={t({ en: 'Search', zh: '搜索' })}
      classNames={{ content: styles.paletteSheet, body: styles.paletteBody, header: styles.srOnly }}>
      <div className={styles.paletteHeader}>
        <TextInput value={query} onChange={(event) => { setQuery(event.currentTarget.value); setActiveKey(null); }}
          className={styles.paletteField} classNames={{ input: styles.paletteInput }} size="md" variant="unstyled"
          placeholder={t({ en: 'Search sections and conversations', zh: '搜索分区和对话' })}
          leftSection={<SearchIcon size={18} />} data-autofocus
          role="combobox" aria-expanded={opened} aria-controls={resultsId}
          aria-activedescendant={activeId} aria-autocomplete="list"
          onKeyDown={onSearchKeyDown}
          aria-label={t({ en: 'Search', zh: '搜索' })} />
        <SdkButton uniform size="lg" color="secondary" variant="ghost" aria-label={t({ en: 'Close search', zh: '关闭搜索' })}
          className={styles.paletteClose} onClick={onClose}><XmarkIcon /></SdkButton>
      </div>
      <div className={styles.paletteResults}>
        <Stack gap={2} id={resultsId} role="listbox" aria-label={t({ en: 'Search results', zh: '搜索结果' })}>
          {options.map((option, index) => (
            <Fragment key={option.key}>
              {option.remote && !options[index - 1]?.remote && (
                <p className={styles.paletteSection} role="presentation" aria-hidden="true">
                  {t({ en: 'In messages', zh: '消息内容' })}
                </p>
              )}
              <button type="button" role="option" tabIndex={-1}
                id={`${resultsId}-${index}`}
                aria-selected={index === activeIndex}
                className={option.remote ? `${styles.paletteResult} ${styles.paletteHit}` : styles.paletteResult}
                onClick={() => go(option.href)}>
                {option.content}
              </button>
            </Fragment>
          ))}
        </Stack>
        {searching && !hits.length && (
          <p className={styles.paletteEmpty} role="status">{t({ en: 'Searching…', zh: '正在搜索…' })}</p>
        )}
        {searchFailed && <SdkButton color="secondary" variant="ghost" onClick={() => void remote.refetch()}>
          {t({ en: 'Retry message search', zh: '重新搜索消息' })}
        </SdkButton>}
        {!matchingSections.length && !conversations.length && !hits.length && !searching && !searchFailed && (
          <p className={styles.paletteEmpty} role="status">{t({ en: 'No matches', zh: '没有匹配项' })}</p>
        )}
      </div>
    </Modal>
  );
}

type Organization = 'list' | 'projects';

function ConversationListOptions({ user, organization, organize }: {
  user: string; organization: Organization; organize: (value: Organization) => void;
}) {
  const t = useLanguage();
  const client = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const archived = useInfiniteQuery({
    queryKey: ['sessions-archived', user], initialPageParam: '', enabled: opened,
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams({ archivedOnly: 'true', limit: '40', cursorVersion: '2' });
      if (pageParam) search.set('cursor', pageParam);
      return api<{ sessions: SessionRow[]; nextCursor?: string | null }>(`/api/v2/sessions?${search}`, { signal });
    },
    getNextPageParam: (page) => page.nextCursor || undefined,
  });
  const archivedRows = archived.data?.pages.flatMap((page) => page.sessions);
  const restore = useMutation({
    mutationFn: (id: string) => api(`/api/v2/sessions/${encodeURIComponent(id)}/archive`, { method: 'DELETE' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['sessions-archived', user] });
      void client.invalidateQueries({ queryKey: ['sessions', user] });
    },
  });
  return <>
    <Menu position="bottom-end" withinPortal={false}>
      <Menu.Target>
        <SdkButton color="secondary" variant="ghost" uniform size="md" className={styles.chromeButton}
          aria-label={t({ en: 'Conversation list options', zh: '对话列表选项' })}>
          <EllipsisIcon size={18} />
        </SdkButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.RadioGroup value={organization} onChange={(value) => organize(value === 'projects' ? 'projects' : 'list')}>
          <Menu.RadioItem value="list" closeMenuOnClick checkIcon={<CheckIcon size={16} />}>
            {t({ en: 'By date', zh: '按时间排列' })}
          </Menu.RadioItem>
          <Menu.RadioItem value="projects" closeMenuOnClick checkIcon={<CheckIcon size={16} />}>
            {t({ en: 'Group by project', zh: '按项目分组' })}
          </Menu.RadioItem>
        </Menu.RadioGroup>
        <Menu.Divider />
        <Menu.Item leftSection={<ArchiveIcon width={16} height={16} />} onClick={open}>
          {t({ en: 'Archived conversations', zh: '已归档的对话' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
    <Modal opened={opened} onClose={close} title={t({ en: 'Archived conversations', zh: '已归档的对话' })} size="md">
      <Stack gap="xs">
        {restore.error && <Alert color="red" role="alert">{restore.error.message}</Alert>}
        {archived.isPending && <Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} />}
        {archived.error && <Alert color="red">{archived.error.message}</Alert>}
        {archivedRows?.length === 0 && (
          <Text size="sm" c="dimmed">{t({ en: 'No archived conversations.', zh: '暂无归档对话。' })}</Text>
        )}
        {archivedRows?.map((row) => (
          <Group key={row.id} justify="space-between" gap="sm" wrap="nowrap">
            <Text size="sm" truncate>{row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}</Text>
            <SdkButton color="secondary" variant="ghost" size="sm"
              loading={restore.isPending && restore.variables === row.id}
              onClick={() => restore.mutate(row.id)}>
              <RestoreIcon size={16} />{t({ en: 'Restore', zh: '恢复' })}
            </SdkButton>
          </Group>
        ))}
        {archived.hasNextPage && <SdkButton color="secondary" variant="ghost"
          loading={archived.isFetchingNextPage} onClick={() => void archived.fetchNextPage()}>
          {t({ en: 'Show more', zh: '加载更多' })}
        </SdkButton>}
      </Stack>
    </Modal>
  </>;
}

type RecentGroup = 'pinned' | 'today' | 'yesterday' | 'week' | 'month' | 'older';

const recentLabels = {
  pinned: { en: 'Pinned', zh: '置顶' },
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

function RecentConversations({ user, close }: { user: string; close: () => void }) {
  const t = useLanguage();
  const sessions = useInfiniteQuery(recentSessions(user));
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [filterOpen, filter] = useDisclosure(false);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const visible = rows.filter((row) =>
    (!tagFilter || row.tags?.includes(tagFilter)) &&
    (!needle || (row.title || row.topic || '').toLocaleLowerCase().includes(needle)));
  const [organization, organize] = useLocalStorage<Organization>({
    key: 'socrates-sidebar-organization-v1', defaultValue: 'list',
    serialize: (value) => value, deserialize: (value) => value === 'projects' ? 'projects' : 'list',
  });
  const byProject = organization === 'projects';
  const projects = useQuery({ ...sidebarProjects(user), enabled: byProject && rows.some((row) => row.projectId) });
  const names = new Map(projects.data?.projects.map((project) => [project.id, project.name]));
  const today = calendarDay(new Date());
  const groups = new Map<string, SessionRow[]>();
  for (const row of visible) {
    const group = byProject && !row.pinned ? row.projectId || 'unsorted' : recentGroup(row, today);
    const items = groups.get(group);
    if (items) items.push(row);
    else groups.set(group, [row]);
  }
  const groupOrder = byProject
    ? ['pinned', ...[...groups.keys()].filter((key) => key !== 'pinned' && key !== 'unsorted'), 'unsorted']
    : Object.keys(recentLabels);
  const groupLabel = (key: string) => {
    if (!byProject || key === 'pinned') return t(recentLabels[key as RecentGroup]);
    return key === 'unsorted' ? t({ en: 'No project', zh: '未归入项目' })
      : names.get(key) || t({ en: 'Project', zh: '项目' });
  };
  const allTags = [...new Set(rows.flatMap((row) => row.tags ?? []))].sort();
  const label = t({ en: 'Conversations', zh: '对话' });
  return (
    <nav className={styles.recents} aria-label={label}>
      <Group justify="space-between" gap="xs">
        <p className={styles.sectionLabel}>{label}</p>
        <Group gap={2}>
          <SdkButton color="secondary" variant="ghost" uniform size="md" className={styles.chromeButton}
            aria-label={t({ en: 'Filter recent conversations', zh: '筛选最近对话' })} aria-expanded={filterOpen}
            onClick={() => { if (filterOpen) { setQuery(''); setTagFilter(null); } filter.toggle(); }}>
            <SearchIcon size={17} />
          </SdkButton>
          <ConversationListOptions user={user} organization={organization} organize={organize} />
        </Group>
      </Group>
      {filterOpen && <SdkInput type="search" size="md" autoFocus value={query}
        aria-label={t({ en: 'Filter recent conversations', zh: '筛选最近对话' })}
        placeholder={t({ en: 'Filter chats', zh: '筛选对话' })} onChange={(event) => setQuery(event.currentTarget.value)} />}
      {filterOpen && allTags.length > 0 && (
        <Group gap={4} mb={4} role="group" aria-label={t({ en: 'Filter by tag', zh: '按标签筛选' })}>
          {allTags.map((tag) => (
            <SdkButton key={tag} color="secondary" variant="ghost" size="sm" selected={tagFilter === tag}
              aria-pressed={tagFilter === tag}
              onClick={() => setTagFilter(tagFilter === tag ? null : tag)}>{tag}</SdkButton>
          ))}
        </Group>
      )}
      {sessions.isPending && <Loader size="xs" mx="sm" aria-label={t({ en: 'Loading conversations', zh: '正在加载对话' })} />}
      {byProject && projects.error && <SdkButton color="secondary" variant="ghost" size="sm" onClick={() => void projects.refetch()}>
        {t({ en: 'Retry project names', zh: '重新加载项目名称' })}
      </SdkButton>}
      {groupOrder.map((group) => {
        const items = groups.get(group);
        if (!items?.length) return null;
        return <section key={group} className={styles.recentGroup} aria-label={groupLabel(group)}>
          <p>{groupLabel(group)}</p>
          {items.map((row) => <RecentLink key={row.id} row={row} user={user} close={close} />)}
        </section>;
      })}
      {(tagFilter || needle) && !visible.length && (
        <Text size="xs" c="dimmed">{t({ en: 'No matching recent conversations.', zh: '没有匹配的最近对话。' })}</Text>
      )}
      {sessions.error && !rows.length ? (
        <Button variant="subtle" color="gray" size="compact-sm" onClick={() => void sessions.refetch()}>
          {t({ en: 'Retry conversations', zh: '重新加载对话' })}
        </Button>
      ) : sessions.hasNextPage && (
        <Button variant="subtle" color="gray" size="compact-sm" loading={sessions.isFetchingNextPage}
          onClick={() => void sessions.fetchNextPage()}>
          {t({ en: 'More conversations', zh: '更多对话' })}
        </Button>
      )}
    </nav>
  );
}

function sessionHref(row: SessionRow) {
  return `/${row.kind === 'exam' ? 'exam' : 'chat'}/${encodeURIComponent(row.id)}`;
}

function RecentLink({ row, user, close }: { row: SessionRow; user: string; close: () => void }) {
  const t = useLanguage();
  const clipboard = useClipboard({ timeout: 1600 });
  const client = useQueryClient();
  const navigate = useNavigate();
  const [menuOpened, setMenuOpened] = useState(false);
  const [renaming, setRenaming] = useDisclosure(false);
  const [confirming, setConfirming] = useDisclosure(false);
  const [moving, setMoving] = useDisclosure(false);
  const [title, setTitle] = useState(row.title || row.topic || '');
  const href = sessionHref(row);
  const baseTitle = row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' });
  const copyLabel = clipboard.copied ? t({ en: 'Link copied', zh: '链接已复制' })
    : t({ en: 'Copy conversation link', zh: '复制对话链接' });
  const invalidate = () => void client.invalidateQueries({ queryKey: ['sessions', user] });
  const rename = useMutation({
    mutationFn: (next: string) => api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, {
      method: 'PATCH', body: JSON.stringify({ title: next }),
    }),
    onSuccess: () => {
      invalidate();
      void client.invalidateQueries({ queryKey: ['sessions', 'recent'] });
      void client.invalidateQueries({ queryKey: ['conversation', user, row.id] });
      setRenaming.close();
    },
  });
  const pin = useMutation({
    mutationFn: () => api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, {
      method: 'PATCH', body: JSON.stringify({ pinned: !row.pinned }),
    }),
    onSuccess: invalidate,
  });
  const archive = useMutation({
    mutationFn: () => api(`/api/v2/sessions/${encodeURIComponent(row.id)}/archive`, { method: 'POST' }),
    onSuccess: () => {
      invalidate();
      setMenuOpened(false);
      if (window.location.pathname === href) void navigate('/', { replace: true });
    },
  });
  const [tagging, { open: openTagging, close: closeTagging }] = useDisclosure(false);
  const [tagDraft, setTagDraft] = useState('');
  useEffect(() => { if (tagging) setTagDraft((row.tags ?? []).join(', ')); }, [tagging, row.tags]);
  const saveTags = useMutation({
    mutationFn: (tags: string[]) => api(`/api/v2/sessions/${encodeURIComponent(row.id)}/tags`, {
      method: 'PUT', body: JSON.stringify({ tags }),
    }),
    onSuccess: () => { invalidate(); closeTagging(); setMenuOpened(false); },
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['sessions', user] });
      void client.removeQueries({ queryKey: ['conversation', user, row.id] });
      setMenuOpened(false);
      if (window.location.pathname === href) void navigate('/', { replace: true });
    },
  });
  return <div className={styles.recentRow} data-menu-open={menuOpened || undefined}>
    <NavLink to={href} onClick={close} className={styles.recentLink} title={baseTitle}>
      {row.pinned && <PinIcon size={12} className={styles.pinMark} />}
      <span className={styles.recentTitle}>{baseTitle}</span>
    </NavLink>
    <Menu opened={menuOpened} onChange={setMenuOpened} position="bottom-end" width={190} shadow="md">
      <Menu.Target>
        <SdkButton className={styles.recentAction} variant="ghost" color="secondary" size="sm" uniform
          aria-label={t({ en: 'Conversation actions', zh: '对话操作' })}
          aria-expanded={menuOpened} aria-haspopup="menu">
          <EllipsisIcon size={16} />
        </SdkButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<PencilIcon size={16} />} onClick={() => {
          setTitle(row.title || row.topic || ''); rename.reset(); setRenaming.open();
        }}>
          {t({ en: 'Rename', zh: '重命名' })}
        </Menu.Item>
        <Menu.Item leftSection={row.pinned ? <UnpinIcon size={16} /> : <PinIcon size={16} />} onClick={() => pin.mutate()}>
          {row.pinned ? t({ en: 'Unpin', zh: '取消置顶' }) : t({ en: 'Pin', zh: '置顶' })}
        </Menu.Item>
        <Menu.Item leftSection={<LinkIcon size={15} />} onClick={() => clipboard.copy(`${window.location.origin}${href}`)}>
          {copyLabel}
        </Menu.Item>
        <Menu.Item leftSection={<ProjectsIcon size={16} />} onClick={setMoving.open}>
          {t({ en: 'Move to project', zh: '移至项目' })}
        </Menu.Item>
        <Menu.Item leftSection={<TagIcon size={16} />} onClick={openTagging}>
          {t({ en: 'Tags', zh: '标签' })}
          {row.tags?.length ? ` · ${row.tags.join(', ')}` : ''}
        </Menu.Item>
        <Menu.Item leftSection={<ArchiveIcon width={16} height={16} />} disabled={archive.isPending} onClick={() => archive.mutate()}>
          {t({ en: 'Archive', zh: '归档' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<TrashIcon size={15} />} onClick={setConfirming.open}>
          {t({ en: 'Delete', zh: '删除' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
    {moving && <MoveConversation row={row} user={user} close={setMoving.close} />}
    <Modal opened={renaming} onClose={setRenaming.close} title={t({ en: 'Rename conversation', zh: '重命名对话' })} size="sm">
      <form onSubmit={(event) => {
        event.preventDefault();
        const next = title.trim();
        if (next && !rename.isPending) rename.mutate(next);
      }}>
        <Stack gap="sm">
          <SdkInput size="lg" value={title} onChange={(event) => setTitle(event.currentTarget.value)}
            data-autofocus maxLength={200} aria-label={t({ en: 'Conversation name', zh: '对话名称' })} />
          {rename.error && <Alert color="red" role="alert">{rename.error.message}</Alert>}
          <Group justify="flex-end" gap="xs">
            <SdkButton color="secondary" variant="ghost" onClick={setRenaming.close}>
              {t({ en: 'Cancel', zh: '取消' })}
            </SdkButton>
            <SdkButton color="primary" type="submit" disabled={!title.trim()} loading={rename.isPending}>
              {t({ en: 'Save', zh: '保存' })}
            </SdkButton>
          </Group>
        </Stack>
      </form>
    </Modal>
    <Modal opened={tagging} onClose={closeTagging} title={t({ en: 'Conversation tags', zh: '对话标签' })} size="sm">
      <form onSubmit={(event) => {
        event.preventDefault();
        const tags = [...new Set(tagDraft.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12);
        saveTags.mutate(tags);
      }}>
        <TextInput value={tagDraft} onChange={(event) => setTagDraft(event.currentTarget.value)}
          data-autofocus maxLength={200}
          label={t({ en: 'Tags (comma separated)', zh: '标签（用逗号分隔）' })}
          aria-label={t({ en: 'Tags', zh: '标签' })} mb="sm" />
        {saveTags.error && <Alert color="red" mb="sm">{saveTags.error.message}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" size="compact-sm" onClick={closeTagging}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button type="submit" size="compact-sm" loading={saveTags.isPending}>
            {t({ en: 'Save', zh: '保存' })}
          </Button>
        </Group>
      </form>
    </Modal>
    <Modal opened={confirming} onClose={setConfirming.close} title={t({ en: 'Delete conversation', zh: '删除对话' })} size="sm">
      <Text size="sm" mb="md">
        {t({ en: 'Delete “' + baseTitle + '”? Messages, artifacts and share links of this conversation are removed too.',
          zh: '删除「' + baseTitle + '」？对话的消息、产物和分享链接都会一并移除。' })}
      </Text>
      <Group justify="flex-end">
        <Button variant="default" size="compact-sm" onClick={setConfirming.close}>
          {t({ en: 'Cancel', zh: '取消' })}
        </Button>
        <Button color="red" size="compact-sm" loading={remove.isPending} onClick={() => remove.mutate()}>
          {t({ en: 'Delete', zh: '删除' })}
        </Button>
      </Group>
    </Modal>
    <span className={styles.srOnly} role="status">{clipboard.copied ? copyLabel : null}</span>
  </div>;
}

function AccountMenu({ account, close, settingsLinkState }: {
  account: Account | null | undefined; close: () => void; settingsLinkState: { settingsFrom: string };
}) {
  const t = useLanguage();
  const client = useQueryClient();
  const navigate = useNavigate();
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const { changeColorScheme } = useAppearance();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const [opened, setOpened] = useState(false);
  const name = account?.displayName || account?.email || t({ en: 'Preferences', zh: '偏好设置' });
  const logout = useMutation({
    mutationFn: () => api('/api/v2/auth/logout', { method: 'POST' }),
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
    <Menu opened={opened} onChange={setOpened} position="top-start"
      width={232} offset={5} shadow="md" withinPortal={false}>
      <Menu.Target>
        <UnstyledButton className={styles.accountTrigger} aria-label={t({ en: 'Account and preferences', zh: '账户与偏好设置' })}>
          {account ? <ProfileAvatar name={name} size={28} /> : <AccountIcon />}
          <span className={styles.accountIdentity}>
            <strong>{name}</strong>
            {account?.tier && <span className={styles.accountTier}>{account.tier}</span>}
          </span>
          <ChevronDownIcon className={styles.accountChevron} size={12} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {account && <Menu.Label>{account.email}</Menu.Label>}
        <Menu.Item component={Link} to="/settings" state={settingsLinkState} onClick={close} leftSection={<GearIcon size={16} />}>
          {t({ en: 'Settings', zh: '设置' })}
        </Menu.Item>
        <Menu.Item component={Link} to="/settings/display" state={settingsLinkState} onClick={close} leftSection={<DisplayIcon size={16} />}>
          {t({ en: 'Display settings', zh: '显示设置' })}
        </Menu.Item>
        {account && <Menu.Item component={Link} to="/settings/account" state={settingsLinkState} onClick={close} leftSection={<AccountIcon size={16} />}>
          {t({ en: 'Account settings', zh: '账户设置' })}
        </Menu.Item>}
        <Menu.Item component={Link} to="/admin" onClick={close} leftSection={<SecurityIcon size={16} />}>
          {t({ en: 'Admin console', zh: '管理控制台' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={dark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
          onClick={() => changeColorScheme(dark ? 'light' : 'dark')}>
          {dark ? t({ en: 'Use light theme', zh: '切换为浅色' }) : t({ en: 'Use dark theme', zh: '切换为深色' })}
        </Menu.Item>
        <Menu.Item leftSection={<LanguageIcon size={16} />} onClick={() => setLanguage(language === 'zh' ? 'en' : 'zh')}>
          {language === 'zh' ? 'Switch to English' : '切换为中文'}
        </Menu.Item>
        {account && <>
          <Menu.Divider />
          <Menu.Item leftSection={<SignOutIcon size={16} />} closeMenuOnClick={false} disabled={logout.isPending}
            onClick={() => logout.mutate()}>{t({ en: 'Sign out', zh: '退出登录' })}</Menu.Item>
        </>}
        {logout.error && <Menu.Label c="red" role="alert">{logout.error.message}</Menu.Label>}
      </Menu.Dropdown>
    </Menu>
  );
}
