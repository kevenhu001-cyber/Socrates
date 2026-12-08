import {
  ActionIcon, Alert, AppShell, Button, Center, Drawer, Loader, Menu, Modal, SegmentedControl,
  Stack, Text, TextInput, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme,
} from '@mantine/core';
import { useClipboard, useDisclosure, useMediaQuery, useReducedMotion } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CircleUserRound, Languages, LogIn, LogOut, MessageSquare, Moon, Sun,
} from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import logo from '../../../frontend/public/logo.png?url';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import { ProfileAvatar, useChatOptions } from '../features/chat/models';
import { recentSessions, type SessionRow } from '../features/chat/sessionQueries';
import { api } from '../lib/api';
import { useLanguage, usePreferences } from '../lib/language';
import {
  CheckIcon, ChevronDownIcon, ExamsIcon, GearIcon, LibraryIcon, LinkIcon, NewChatIcon, PluginsIcon,
  ProjectsIcon, ScheduledIcon, SearchIcon, SidebarCollapseIcon, SidebarIcon,
} from '../ui/icons';
import styles from './workspace.module.css';

const navigation = [
  { path: '/projects', title: { en: 'Projects', zh: '项目' }, Icon: ProjectsIcon },
  { path: '/library', title: { en: 'Library', zh: '资料库' }, Icon: LibraryIcon },
  { path: '/plugins', title: { en: 'Plugins', zh: '插件' }, Icon: PluginsIcon },
  { path: '/exam', title: { en: 'Exams', zh: '考试' }, Icon: ExamsIcon },
  { path: '/scheduled', title: { en: 'Scheduled tasks', zh: '定时任务' }, Icon: ScheduledIcon },
];

