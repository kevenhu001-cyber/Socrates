import { Alert, Button, Center, Group, Loader, Stack, Text } from '@mantine/core';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { readErrorMessage } from './settings.utils';
import styles from './settings.module.css';

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <header className={styles.sectionHeader}>
        <div className={styles.sectionIntro}>
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function PreferenceRow({ title, description, children }: {
  title: string; description?: string; children: ReactNode;
}) {
  return (
    <div className={styles.preference}>
      <div className={styles.preferenceCopy}>
        <span>{title}</span>
        {description && <p>{description}</p>}
      </div>
      <div className={styles.preferenceControl}>{children}</div>
    </div>
  );
}

export function QueryBoundary({
  loading,
  error,
  onRetry,
  children,
  loadingLabel,
}: {
  loading: boolean;
  error: unknown;
  onRetry?: () => void;
  children: ReactNode;
  loadingLabel: string;
}) {
  const t = useLanguage();
  if (loading) {
    return (
      <Center py="md" role="status">
        <Stack align="center" gap="xs">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            {loadingLabel}
          </Text>
        </Stack>
      </Center>
    );
  }
  if (error) {
    return (
      <Alert color="red" variant="light" icon={<CircleAlert size={18} />} title={t({ en: 'Could not load settings', zh: '设置加载失败' })}>
        <Stack gap="sm" align="flex-start">
          <Text size="sm">
            {readErrorMessage(
              error,
              t({ en: 'The request failed. Try again.', zh: '请求失败，请重试。' }),
            )}
          </Text>
          {onRetry ? (
            <Button
              size="xs"
              variant="light"
              leftSection={<RefreshCw size={14} />}
              onClick={onRetry}
            >
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
          ) : null}
        </Stack>
      </Alert>
    );
  }
  return <>{children}</>;
}

export function MutationStatus({
  isPending,
  isError,
  isSuccess,
  error,
  savedLabel,
}: {
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  savedLabel: string;
}) {
  const t = useLanguage();
  if (isPending) {
    return (
      <Group gap={6} role="status">
        <Loader size={14} />
        <Text size="sm" c="dimmed">
          {t({ en: 'Saving…', zh: '正在保存…' })}
        </Text>
      </Group>
    );
  }
  if (isError) {
    return (
      <Text size="sm" c="red" role="alert">
        {readErrorMessage(error, t({ en: 'Could not save. Try again.', zh: '未能保存，请重试。' }))}
      </Text>
    );
  }
  if (isSuccess) {
    return (
      <Text size="sm" c="dimmed" role="status">
        {savedLabel}
      </Text>
    );
  }
  return null;
}
