import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Center,
  Code,
  Group,
  Loader,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { CalendarDays, CircleAlert, MailCheck, ShieldCheck, UserRound } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { ChangePasswordModal, DeleteAccountModal, SignOutModal } from './AccountSecurityModals';
import { QueryBoundary, SettingsSectionCard } from './SettingsShared';
import {
  useAccountQuery,
  useAccountUsageQuery,
  useUpdateProfileMutation,
} from './settings.queries';
import { formatDate, formatNumber, percent, readErrorMessage } from './settings.utils';
import type { AccountUser } from './settings.types';

function DisplayNameForm({ user }: { user: AccountUser }) {
  const t = useLanguage();
  const updateProfile = useUpdateProfileMutation();
  const [draft, setDraft] = useState(user.displayName ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);
  const trimmed = draft.trim();
  const canSave =
    trimmed.length > 0 && trimmed !== (user.displayName ?? '') && !updateProfile.isPending;

  const submit = async () => {
    if (!canSave) return;
    setSaveError(null);
    try {
      await updateProfile.mutateAsync({ displayName: trimmed });
    } catch (error) {
      setSaveError(
        readErrorMessage(
          error,
          t({ en: 'Could not save the display name.', zh: '未能保存显示名称。' }),
        ),
      );
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Stack gap="xs">
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            label={t({ en: 'Display name', zh: '显示名称' })}
            placeholder={t({ en: 'Your name', zh: '你的名字' })}
            leftSection={<UserRound size={16} />}
            value={draft}
            maxLength={50}
            style={{ flex: 1 }}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <Button
            type="submit"
            variant="light"
            disabled={!canSave}
            loading={updateProfile.isPending}
          >
            {t({ en: 'Save', zh: '保存' })}
          </Button>
        </Group>
        {saveError || updateProfile.isError ? (
          <Text size="sm" c="red">
            {saveError ??
              readErrorMessage(
                updateProfile.error,
                t({ en: 'Could not save the display name.', zh: '未能保存显示名称。' }),
              )}
          </Text>
        ) : updateProfile.isSuccess ? (
          <Text size="sm" c="teal">
            {t({ en: 'Display name saved.', zh: '显示名称已保存。' })}
          </Text>
        ) : null}
      </Stack>
    </form>
  );
}

function UsageSection({ enabled }: { enabled: boolean }) {
  const t = useLanguage();
  const usage = useAccountUsageQuery(enabled);
  if (!enabled) return null;

  return (
    <SettingsSectionCard
      title={t({ en: 'Plan & usage', zh: '方案与用量' })}
      description={t({
        en: 'Current plan and this month’s built-in model usage.',
        zh: '当前方案及本月内置模型用量。',
      })}
    >
      <QueryBoundary
        loading={usage.isPending}
        error={usage.error}
        onRetry={() => void usage.refetch()}
        loadingLabel={t({ en: 'Loading plan and usage', zh: '正在加载方案与用量' })}
      >
        {usage.data ? (
          <Stack gap="md">
            <Group justify="space-between" align="flex-start">
              <div>
                <Text fw={600}>{usage.data.plan.name}</Text>
                <Text size="sm" c="dimmed">
                  {usage.data.plan.price === 0
                    ? t({ en: 'Free plan', zh: '免费方案' })
                    : `$${usage.data.plan.price} / ${t({ en: 'month', zh: '月' })}`}
                </Text>
              </div>
              {usage.data.user.cancelAtPeriodEnd ? (
                <Badge color="orange" variant="light">
                  {t({ en: 'Cancels at period end', zh: '到期后取消' })}
                </Badge>
              ) : null}
            </Group>

            <div>
              <Group justify="space-between" mb={6}>
                <Text size="sm">{t({ en: 'Token usage', zh: 'Token 用量' })}</Text>
                <Text size="sm" c="dimmed">
                  {formatNumber(usage.data.usage.beagleUsed)} /{' '}
                  {formatNumber(usage.data.usage.beagleLimit)}
                </Text>
              </Group>
              <Progress
                value={percent(usage.data.usage.beagleUsed, usage.data.usage.beagleLimit)}
                size="lg"
                radius="xl"
              />
            </div>

            <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
              <Stack gap={2}>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Sessions', zh: '对话数' })}
                </Text>
                <Text fw={600}>{formatNumber(usage.data.usage.sessionCount)}</Text>
              </Stack>
              <Stack gap={2}>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Providers', zh: '服务商' })}
                </Text>
                <Text fw={600}>{formatNumber(usage.data.usage.providerCount)}</Text>
              </Stack>
              <Stack gap={2}>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Graph nodes', zh: '图谱节点' })}
                </Text>
                <Text fw={600}>{formatNumber(usage.data.usage.graphNodes)}</Text>
              </Stack>
            </SimpleGrid>

            {usage.data.user.subscriptionEnd ? (
              <Text size="sm" c="dimmed">
                {t({ en: 'Renews ', zh: '续期：' })}
                {formatDate(usage.data.user.subscriptionEnd)}
              </Text>
            ) : null}
          </Stack>
        ) : null}
      </QueryBoundary>
    </SettingsSectionCard>
  );
}

export function AccountSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState(false);

  if (account.isPending) {
    return (
      <Center py="xl">
        <Stack align="center" gap="xs">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            {t({ en: 'Loading account', zh: '正在加载账户' })}
          </Text>
        </Stack>
      </Center>
    );
  }

  if (!account.data) {
    return (
      <SettingsSectionCard
        title={t({ en: 'Account', zh: '账户' })}
        description={t({ en: 'Account status', zh: '账户状态' })}
      >
        <Alert color="gray" variant="light" icon={<CircleAlert size={18} />}>
          <Stack gap="sm" align="flex-start">
            <Text size="sm">
              {t({
                en: 'You are not signed in. Sign in to manage your profile, plan, and security.',
                zh: '当前未登录。登录后可管理个人资料、方案和安全设置。',
              })}
            </Text>
            <Text size="xs" c="dimmed">
              {readErrorMessage(account.error, '')}
            </Text>
            <Button size="xs" variant="light" onClick={() => void account.refetch()}>
              {t({ en: 'Check again', zh: '重新检查' })}
            </Button>
          </Stack>
        </Alert>
      </SettingsSectionCard>
    );
  }

  const user = account.data.user;
  const displayName = user.displayName || user.email || user.id;
  const tierLabel = user.tier ? user.tier.charAt(0).toUpperCase() + user.tier.slice(1) : '—';
  const isGuest = user.isGuest;

  return (
    <Stack gap="md">
      <SettingsSectionCard
        title={t({ en: 'Account status', zh: '账户状态' })}
        description={t({
          en: 'Your signed-in identity and account facts.',
          zh: '当前登录身份与账户信息。',
        })}
        action={
          <Badge color={isGuest ? 'orange' : 'teal'} variant="light">
            {isGuest
              ? t({ en: 'Guest session', zh: '访客会话' })
              : t({ en: 'Signed in', zh: '已登录' })}
          </Badge>
        }
      >
        <Stack gap="md">
          <div>
            <Title order={4} size="h5">
              {displayName}
            </Title>
            {user.email && user.email !== displayName ? (
              <Text size="sm" c="dimmed">
                {user.email}
              </Text>
            ) : null}
            {isGuest ? (
              <Text size="sm" c="dimmed" mt={4}>
                {t({
                  en: 'Sign in to manage your profile and account security.',
                  zh: '登录后可管理个人资料和账户安全。',
                })}
              </Text>
            ) : null}
          </div>

          {!isGuest ? (
            <DisplayNameForm key={`${user.id}:${user.displayName ?? ''}`} user={user} />
          ) : null}

          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            <Group gap={8}>
              <MailCheck size={16} />
              <div>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Email verification', zh: '邮箱验证' })}
                </Text>
                <Text size="sm">
                  {user.verifiedAt
                    ? t({ en: 'Verified', zh: '已验证' })
                    : t({ en: 'Not verified', zh: '未验证' })}
                </Text>
              </div>
            </Group>
            <Group gap={8}>
              <CalendarDays size={16} />
              <div>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Joined', zh: '加入时间' })}
                </Text>
                <Text size="sm">{formatDate(user.createdAt)}</Text>
              </div>
            </Group>
            <Group gap={8}>
              <ShieldCheck size={16} />
              <div>
                <Text size="xs" c="dimmed">
                  {t({ en: 'Plan tier', zh: '方案等级' })}
                </Text>
                <Text size="sm">{tierLabel}</Text>
              </div>
            </Group>
            <div>
              <Text size="xs" c="dimmed">
                {t({ en: 'User ID', zh: '用户 ID' })}
              </Text>
              <Code>{user.id}</Code>
            </div>
          </SimpleGrid>
        </Stack>
      </SettingsSectionCard>

      <UsageSection enabled={!isGuest} />

      <SettingsSectionCard
        title={t({ en: 'Account security', zh: '账户安全' })}
        description={t({
          en: 'Password and account deletion are available for signed-in accounts.',
          zh: '密码修改和账户删除适用于已登录账户。',
        })}
      >
        <Stack gap="sm">
          {isGuest ? (
            <Text size="sm" c="dimmed">
              {t({
                en: 'Guest sessions do not have a password. Sign in to secure this account.',
                zh: '访客会话没有密码。登录后可保护此账户。',
              })}
            </Text>
          ) : (
            <Group justify="space-between">
              <div>
                <Text size="sm" fw={600}>
                  {t({ en: 'Password', zh: '密码' })}
                </Text>
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Changing it signs out every other device.',
                    zh: '修改后其他设备会被退出登录。',
                  })}
                </Text>
              </div>
              <Button variant="outline" onClick={() => setPasswordOpen(true)}>
                {t({ en: 'Change password', zh: '更改密码' })}
              </Button>
            </Group>
          )}

          {passwordNotice ? (
            <Alert color="teal" variant="light" icon={<ShieldCheck size={18} />}>
              {t({ en: 'Password changed.', zh: '密码已更改。' })}
            </Alert>
          ) : null}

          <Group justify="space-between">
            <div>
              <Text size="sm" fw={600}>
                {t({ en: 'Sign out', zh: '退出登录' })}
              </Text>
              <Text size="xs" c="dimmed">
                {t({
                  en: 'Other devices stay signed in.',
                  zh: '其他设备仍保持登录。',
                })}
              </Text>
            </div>
            <Button variant="outline" onClick={() => setSignOutOpen(true)}>
              {t({ en: 'Sign out', zh: '退出登录' })}
            </Button>
          </Group>

          {!isGuest ? (
            <Group justify="space-between">
              <div>
                <Text size="sm" fw={600}>
                  {t({ en: 'Delete account', zh: '删除账户' })}
                </Text>
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Permanently removes your account and its data.',
                    zh: '永久删除账户及其全部数据。',
                  })}
                </Text>
              </div>
              <Button color="red" variant="outline" onClick={() => setDeleteOpen(true)}>
                {t({ en: 'Delete account', zh: '删除账户' })}
              </Button>
            </Group>
          ) : null}
        </Stack>
      </SettingsSectionCard>

      <ChangePasswordModal
        opened={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        onSaved={() => setPasswordNotice(true)}
      />
      <SignOutModal opened={signOutOpen} onClose={() => setSignOutOpen(false)} />
      <DeleteAccountModal
        opened={deleteOpen}
        email={user.email}
        onClose={() => setDeleteOpen(false)}
      />
    </Stack>
  );
}
