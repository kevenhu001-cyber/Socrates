import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import { useState } from 'react';

import { PasswordInput } from '../../ui/Fields';
import { Alert } from '../../ui/Alert';
import { Button } from '@heroui/react/button';
import { ButtonLink } from '../../ui/Button';

import { DownloadIcon, LibraryIcon, PluginsIcon } from '../../ui/icons';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import styles from './settings.module.css';
import { useLanguage } from '../../lib/language';
import { QueryBoundary, SettingsSection } from './SettingsShared';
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
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <SettingsSection
        title={t(settingFields.exportYourData.label)}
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
              <Alert
                color="primary"
                description={t({
                  en: 'Sign in to export your data. Guest sessions have no password to confirm the export.',
                  zh: '登录后可导出数据。访客账户没有用于确认导出的密码。',
                })}
              />
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void exportData();
                }}
              >
                <div className={styles.formCard}>
                  <PasswordInput
                    variant="filled"
                    label={t({ en: 'Current password', zh: '当前密码' })}
                    description={t({
                      en: 'Required to confirm it is you. The password is not stored or included in the export.',
                      zh: '用于确认是你本人。密码不会被保存，也不会包含在导出内容中。',
                    })}
                    value={password}
                    autoComplete="current-password"
                    required
                    onChange={(event) => setPassword(event.currentTarget.value)}
                  />
                  <div
                    className="flex items-center flex-wrap gap-4"
                    style={{ justifyContent: 'flex-end' }}
                  >
                    <Button
                      type="submit"
                      variant={password ? 'primary' : 'ghost'}
                      isPending={pending}
                      isDisabled={!password}
                    >
                      {pending ? <HeroSpinner size="sm" color="current" /> : null}
                      <DownloadIcon size={16} />
                      {t({ en: 'Download export', zh: '下载导出文件' })}
                    </Button>
                  </div>
                  {error ? (
                    <Alert color="danger" description={error} />
                  ) : exported ? (
                    <Typography.Paragraph size="sm" color="muted" role="status">
                      {t({ en: 'Export downloaded.', zh: '导出文件已下载。' })}
                    </Typography.Paragraph>
                  ) : null}
                </div>
              </form>
            )
          ) : (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'Sign in to export your data.', zh: '登录后可导出数据。' })}
            </Typography.Paragraph>
          )}
        </QueryBoundary>
      </SettingsSection>

      <SettingsSection title={t(settingFields.filesAndConnections.label)}>
        <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
          <ButtonLink as={Link} to="/library" variant="ghost">
            <LibraryIcon size={18} />
            {t({ en: 'Open Library', zh: '打开资料库' })}
          </ButtonLink>
          <ButtonLink as={Link} to="/plugins" variant="ghost">
            <PluginsIcon size={18} />
            {t({ en: 'Manage connections', zh: '管理连接' })}
          </ButtonLink>
        </div>
      </SettingsSection>
    </div>
  );
}
