import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Container, Group, Stack, Tabs, Text, Title } from '@mantine/core';
import {
  Bell,
  Cpu,
  Database,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useLanguage } from '../../lib/language';
import { AccountSettingsSection } from './AccountSettingsSection';
import { DataSettingsSection } from './DataSettingsSection';
import { GeneralSettingsSection } from './GeneralSettingsSection';
import { ModelsSettingsSection } from './ModelsSettingsSection';
import { NotificationSettingsSection } from './NotificationSettingsSection';
import { PermissionsSettingsSection } from './PermissionsSettingsSection';
import { PersonalizationSettingsSection } from './PersonalizationSettingsSection';
import { useAccountQuery } from './settings.queries';
import { isSettingsSection, type SettingsSectionId } from './settings.types';

function AuthBadge() {
  const t = useLanguage();
  const account = useAccountQuery();
  if (account.isPending) {
    return (
      <Badge color="gray" variant="light">
        {t({ en: 'Checking account…', zh: '正在检查账户…' })}
      </Badge>
    );
  }
  if (!account.data) {
    return (
      <Badge color="gray" variant="light">
        {t({ en: 'Not signed in', zh: '未登录' })}
      </Badge>
    );
  }
  if (account.data.user.isGuest) {
    return (
      <Badge color="orange" variant="light">
        {t({ en: 'Guest session', zh: '访客会话' })}
      </Badge>
    );
  }
  return (
    <Badge color="teal" variant="light">
      {t({ en: 'Signed in', zh: '已登录' })}
    </Badge>
  );
}

export default function SettingsPage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const [active, setActive] = useState<SettingsSectionId>(
    isSettingsSection(section) ? section : 'general',
  );

  useEffect(() => {
    if (isSettingsSection(section)) setActive(section);
  }, [section]);

  const tabs: ReadonlyArray<{
    value: SettingsSectionId;
    label: string;
    icon: ReactNode;
  }> = [
    {
      value: 'general',
      label: t({ en: 'General', zh: '常规' }),
      icon: <SlidersHorizontal size={14} />,
    },
    {
      value: 'notifications',
      label: t({ en: 'Notifications', zh: '通知' }),
      icon: <Bell size={14} />,
    },
    {
      value: 'personalization',
      label: t({ en: 'Personalization', zh: '个性化' }),
      icon: <Sparkles size={14} />,
    },
    { value: 'models', label: t({ en: 'Models', zh: '模型' }), icon: <Cpu size={14} /> },
    {
      value: 'account',
      label: t({ en: 'Account', zh: '账户' }),
      icon: <UserRound size={14} />,
    },
    { value: 'data', label: t({ en: 'Data', zh: '数据' }), icon: <Database size={14} /> },
    {
      value: 'permissions',
      label: t({ en: 'Permissions', zh: '权限' }),
      icon: <ShieldCheck size={14} />,
    },
  ];

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={1}>{t({ en: 'Settings', zh: '设置' })}</Title>
            <Text size="sm" c="dimmed" mt={4}>
              {t({
                en: 'Manage your account, model providers, permissions, and data.',
                zh: '管理账户、模型服务商、权限和数据。',
              })}
            </Text>
          </div>
          <AuthBadge />
        </Group>

        <Tabs
          value={active}
          onChange={(value) => {
            if (!isSettingsSection(value ?? undefined)) return;
            const next = value as SettingsSectionId;
            setActive(next);
            void navigate(next === 'general' ? '/settings' : `/settings/${next}`);
          }}
          variant="pills"
          keepMounted={false}
        >
          <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }}>
            {tabs.map((tab) => (
              <Tabs.Tab key={tab.value} value={tab.value} leftSection={tab.icon}>
                {tab.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>

          <Tabs.Panel value="general" pt="md">
            <GeneralSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="notifications" pt="md">
            <NotificationSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="personalization" pt="md">
            <PersonalizationSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="models" pt="md">
            <ModelsSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="account" pt="md">
            <AccountSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="data" pt="md">
            <DataSettingsSection />
          </Tabs.Panel>
          <Tabs.Panel value="permissions" pt="md">
            <PermissionsSettingsSection />
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Container>
  );
}