export default function Workspace() {
  const t = useLanguage();
  const account = useAccount();
  const location = useLocation();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useReducedMotion();
  const [drawerOpened, { open, close }] = useDisclosure(false);
  const [railCollapsed, { toggle: toggleRail }] = useDisclosure(false);
  const [mobileThreadHeader, setMobileThreadHeader] = useState<HTMLDivElement | null>(null);
  const { setColorScheme } = useMantineColorScheme();
  const accountTheme = account.data?.preferences?.theme;
  const activeThread = location.pathname.startsWith('/chat/');
  const newChat = t({ en: 'New chat', zh: '新对话' });
  const navLabel = t({ en: 'Navigation', zh: '导航' });
  const signIn = `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

  useEffect(() => { void useChatOptions.persist.rehydrate(); }, []);
  useEffect(() => {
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
    <AppShell className={styles.shell} withBorder={false}
      transitionDuration={reduceMotion ? 0 : 220} transitionTimingFunction="var(--sc-ease-panel)"
      header={{ height: { base: 'var(--sc-topbar-height, 56px)', sm: 0 }, offset: false }}
      navbar={{ width: collapsed ? 64 : 288, breakpoint: 'sm', collapsed: { mobile: true } }}>
      <AppShell.Header className={styles.header} hiddenFrom="sm">
        <ActionIcon variant="subtle" color="gray" className={styles.chromeButton} onClick={open}
          aria-label={t({ en: 'Open navigation', zh: '打开导航' })} aria-expanded={drawerOpened}
          aria-haspopup="dialog">
          <SidebarIcon size={20} />
        </ActionIcon>
        {activeThread ? <div className={styles.threadSlot} ref={setMobileThreadHeader} /> : <>
          {location.pathname === '/' && account.data ? <ModeSwitch className={styles.mobileMode} /> : null}
          {account.data ? (
            <ActionIcon component={Link} to="/" variant="subtle" color="gray"
              className={styles.chromeButton} aria-label={newChat}>
              <NewChatIcon size={20} />
            </ActionIcon>
          ) : !account.isPending && <Button component={Link} to={signIn} size="compact-sm" radius="xl">
            {t({ en: 'Sign in', zh: '登录' })}
          </Button>}
        </>}
      </AppShell.Header>

      {mobile ? (
        <Drawer.Root opened={drawerOpened} onClose={close} position="left" size="min(85vw, 20rem)"
          transitionProps={{ duration: reduceMotion ? 0 : 220, timingFunction: 'var(--sc-ease-panel)' }}>
          <Drawer.Overlay backgroundOpacity={0.38} />
          <Drawer.Content aria-label={navLabel} className={styles.drawer}>
            <Drawer.Body className={styles.drawerBody}>{rail}</Drawer.Body>
          </Drawer.Content>
        </Drawer.Root>
      ) : (
        <AppShell.Navbar visibleFrom="sm" className={styles.rail} aria-label={navLabel}>{rail}</AppShell.Navbar>
      )}

      <AppShell.Main className={styles.main}>
        {!mobile && location.pathname === '/' && account.data
          ? <div className={styles.modeDock}><ModeSwitch className={styles.modeSwitch} /></div> : null}
        {account.isPending ? (
          <Center h="100%"><Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} /></Center>
        ) : account.error ? (
          <Center h="100%" p="md"><Alert color="red" title={t({ en: 'Could not load account', zh: '无法加载账户' })}>
            <Stack><Text>{account.error.message}</Text><Button onClick={() => void account.refetch()}>{t({ en: 'Retry', zh: '重试' })}</Button></Stack>
          </Alert></Center>
        ) : <Outlet context={{ mobileThreadHeader }} />}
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
    data={[{ value: 'chat', label: t({ en: 'Chat', zh: '对话' }) },
      { value: 'tutor', label: t({ en: 'Tutor', zh: '导师' }) }]} />;
}

function Navigation({ account, signIn, mobile, collapsed, onToggle, onNavigate }: {
  account: Account | null | undefined; signIn: string; mobile: boolean; collapsed: boolean;
  onToggle: () => void; onNavigate: () => void;
}) {
  const t = useLanguage();
  const [searchOpened, { open: openSearch, close: closeSearch }] = useDisclosure(false);
  const newChat = t({ en: 'New chat', zh: '新对话' });
  const search = t({ en: 'Search', zh: '搜索' });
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
          <img src={logo} width={25} height={25} alt="" /><span>Socrates</span>
        </Link>
        <div className={styles.navHeaderActions}>
          {rowTip(search,
            <ActionIcon variant="subtle" color="gray" className={styles.chromeButton}
              onClick={openSearch} aria-label={search} aria-haspopup="dialog">
              <SearchIcon size={20} />
            </ActionIcon>)}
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
            <SearchIcon size={20} /><span>{search}</span>
          </button>)}
        {navigation.map(({ path, title, Icon }) => rowTip(t(title),
          <NavLink key={path} to={path} onClick={onNavigate} className={styles.navLink} aria-label={t(title)}>
            <Icon size={20} /><span>{t(title)}</span>
          </NavLink>))}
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
        <Tooltip label={settings} position="top" withArrow={false}
          events={{ hover: true, focus: true, touch: false }}>
          <ActionIcon component={Link} to="/settings" onClick={onNavigate} variant="subtle" color="gray"
            className={styles.footerAction} aria-label={settings}><GearIcon size={20} /></ActionIcon>
        </Tooltip>
      </div>
      <SearchPalette opened={searchOpened} onClose={closeSearch} onNavigate={onNavigate}
        account={account} />
    </div>
  );
}

function SearchPalette({ opened, onClose, onNavigate, account }: {
  opened: boolean; onClose: () => void; onNavigate: () => void; account: Account | null | undefined;
}) {
  const t = useLanguage();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const sessions = useInfiniteQuery({
    ...recentSessions(account?.id ?? ''),
    enabled: opened && Boolean(account?.id),
  });
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  const needle = query.trim().toLowerCase();
  const sections = navigation.filter(({ title }) =>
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
        {sections.map(({ path, title, Icon }) => (
          <button type="button" key={path} className={styles.paletteResult} onClick={() => go(path)}>
            <Icon size={16} />{t(title)}
          </button>
        ))}
        {conversations.map((row) => (
          <button type="button" key={row.id} className={styles.paletteResult}
            onClick={() => go(`/${row.kind === 'exam' ? 'exam' : 'chat'}/${encodeURIComponent(row.id)}`)}>
            <MessageSquare size={16} strokeWidth={1.7} />
            {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
          </button>
        ))}
        {!sections.length && !conversations.length && (
          <p className={styles.paletteEmpty}>{t({ en: 'No matches', zh: '没有匹配项' })}</p>
        )}
      </Stack>
    </Modal>
  );
}

function RecentConversations({ user, close }: { user: string; close: () => void }) {
  const t = useLanguage();
  const sessions = useInfiniteQuery(recentSessions(user));
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  if (!sessions.isPending && !sessions.error && !rows.length) return null;
  const label = t({ en: 'Recent chats', zh: '最近对话' });
  return (
    <nav className={styles.recents} aria-label={label}>
      <p className={styles.sectionLabel}>{label}</p>
      {sessions.isPending && <Loader size="xs" mx="sm" aria-label={t({ en: 'Loading conversations', zh: '正在加载对话' })} />}
      {rows.map((row) => <RecentLink key={row.id} row={row} close={close} />)}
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

function RecentLink({ row, close }: { row: SessionRow; close: () => void }) {
  const t = useLanguage();
  const clipboard = useClipboard({ timeout: 1600 });
  const title = row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' });
  const href = `/${row.kind === 'exam' ? 'exam' : 'chat'}/${encodeURIComponent(row.id)}`;
  const label = clipboard.copied ? t({ en: 'Link copied', zh: '链接已复制' })
    : t({ en: 'Copy conversation link', zh: '复制对话链接' });
  return <div className={styles.recentRow}>
    <NavLink to={href} onClick={close} className={styles.recentLink} title={title}>{title}</NavLink>
    <ActionIcon className={styles.recentAction} variant="subtle" color="gray"
      aria-label={label} title={label} onClick={() => clipboard.copy(`${window.location.origin}${href}`)}>
      {clipboard.copied ? <CheckIcon size={15} /> : <LinkIcon size={15} />}
    </ActionIcon>
  </div>;
}

function AccountMenu({ account, close }: {
  account: Account | null | undefined; close: () => void;
}) {
  const t = useLanguage();
  const client = useQueryClient();
  const navigate = useNavigate();
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const { setColorScheme } = useMantineColorScheme();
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
          {account ? <ProfileAvatar name={name} size={20} /> : <CircleUserRound size={20} strokeWidth={1.6} />}
          <strong>{name}</strong>
          {account?.tier && <span className={styles.accountTier}>· {account.tier}</span>}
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
        <Menu.Divider />
        <Menu.Item leftSection={dark ? <Sun size={16} /> : <Moon size={16} />}
          onClick={() => setColorScheme(dark ? 'light' : 'dark')}>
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
