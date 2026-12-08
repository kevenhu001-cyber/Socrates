import {
  ActionIcon, Alert, AppShell, Box, Burger, Button, Center, Divider, Group, Image,
  Loader, Menu, NavLink, ScrollArea, SegmentedControl, Stack, Text, useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarClock, GraduationCap, Layers, Link as LinkIcon, LogOut, MessageCircle, Moon, Plus, Puzzle, Settings, Sun } from 'lucide-react';
import { useEffect } from 'react';
import { Link, NavLink as RouterNavLink, Outlet, useLocation, useNavigate } from 'react-router';
import logo from '../../../frontend/public/logo.png?url';
import { accountQuery, useAccount, type Account } from '../features/auth/session';
import { ProfileAvatar, useChatOptions } from '../features/chat/models';
import { recentSessions, type SessionRow } from '../features/chat/sessionQueries';
import { api } from '../lib/api';
import { useLanguage, usePreferences, type Localized } from '../lib/language';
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
  useEffect(() => { void useChatOptions.persist.rehydrate(); }, []);
  const account = useAccount();
  const location = useLocation();
  const [drawerOpened, { toggle, close }] = useDisclosure(false);
  const { setColorScheme } = useMantineColorScheme();
  const accountTheme = account.data?.preferences?.theme;
  useEffect(() => {
    if (accountTheme === 'light' || accountTheme === 'dark') setColorScheme(accountTheme);
    if (accountTheme === 'system') setColorScheme('auto');
  }, [accountTheme, setColorScheme]);
  const computedScheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const mode = useChatOptions((state) => state.mode);
  const setMode = useChatOptions((state) => state.setMode);
  const newChat = t({ en: 'New chat', zh: '新对话' });

  return (
    <AppShell className={styles.shell} header={{ height: 60, offset: false }} navbar={{
      width: 250, breakpoint: 'sm', collapsed: { mobile: !drawerOpened },
    }}>
      <AppShell.Header className={styles.header}>
        <Group h="100%" px={{ base: 'sm', sm: 'lg' }} justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger hiddenFrom="sm" opened={drawerOpened} onClick={toggle}
              aria-label={drawerOpened ? t({ en: 'Close navigation', zh: '关闭导航' }) : t({ en: 'Open navigation', zh: '打开导航' })}
              aria-controls="workspace-navigation" />
          </Group>
          {location.pathname === '/' && account.data && <Box className={styles.mobileMode} hiddenFrom="sm">
            <SegmentedControl size="sm" radius="xl" value={mode} onChange={(value) => setMode(value === 'tutor' ? 'tutor' : 'chat')}
              aria-label={t({ en: 'Conversation mode', zh: '对话模式' })} data={[
                { value: 'chat', label: t({ en: 'Chat', zh: '对话' }) },
                { value: 'tutor', label: t({ en: 'Tutor', zh: '导师' }) },
              ]} />
          </Box>}
          <Group gap="xs" wrap="nowrap">
            <ActionIcon hiddenFrom="sm" component={Link} to="/" onClick={close} variant="subtle"
              size={40} aria-label={newChat}><Plus size={21} /></ActionIcon>
            {account.data ? <AccountMenu account={account.data} /> :
              !account.isPending && <Button component={Link} to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} variant="default" size="sm">{t({ en: 'Sign in', zh: '登录' })}</Button>}
          </Group>
        </Group>
      </AppShell.Header>
      {drawerOpened && <Box className={styles.scrim} hiddenFrom="sm" onClick={close} aria-hidden />}
      <AppShell.Navbar id="workspace-navigation" p="sm" className={styles.rail} aria-label={t({ en: 'Navigation', zh: '导航' })}>
        <AppShell.Section>
          <Group renderRoot={(props) => <Link {...props} to="/" />} onClick={close} className={styles.brand} gap="sm">
            <Image src={logo} alt="" w={31} h={31} />
            <Text size="xl" fw={650}>Socrates</Text>
          </Group>
          <Button component={Link} to="/" onClick={close} fullWidth size="md" leftSection={<Plus size={20} />} classNames={{ inner: styles.newChat }}>
            {newChat}
          </Button>
          <Stack gap={2} mt="md">
            {navigation.map(({ path, title, Icon }) => (
              <WorkspaceLink key={path} path={path} title={title} onNavigate={close} icon={<Icon size={19} strokeWidth={1.65} />} />
            ))}
          </Stack>
          <Divider my="md" />
        </AppShell.Section>
        <AppShell.Section grow component={ScrollArea} type="auto" className={styles.recents}>
          <Text size="xs" fw={600} c="dimmed" px="xs" mb="xs">{t({ en: 'Recent conversations', zh: '最近对话' })}</Text>
          {account.data && <RecentConversations user={account.data.id} close={close} />}
        </AppShell.Section>
        <AppShell.Section>
          <Divider my="sm" />
          <WorkspaceLink path="/settings" title={{ en: 'Settings', zh: '设置' }} onNavigate={close} icon={<Settings size={19} strokeWidth={1.65} />} />
          <Group px="xs" mt="sm" gap="xs" justify="space-between">
            <SegmentedControl size="xs" aria-label={t({ en: 'Color scheme', zh: '外观' })} value={computedScheme}
              onChange={(value) => setColorScheme(value === 'dark' ? 'dark' : 'light')} data={[
                { value: 'light', label: <Sun size={15} aria-label={t({ en: 'Light', zh: '浅色' })} /> },
                { value: 'dark', label: <Moon size={15} aria-label={t({ en: 'Dark', zh: '深色' })} /> },
              ]} />
            <SegmentedControl size="xs" aria-label={t({ en: 'Language', zh: '语言' })} value={language}
              onChange={(value) => setLanguage(value === 'zh' ? 'zh' : 'en')}
              data={[{ value: 'en', label: 'EN' }, { value: 'zh', label: '中文' }]} />
          </Group>
        </AppShell.Section>
      </AppShell.Navbar>
      <AppShell.Main className={styles.main}>
        {account.isPending ? (
          <Center h="100%"><Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} /></Center>
        ) : account.error ? (
          <Center h="100%" p="md"><Alert color="red" title={t({ en: 'Could not load account', zh: '无法加载账户' })}>
            <Stack><Text>{account.error.message}</Text><Button onClick={() => void account.refetch()}>{t({ en: 'Retry', zh: '重试' })}</Button></Stack>
          </Alert></Center>
        ) : (
          <Outlet />
        )}
      </AppShell.Main>
    </AppShell>
  );
}

