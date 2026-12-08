import { useState } from 'react';
import { Alert, Button, Group, PasswordInput, Stack, Text } from '@mantine/core';
import { BookOpen, CircleAlert, Download, HardDriveDownload, Puzzle } from 'lucide-react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { QueryBoundary, SettingsSectionCard } from './SettingsShared';
import { useAccountQuery } from './settings.queries';
import { readErrorMessage } from './settings.utils';

function downloadJson(value: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function DataSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState(false);

  const isGuest = account.data?.user.isGuest === true;

  const exportData = async () => {
    if (!password) {
      setError(t({ en: 'Enter your current password.', zh: '请输入当前密码。' }));
      return;
    }
    setPending(true);
    setError(null);
    setExported(false);
    try {
      const payload = await api<Record<string, unknown>>('/api/v2/account/export', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      const userId = account.data?.user.id ?? 'account';
      const day = new Date().toISOString().slice(0, 10);
      downloadJson(payload, `socrates-data-${userId.slice(0, 8)}-${day}.json`);
      setPassword('');
      setExported(true);
    } catch (exportError) {
      setError(
        readErrorMessage(
          exportError,
          t({
            en: 'Could not export your data. Check the password and try again.',
            zh: '未能导出数据，请检查密码后重试。',
          }),
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Stack gap="md">
      <SettingsSectionCard
        title={t({ en: 'Export your data', zh: '导出你的数据' })}
        description={t({
          en: 'Download a JSON copy of your account, sessions, messages, memories, files metadata, projects, and saved providers.',
          zh: '下载账户、对话、消息、记忆、文件元数据、项目和已保存服务商的 JSON 副本。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading account', zh: '正在加载账户' })}
        >
          {account.data ? (
            isGuest ? (
              <Alert color="gray" variant="light" icon={<CircleAlert size={18} />}>
                {t({
                  en: 'Guest accounts cannot export data because there is no password to re-authenticate with. Sign in to use this feature.',
                  zh: '访客账户没有可用于重新验证的密码，因此无法导出数据。登录后可使用此功能。',
                })}
              </Alert>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void exportData();
                }}
              >
                <Stack gap="md">
                  <PasswordInput
                    label={t({ en: 'Current password', zh: '当前密码' })}
                    description={t({
                      en: 'Required to confirm it is you. The password is not stored or included in the export.',
                      zh: '用于确认是你本人。密码不会被保存，也不会包含在导出内容中。',
                    })}
                    leftSection={<HardDriveDownload size={16} />}
                    value={password}
                    autoComplete="current-password"
                    required
                    onChange={(event) => setPassword(event.currentTarget.value)}
                  />
                  <Group justify="flex-end">
                    <Button
                      type="submit"
                      leftSection={<Download size={16} />}
                      loading={pending}
                      disabled={!password}
                    >
                      {t({ en: 'Download export', zh: '下载导出文件' })}
                    </Button>
                  </Group>
                  {error ? (
                    <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
                      {error}
                    </Alert>
                  ) : exported ? (
                    <Alert color="teal" variant="light">
                      {t({ en: 'Export downloaded.', zh: '导出文件已下载。' })}
                    </Alert>
                  ) : null}
                </Stack>
              </form>
            )
          ) : (
            <Text size="sm" c="dimmed">
              {t({ en: 'Sign in to export your data.', zh: '登录后可导出数据。' })}
            </Text>
          )}
        </QueryBoundary>
      </SettingsSectionCard>

      <SettingsSectionCard
        title={t({ en: 'Saved content and connections', zh: '已保存内容与连接' })}
        description={t({
          en: 'The Library and plugin directory are part of the main app navigation, not duplicated here.',
          zh: '资料库和插件目录属于主导航，不在此设置页重复。',
        })}
      >
        <Group>
          <Button
            component={Link}
            to="/library"
            variant="light"
            leftSection={<BookOpen size={16} />}
          >
            {t({ en: 'Open Library', zh: '打开资料库' })}
          </Button>
          <Button component={Link} to="/plugins" variant="light" leftSection={<Puzzle size={16} />}>
            {t({ en: 'Manage connections', zh: '管理连接' })}
          </Button>
        </Group>
      </SettingsSectionCard>
    </Stack>
  );
}
