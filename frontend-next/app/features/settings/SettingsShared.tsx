import { Alert, Button, Center, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { readErrorMessage } from './settings.utils';

export function SettingsSectionCard({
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
    <Paper withBorder radius="md" p="lg">
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={3} size="h4">
              {title}
            </Title>
            {description ? (
              <Text size="sm" c="dimmed" mt={4}>
                {description}
              </Text>
            ) : null}
          </div>
          {action}
        </Group>
        {children}
      </Stack>
    </Paper>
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
      <Center py="xl">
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
      <Alert color="red" variant="light" icon={<CircleAlert size={18} />} title={loadingLabel}>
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
      <Group gap={6}>
        <Loader size={14} />
        <Text size="sm" c="dimmed">
          {t({ en: 'Saving…', zh: '正在保存…' })}
        </Text>
      </Group>
    );
  }
  if (isError) {
    return (
      <Text size="sm" c="red">
        {readErrorMessage(error, t({ en: 'Could not save. Try again.', zh: '未能保存，请重试。' }))}
      </Text>
    );
  }
  if (isSuccess) {
    return (
      <Text size="sm" c="teal">
        {savedLabel}
      </Text>
    );
  }
  return null;
}
