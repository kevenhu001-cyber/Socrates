import {
  ActionIcon, Alert, AppShell, Button, Center, Drawer, Loader, Menu, SegmentedControl,
  Stack, Text, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme,
} from '@mantine/core';
import { useClipboard, useDisclosure, useMediaQuery, useReducedMotion } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen, CalendarClock, Check, ChevronDown, CircleUserRound, GraduationCap, Languages,
  Layers, Link as LinkIcon, LogIn, LogOut, Moon, PanelLeft, PanelLeftClose, Puzzle, Settings, SquarePen, Sun,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import logo from '../../../frontend/public/logo.png?url';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import { ProfileAvatar, useChatOptions } from '../features/chat/models';
import { recentSessions, type SessionRow } from '../features/chat/sessionQueries';
import { api } from '../lib/api';
import { useLanguage, usePreferences } from '../lib/language';
import styles from './workspace.module.css';

const navigation = [
  { path: '/library', title: { en: 'Library', zh: '资料库' }, Icon: BookOpen },
  { path: '/projects', title: { en: 'Projects', zh: '项目' }, Icon: Layers },
  { path: '/plugins', title: { en: 'Plugins', zh: '插件' }, Icon: Puzzle },
  { path: '/exam', title: { en: 'Exams', zh: '考试' }, Icon: GraduationCap },
  { path: '/scheduled', title: { en: 'Scheduled tasks', zh: '定时任务' }, Icon: CalendarClock },
];

export default function Workspace() {
  const t = useLanguage();
  const account = useAccount();
  const location = useLocation();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const reduceMotion = useReducedMotion();
  const [compact, { toggle: toggleRail }] = useDisclosure(false);
  const [drawerOpened, { open, close }] = useDisclosure(false);
  const [mobileThreadHeader, setMobileThreadHeader] = useState<HTMLDivElement | null>(null);
  const { setColorScheme } = useMantineColorScheme();
  const accountTheme = account.data?.preferences?.theme;
  const mode = useChatOptions((state) => state.mode);
  const setMode = useChatOptions((state) => state.setMode);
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

  const rail = (
    <NavigationRail account={account.data} signIn={signIn} compact={!mobile && compact}
      mobile={Boolean(mobile)} onToggle={mobile ? close : toggleRail} onNavigate={close} />
  );

  return (
    <AppShell className={styles.shell} withBorder={false}
      transitionDuration={reduceMotion ? 0 : 220} transitionTimingFunction="var(--sc-ease-panel)"
      header={{ height: { base: 'var(--sc-topbar-height, 56px)', sm: 0 }, offset: false }}
      navbar={{ width: compact ? 60 : 252, breakpoint: 'sm', collapsed: { mobile: true } }}>
      <AppShell.Header className={styles.header} hiddenFrom="sm">
        <ActionIcon variant="subtle" color="gray" className={styles.chromeButton} onClick={open}
          aria-label={t({ en: 'Open navigation', zh: '打开导航' })} aria-expanded={drawerOpened}
          aria-haspopup="dialog">
          <PanelLeft size={21} strokeWidth={1.7} />
        </ActionIcon>
        {activeThread ? <div className={styles.threadSlot} ref={setMobileThreadHeader} /> : <>
          {location.pathname === '/' && account.data ? (
            <SegmentedControl size="xs" radius="xl" className={styles.mobileMode} value={mode}
              onChange={(value) => setMode(value === 'tutor' ? 'tutor' : 'chat')}
              aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}
              data={[{ value: 'chat', label: t({ en: 'Chat', zh: '对话' }) },
                { value: 'tutor', label: t({ en: 'Tutor', zh: '导师' }) }]} />
          ) : null}
          {account.data ? (
            <ActionIcon component={Link} to="/" variant="subtle" color="gray"
              className={styles.chromeButton} aria-label={newChat}>
              <SquarePen size={20} strokeWidth={1.7} />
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

function NavigationRail({ account, signIn, compact, mobile, onToggle, onNavigate }: {
  account: Account | null | undefined; signIn: string; compact: boolean; mobile: boolean;
  onToggle: () => void; onNavigate: () => void;
}) {
  const t = useLanguage();
  const toggleLabel = mobile ? t({ en: 'Close navigation', zh: '关闭导航' })
    : compact ? t({ en: 'Expand sidebar', zh: '展开侧边栏' }) : t({ en: 'Collapse sidebar', zh: '收起侧边栏' });
  const newChat = t({ en: 'New chat', zh: '新对话' });
  return (
    <div className={styles.railBody} data-compact={compact || undefined}>
      <div className={styles.railHeader}>
        {!compact && <Link className={styles.brand} to="/" onClick={onNavigate}>
          <img src={logo} width={25} height={25} alt="" /><span>Socrates</span>
        </Link>}
        <ActionIcon variant="subtle" color="gray" className={styles.chromeButton}
          title={toggleLabel} aria-label={toggleLabel} onClick={onToggle} data-autofocus={mobile || undefined}>
          {compact ? <PanelLeft size={19} /> : <PanelLeftClose size={19} />}
        </ActionIcon>
      </div>
      <div className={styles.railScroll}>
        <nav aria-label={t({ en: 'Workspace', zh: '工作区' })} className={styles.links}>
          <Tooltip disabled={!compact} label={newChat} position="right" withArrow={false} events={{ hover: true, focus: true, touch: false }}>
            <Link to="/" onClick={onNavigate} className={styles.navLink} aria-label={newChat}>
              <SquarePen size={19} /><span>{newChat}</span>
            </Link>
          </Tooltip>
          {navigation.map(({ path, title, Icon }) => (
            <Tooltip key={path} disabled={!compact} label={t(title)} position="right" withArrow={false}
              events={{ hover: true, focus: true, touch: false }}>
              <NavLink to={path} onClick={onNavigate} className={styles.navLink} aria-label={t(title)}>
                <Icon size={19} /><span>{t(title)}</span>
              </NavLink>
            </Tooltip>
          ))}
        </nav>
        {account && !compact && <RecentConversations user={account.id} close={onNavigate} />}
      </div>
      <div className={styles.railFooter}>
        {account === null && <Link to={signIn} onClick={onNavigate} className={styles.navLink}
          title={t({ en: 'Sign in', zh: '登录' })} aria-label={t({ en: 'Sign in', zh: '登录' })}>
          <LogIn size={19} /><span>{t({ en: 'Sign in', zh: '登录' })}</span>
        </Link>}
        <AccountMenu account={account} compact={compact} close={onNavigate} />
      </div>
    </div>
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
      {clipboard.copied ? <Check size={15} /> : <LinkIcon size={15} />}
    </ActionIcon>
  </div>;
}

function AccountMenu({ account, compact, close }: {
  account: Account | null | undefined; compact: boolean; close: () => void;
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
    <Menu opened={opened} onChange={setOpened} position={compact ? 'right-end' : 'top-start'}
      width={232} offset={5} shadow="md" withinPortal={false}>
      <Menu.Target>
        <UnstyledButton className={styles.accountTrigger} aria-label={t({ en: 'Account and preferences', zh: '账户与偏好设置' })}>
          {account ? <ProfileAvatar name={name} /> : <CircleUserRound size={23} strokeWidth={1.6} />}
          {!compact && <><span>{name}</span><ChevronDown className={styles.accountChevron} size={15} strokeWidth={1.6} /></>}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {account && <Menu.Label>{account.email}</Menu.Label>}
        <Menu.Item component={Link} to="/settings" onClick={close} leftSection={<Settings size={16} />}>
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
