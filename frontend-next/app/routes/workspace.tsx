import {
  ActionIcon, Alert, AppShell, Button, Center, Drawer, Group, Loader, Menu, Modal, SegmentedControl,
  Stack, Text, TextInput, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme,
} from '@mantine/core';
import { useClipboard, useDisclosure, useHotkeys, useMediaQuery, useReducedMotion } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, BookOpenCheck, CircleUserRound, Ellipsis, SlidersHorizontal, Languages, LogIn, LogOut, MessageSquare, Moon, Pencil, Pin, PinOff,
  ShieldCheck, Sun, Tag, Trash2,
} from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import logo from '../../../frontend/public/logo.png?url';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import { ProfileAvatar, useChatOptions } from '../features/chat/models';
import { recentSessions, type SessionRow } from '../features/chat/sessionQueries';
import { api } from '../lib/api';
import { hasLocalColorScheme, useAppearance } from '../lib/display';
import { motion } from '../lib/theme';
import { useLanguage, usePreferences } from '../lib/language';
import {
  CheckIcon, ChevronDownIcon, ExamsIcon, GearIcon, LibraryIcon, LinkIcon, NewChatIcon, PluginsIcon,
  ProjectsIcon, ScheduledIcon, SearchIcon, SidebarCollapseIcon, SidebarIcon,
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
const tutorNavigation = { path: '/learning', title: { en: 'Learning', zh: '学习中心' }, Icon: BookOpenCheck };

export interface WorkspaceOutletContext {
  mobileHeaderSlot: HTMLDivElement | null;
}

export default function Workspace() {
  const t = useLanguage();
  const account = useAccount();
  const location = useLocation();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useReducedMotion();
  const [drawerOpened, { open, close }] = useDisclosure(false);
  const [railCollapsed, { toggle: toggleRail }] = useDisclosure(false);
  const [mobileHeaderSlot, setMobileHeaderSlot] = useState<HTMLDivElement | null>(null);
  const { setColorScheme } = useMantineColorScheme();
  const accountTheme = account.data?.preferences?.theme;
  const activeThread = location.pathname.startsWith('/chat/');
  const homePage = location.pathname === '/';
  const pluginsPage = location.pathname === '/plugins';
  const settingsPage = location.pathname === '/settings' || location.pathname.startsWith('/settings/');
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

  const collapsed = Boolean(railCollapsed && !mobile);
  const rail = (
    <Navigation account={account.data} signIn={signIn} mobile={Boolean(mobile)} collapsed={collapsed}
      onToggle={toggleRail} onNavigate={close} />
  );

  return (
    <AppShell className={styles.shell} withBorder={false} disabled={settingsPage}
      transitionDuration={reduceMotion ? 0 : motion.panel} transitionTimingFunction="var(--sc-ease-panel)"
      header={{ height: { base: 'var(--sc-topbar-height, 56px)', sm: 0 }, offset: false }}
      navbar={{ width: collapsed ? 64 : 260, breakpoint: 'sm', collapsed: { mobile: true } }}>
      <a className={styles.skipLink} href="#workspace-main">{t({ en: 'Skip to content', zh: '跳到主要内容' })}</a>
      {!settingsPage && <AppShell.Header className={styles.header} hiddenFrom="sm">
        <ActionIcon variant="subtle" color="gray" className={styles.chromeButton} onClick={open}
          aria-label={t({ en: 'Open navigation', zh: '打开导航' })} aria-expanded={drawerOpened}
          aria-haspopup="dialog">
          <SidebarIcon size={20} />
        </ActionIcon>
        {activeThread ? <>
          <ActionIcon component={Link} to="/" variant="subtle" color="gray" className={styles.chromeButton}
            aria-label={newChat}><NewChatIcon size={20} /></ActionIcon>
          <div className={styles.headerSlot} ref={setMobileHeaderSlot} />
        </> : pluginsPage ? <>
          <div className={styles.headerSlot} ref={setMobileHeaderSlot} />
        </> : <>
          {homePage && account.data ? <ModeSwitch className={styles.mobileMode} /> : null}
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

      <AppShell.Main className={styles.main} id="workspace-main" tabIndex={-1}>
        {!mobile && homePage && account.data
          ? <div className={styles.modeDock}><ModeSwitch className={styles.modeSwitch} /></div> : null}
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

function ModeSwitch({ className }: { className: string }) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const setMode = useChatOptions((state) => state.setMode);
  return <SegmentedControl size="xs" radius="xl" className={className} value={mode}
    onChange={(value) => setMode(value === 'tutor' ? 'tutor' : 'chat')}
    aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}
    data={[{ value: 'chat', label: t({ en: 'Chat', zh: '聊天' }) },
      { value: 'tutor', label: t({ en: 'Tutor', zh: '辅导' }) }]} />;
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
  useHotkeys([['mod+K', openSearch]]);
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
          {!mobile && (
            <Tooltip label={collapseLabel} position="bottom" withArrow={false}
              events={{ hover: true, focus: true, touch: false }}>
              <ActionIcon variant="subtle" color="gray" className={styles.chromeButton}
                onClick={onToggle} aria-label={collapseLabel} aria-expanded={!collapsed}>
                {collapsed ? <SidebarIcon size={20} /> : <SidebarCollapseIcon size={20} />}
              </ActionIcon>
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
            data-autofocus={mobile || undefined}>
            <SearchIcon size={20} /><span>{search}</span><kbd className={styles.shortcut}>Ctrl K</kbd>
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
              <Ellipsis size={20} /><span>{t({ en: 'More', zh: '更多' })}</span>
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
            <LogIn size={18} strokeWidth={1.7} /><span>{signInLabel}</span>
          </Link>)}
        <AccountMenu account={account} close={onNavigate} />
        {!collapsed && <>
          <ActionIcon variant="subtle" color="gray" className={styles.footerAction}
            aria-label={t({ en: 'Toggle theme', zh: '切换主题' })}
            onClick={() => changeColorScheme(dark ? 'light' : 'dark')}>
            {dark ? <Moon size={16} /> : <Sun size={16} />}
          </ActionIcon>
          <ActionIcon component={Link} to="/settings/display" state={settingsLinkState} onClick={onNavigate} variant="subtle" color="gray"
            className={styles.footerAction} aria-label={t({ en: 'Display settings', zh: '显示设置' })}>
            <SlidersHorizontal size={16} />
          </ActionIcon>
        </>}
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
    queryKey: ['search-palette', remoteQuery],
    queryFn: ({ signal }) => api<{ hits: SearchHit[] }>('/api/v2/search', {
      method: 'POST', signal, body: JSON.stringify({ q: remoteQuery, limit: 6 }),
    }),
    enabled: opened && remoteQuery.length >= 2,
    staleTime: 30_000,
  });
  const sections = showTutor ? [...navigation, tutorNavigation] : navigation;
  const localIds = new Set(rows.map((row) => row.id));
  const titles = new Map(rows.filter((row) => row.title || row.topic).map((row) => [row.id, row.title || row.topic!]));
  const hits = (remote.data?.hits ?? [])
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
  return (
    <Modal opened={opened} onClose={onClose} radius="lg" size={600} withCloseButton={false}
      classNames={{ content: styles.paletteSheet, body: styles.paletteBody }}>
      <TextInput value={query} onChange={(event) => setQuery(event.currentTarget.value)}
        classNames={{ input: styles.paletteInput }} size="md" variant="unstyled"
        placeholder={t({ en: 'Search sections and conversations', zh: '搜索分区和对话' })}
        leftSection={<SearchIcon size={18} />} data-autofocus
        aria-label={t({ en: 'Search', zh: '搜索' })} />
      <Stack gap={2}>
        {matchingSections.map(({ path, title, Icon }) => (
          <button type="button" key={path} className={styles.paletteResult} onClick={() => go(path)}>
            <Icon size={16} />{t(title)}
          </button>
        ))}
        {conversations.map((row) => (
          <button type="button" key={row.id} className={styles.paletteResult}
            onClick={() => go(sessionHref(row))}>
            <MessageSquare size={16} strokeWidth={1.7} />
            {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
          </button>
        ))}
        {hits.length > 0 && <>
          <p className={styles.paletteSection}>{t({ en: 'In messages', zh: '消息内容' })}</p>
          {hits.map((hit) => (
            <button type="button" key={hit.id} className={`${styles.paletteResult} ${styles.paletteHit}`}
              onClick={() => go(`/chat/${encodeURIComponent(hit.sessionId)}`)}>
              <MessageSquare size={16} strokeWidth={1.7} />
              <span>
                {hit.kind === 'session' || titles.has(hit.sessionId)
                  ? <span>{titles.get(hit.sessionId) || hit.title || hit.topic}</span>
                  : null}
                {hit.snippet && <small><Highlighted snippet={hit.snippet} /></small>}
              </span>
            </button>
          ))}
        </>}
        {remoteQuery.length >= 2 && remote.isPending && (
          <p className={styles.paletteEmpty}>{t({ en: 'Searching…', zh: '正在搜索…' })}</p>
        )}
        {!matchingSections.length && !conversations.length && !hits.length && !remote.isPending && (
          <p className={styles.paletteEmpty}>{t({ en: 'No matches', zh: '没有匹配项' })}</p>
        )}
      </Stack>
    </Modal>
  );
}

/** Archived sessions live outside the recent list; this manager is the
 *  only surface that can restore them (the server keeps them for the
 *  account's retention window and still answers archivedOnly). */
function ArchivedSessions({ user }: { user: string }) {
  const t = useLanguage();
  const client = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const archived = useQuery({
    queryKey: ['sessions-archived', user],
    queryFn: ({ signal }) => api<{ sessions: SessionRow[] }>('/api/v2/sessions?archivedOnly=true&limit=100', { signal }),
    enabled: opened,
  });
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
        <ActionIcon variant="subtle" color="gray" className={styles.chromeButton}
          aria-label={t({ en: 'Conversation list options', zh: '对话列表选项' })}>
          <Ellipsis size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<Archive size={16} />} onClick={open}>
          {t({ en: 'Archived conversations', zh: '已归档的对话' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
    <Modal opened={opened} onClose={close} title={t({ en: 'Archived conversations', zh: '已归档的对话' })} size="md">
      <Stack gap="xs">
        {archived.isPending && <Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} />}
        {archived.error && <Alert color="red">{archived.error.message}</Alert>}
        {archived.data?.sessions.length === 0 && (
          <Text size="sm" c="dimmed">{t({ en: 'No archived conversations.', zh: '暂无归档对话。' })}</Text>
        )}
        {(archived.data?.sessions ?? []).map((row) => (
          <Group key={row.id} justify="space-between" gap="sm" wrap="nowrap">
            <Text size="sm" truncate>{row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}</Text>
            <Button variant="light" size="compact-sm" leftSection={<ArchiveRestore size={14} />}
              loading={restore.isPending && restore.variables === row.id}
              onClick={() => restore.mutate(row.id)}>
              {t({ en: 'Restore', zh: '恢复' })}
            </Button>
          </Group>
        ))}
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
  const today = calendarDay(new Date());
  const groups = new Map<RecentGroup, SessionRow[]>();
  for (const row of visible) {
    const group = recentGroup(row, today);
    const items = groups.get(group);
    if (items) items.push(row);
    else groups.set(group, [row]);
  }
  const allTags = [...new Set(rows.flatMap((row) => row.tags ?? []))].sort();
  const label = t({ en: 'Conversations', zh: '对话' });
  return (
    <nav className={styles.recents} aria-label={label}>
      <Group justify="space-between" gap="xs">
        <p className={styles.sectionLabel}>{label}</p>
        <Group gap={2}>
          <ActionIcon variant="subtle" color="gray" className={styles.chromeButton}
            aria-label={t({ en: 'Filter recent conversations', zh: '筛选最近对话' })} aria-expanded={filterOpen}
            onClick={() => { if (filterOpen) setQuery(''); filter.toggle(); }}>
            <SearchIcon size={17} />
          </ActionIcon>
          <ArchivedSessions user={user} />
        </Group>
      </Group>
      {filterOpen && <TextInput type="search" size="xs" autoFocus value={query}
        aria-label={t({ en: 'Filter recent conversations', zh: '筛选最近对话' })}
        placeholder={t({ en: 'Filter chats', zh: '筛选对话' })} onChange={(event) => setQuery(event.currentTarget.value)} />}
      {allTags.length > 0 && (
        <Group gap={4} mb={4} role="group" aria-label={t({ en: 'Filter by tag', zh: '按标签筛选' })}>
          {allTags.map((tag) => (
            <Button key={tag} variant={tagFilter === tag ? 'filled' : 'subtle'} size="compact-xs" radius="xl"
              aria-pressed={tagFilter === tag}
              onClick={() => setTagFilter(tagFilter === tag ? null : tag)}>{tag}</Button>
          ))}
        </Group>
      )}
      {sessions.isPending && <Loader size="xs" mx="sm" aria-label={t({ en: 'Loading conversations', zh: '正在加载对话' })} />}
      {(Object.keys(recentLabels) as RecentGroup[]).map((group) => {
        const items = groups.get(group);
        if (!items?.length) return null;
        return <section key={group} className={styles.recentGroup} aria-label={t(recentLabels[group])}>
          <p>{t(recentLabels[group])}</p>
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
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['sessions', user] }); void client.invalidateQueries({ queryKey: ['conversation'] }); },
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
  return <div className={styles.recentRow} data-pinned={row.pinned || undefined}>
    <NavLink to={href} onClick={close} className={styles.recentLink} title={baseTitle}>
      {row.pinned && <Pin size={12} aria-hidden className={styles.pinMark} />}
      <span className={styles.recentTitle}>{baseTitle}</span>
    </NavLink>
    <ActionIcon className={styles.recentAction} variant="subtle" color="gray"
      aria-label={copyLabel} title={copyLabel} onClick={() => clipboard.copy(`${window.location.origin}${href}`)}>
      {clipboard.copied ? <CheckIcon size={15} /> : <LinkIcon size={15} />}
    </ActionIcon>
    <Menu opened={menuOpened} onChange={setMenuOpened} position="bottom-end" width={190} shadow="md">
      <Menu.Target>
        <ActionIcon className={styles.recentAction} variant="subtle" color="gray"
          aria-label={t({ en: 'Conversation actions', zh: '对话操作' })}
          aria-expanded={menuOpened} aria-haspopup="menu">
          <Ellipsis size={15} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<Pencil size={15} />} onClick={setRenaming.open}>
          {t({ en: 'Rename', zh: '重命名' })}
        </Menu.Item>
        <Menu.Item leftSection={row.pinned ? <PinOff size={15} /> : <Pin size={15} />} onClick={() => pin.mutate()}>
          {row.pinned ? t({ en: 'Unpin', zh: '取消置顶' }) : t({ en: 'Pin', zh: '置顶' })}
        </Menu.Item>
        <Menu.Item leftSection={<LinkIcon size={15} />} onClick={() => clipboard.copy(`${window.location.origin}${href}`)}>
          {copyLabel}
        </Menu.Item>
        <Menu.Item leftSection={<Tag size={15} />} onClick={openTagging}>
          {t({ en: 'Tags', zh: '标签' })}
          {row.tags?.length ? ` · ${row.tags.join(', ')}` : ''}
        </Menu.Item>
        <Menu.Item leftSection={<Archive size={15} />} disabled={archive.isPending} onClick={() => archive.mutate()}>
          {t({ en: 'Archive', zh: '归档' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<Trash2 size={15} />} onClick={setConfirming.open}>
          {t({ en: 'Delete', zh: '删除' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
    <Modal opened={renaming} onClose={setRenaming.close} title={t({ en: 'Rename conversation', zh: '重命名对话' })} size="sm">
      <form onSubmit={(event) => {
        event.preventDefault();
        const next = title.trim();
        if (!next) return;
        rename.mutate(next);
        setRenaming.close();
      }}>
        <TextInput value={title} onChange={(event) => setTitle(event.currentTarget.value)}
          data-autofocus maxLength={200} aria-label={t({ en: 'Conversation name', zh: '对话名称' })} mb="sm" />
        <Group justify="flex-end">
          <Button variant="default" size="compact-sm" onClick={setRenaming.close}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button type="submit" size="compact-sm" loading={rename.isPending}>
            {t({ en: 'Save', zh: '保存' })}
          </Button>
        </Group>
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
  </div>;
}

function AccountMenu({ account, close }: {
  account: Account | null | undefined; close: () => void;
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
          {account ? <ProfileAvatar name={name} size={28} /> : <CircleUserRound size={20} strokeWidth={1.6} />}
          <span className={styles.accountIdentity}>
            <strong>{name}</strong>
            {account?.tier && <span className={styles.accountTier}>{account.tier}</span>}
          </span>
          <ChevronDownIcon className={styles.accountChevron} size={12} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {account && <Menu.Label>{account.email}</Menu.Label>}
        <Menu.Item component={Link} to="/settings" onClick={close} leftSection={<GearIcon size={16} />}>
          {t({ en: 'Settings', zh: '设置' })}
        </Menu.Item>
        {account && <Menu.Item component={Link} to="/settings/account" onClick={close} leftSection={<CircleUserRound size={16} />}>
          {t({ en: 'Account settings', zh: '账户设置' })}
        </Menu.Item>}
        <Menu.Item component={Link} to="/admin" onClick={close} leftSection={<ShieldCheck size={16} />}>
          {t({ en: 'Admin console', zh: '管理控制台' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={dark ? <Sun size={16} /> : <Moon size={16} />}
          onClick={() => changeColorScheme(dark ? 'light' : 'dark')}>
          {dark ? t({ en: 'Use light theme', zh: '切换为浅色' }) : t({ en: 'Use dark theme', zh: '切换为深色' })}
        </Menu.Item>
        <Menu.Item leftSection={<Languages size={16} />} onClick={() => setLanguage(language === 'zh' ? 'en' : 'zh')}>
          {language === 'zh' ? 'Switch to English' : '切换为中文'}
        </Menu.Item>
        {account && <>
          <Menu.Divider />
          <Menu.Item leftSection={<LogOut size={16} />} closeMenuOnClick={false} disabled={logout.isPending}
            onClick={() => logout.mutate()}>{t({ en: 'Sign out', zh: '退出登录' })}</Menu.Item>
        </>}
        {logout.error && <Menu.Label c="red" role="alert">{logout.error.message}</Menu.Label>}
      </Menu.Dropdown>
    </Menu>
  );
}