function WorkspaceLink({ path, title, icon, onNavigate }: {
  path: string;
  title: Localized;
  icon: React.ReactNode;
  onNavigate: () => void;
}) {
  const t = useLanguage();
  return <NavLink component={RouterNavLink} to={path} label={t(title)} leftSection={icon} onClick={onNavigate} className={styles.navLink} />;
}

function RecentConversations({ user, close }: { user: string; close: () => void }) {
  const t = useLanguage();
  const sessions = useInfiniteQuery(recentSessions(user));
  const rows = sessions.data?.pages.flatMap((page) => page.sessions) ?? [];
  if (sessions.isPending) return <Loader size="xs" m="xs" aria-label={t({ en: 'Loading conversations', zh: '正在加载对话' })} />;
  if (sessions.error && !rows.length) return (
    <Button variant="subtle" size="compact-sm" onClick={() => void sessions.refetch()}>{t({ en: 'Retry conversations', zh: '重新加载对话' })}</Button>
  );
  return (
    <>
      {rows.map((row) => <RecentLink key={row.id} row={row} close={close} />)}
      {sessions.hasNextPage && <Button variant="subtle" size="compact-sm" loading={sessions.isFetchingNextPage} onClick={() => void sessions.fetchNextPage()}>
        {t({ en: 'More conversations', zh: '更多对话' })}
      </Button>}
    </>
  );
}

function RecentLink({ row, close }: { row: SessionRow; close: () => void }) {
  const t = useLanguage();
  const title = row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' });
  const href = `/${row.kind === 'exam' ? 'exam' : 'chat'}/${encodeURIComponent(row.id)}`;
  return <Group className={styles.recentRow} wrap="nowrap" gap={2}>
    <NavLink component={RouterNavLink} to={href}
      label={<Text size="sm" truncate>{title}</Text>} leftSection={<MessageCircle size={16} strokeWidth={1.65} />}
      onClick={close} className={styles.navLink} />
    <ActionIcon className={styles.recentAction} variant="subtle" color="gray" size={26}
      aria-label={t({ en: 'Copy conversation link', zh: '复制对话链接' })}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard?.writeText(`${window.location.origin}${href}`);
      }}>
      <LinkIcon size={14} />
    </ActionIcon>
  </Group>;
}

function AccountMenu({ account }: { account: Account }) {
  const t = useLanguage();
  const client = useQueryClient();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: () => api('/api/v2/auth/logout', { method: 'POST' }),
    onSuccess: async () => {
      await client.cancelQueries();
      client.clear();
      client.setQueryData(accountQuery.queryKey, null);
      void navigate('/', { replace: true });
    },
  });
  return (
    <Menu position="bottom-end" width={260} shadow="md">
      <Menu.Target>
        <ActionIcon variant="default" size={37} aria-label={t({ en: 'Account', zh: '账户' })} loading={logout.isPending}>
          <ProfileAvatar name={account.displayName || account.email} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{account.email}</Menu.Label>
        <Menu.Item component={Link} to="/settings/account" leftSection={<Settings size={16} />}>{t({ en: 'Account settings', zh: '账户设置' })}</Menu.Item>
        <Menu.Item leftSection={<LogOut size={16} />} onClick={() => logout.mutate()}>{t({ en: 'Sign out', zh: '退出登录' })}</Menu.Item>
        {logout.error && <Menu.Label c="red">{logout.error.message}</Menu.Label>}
      </Menu.Dropdown>
    </Menu>
  );
}
