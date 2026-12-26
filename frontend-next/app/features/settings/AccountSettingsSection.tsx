import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import { useRef, useState } from 'react';

import { Badge, Progress } from '../../ui/Status';
import { Alert } from '../../ui/Alert';
import { TextInput } from '../../ui/Fields';

import { ActionHint } from '../../ui/ActionHint';
import { AlertIcon, PencilIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { useLanguage } from '../../lib/language';
import { ChangePasswordModal, DeleteAccountModal, SignOutModal } from './AccountSecurityModals';
import { PasskeysModal, SessionsModal, TotpModal } from './SecurityModals';
import { PreferenceRow, QueryBoundary, SettingsSection } from './SettingsShared';
import {
  useAccountQuery,
  useAccountUsageQuery,
  useUpdateProfileMutation,
} from './settings.queries';
import { formatDate, formatNumber, percent, readErrorMessage } from './settings.utils';
import styles from './settings.module.css';
import type { AccountUser } from './settings.types';

function DisplayNameForm({ user }: { user: AccountUser }) {
  const t = useLanguage();
  const updateProfile = useUpdateProfileMutation();
  const [draft, setDraft] = useState<string | null>(null);
  const label = t(settingFields.displayName.label);
  const editLabel = t({ en: 'Edit display name', zh: '编辑显示名称' });
  const editButton = useRef<HTMLButtonElement>(null);
  const finishEditing = () => {
    setDraft(null);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  const trimmed = draft?.trim();
  const canSave = Boolean(trimmed && trimmed !== user.displayName && !updateProfile.isPending);

  return (
    <PreferenceRow
      title={label}
      description={t({ en: 'The name on your account.', zh: '与你的账户关联的名字。' })}
    >
      {draft === null ? (
        <div className={styles.nameDisplay}>
          <span className={styles.detailValue}>{user.displayName || '—'}</span>
          <ActionHint label={editLabel}>
            <HeroButton
              variant="ghost"
              size="lg"
              ref={editButton}
              isIconOnly
              aria-label={editLabel}
              onPress={() => {
                updateProfile.reset();
                setDraft(user.displayName ?? '');
              }}
            >
              <PencilIcon size={16} />
            </HeroButton>
          </ActionHint>
        </div>
      ) : (
        <form
          className={styles.nameEdit}
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave && trimmed) {
              updateProfile.mutate({ displayName: trimmed }, { onSuccess: finishEditing });
            }
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              !event.nativeEvent.isComposing &&
              !updateProfile.isPending
            )
              finishEditing();
          }}
        >
          <TextInput
            autoFocus
            variant="filled"
            aria-label={label}
            placeholder={t({ en: 'Your name', zh: '你的名字' })}
            value={draft}
            maxLength={50}
            disabled={updateProfile.isPending}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <HeroButton
            variant="ghost"
            size="sm"
            type="button"
            isDisabled={updateProfile.isPending}
            onPress={finishEditing}
          >
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton
            size="sm"
            type="submit"
            isDisabled={!canSave}
            isPending={updateProfile.isPending}
          >
            {updateProfile.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Save', zh: '保存' })}
          </HeroButton>
          {updateProfile.isError && (
            <Typography.Paragraph size="sm" className="scTextDanger" role="alert">
              {readErrorMessage(
                updateProfile.error,
                t({ en: 'Could not save the display name.', zh: '未能保存显示名称。' }),
              )}
            </Typography.Paragraph>
          )}
        </form>
      )}
      {updateProfile.isSuccess && (
        <span role="status" className={styles.srOnly}>
          {t({ en: 'Display name saved.', zh: '显示名称已保存。' })}
        </span>
      )}
    </PreferenceRow>
  );
}

function UsageSection({ enabled }: { enabled: boolean }) {
  const t = useLanguage();
  const usage = useAccountUsageQuery(enabled);
  if (!enabled) return null;

  return (
    <SettingsSection
      title={t(settingFields.planUsage.label)}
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
          <div
            className={['flex flex-col', styles.usageGroup].filter(Boolean).join(' ')}
            style={{ gap: '1rem' }}
            data-slot="settings-usage-group"
          >
            <div
              className="flex flex-wrap gap-4"
              style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}
            >
              <div>
                <Typography.Paragraph style={{ fontWeight: 600 }}>
                  {usage.data.plan.name}
                </Typography.Paragraph>
                <Typography.Paragraph size="sm" color="muted">
                  {usage.data.plan.price === 0
                    ? t({ en: 'Free plan', zh: '免费方案' })
                    : `$${usage.data.plan.price} / ${t({ en: 'month', zh: '月' })}`}
                </Typography.Paragraph>
              </div>
              {usage.data.user.cancelAtPeriodEnd ? (
                <Badge color="orange" variant="light">
                  {t({ en: 'Cancels at period end', zh: '到期后取消' })}
                </Badge>
              ) : null}
            </div>

            <div>
              <div
                className="flex items-center flex-wrap gap-4"
                style={{ marginBottom: 6, justifyContent: 'space-between' }}
              >
                <Typography.Paragraph size="sm">
                  {t({ en: 'Token usage', zh: 'Token 用量' })}
                </Typography.Paragraph>
                <Typography.Paragraph size="sm" color="muted">
                  {formatNumber(usage.data.usage.beagleUsed)} /{' '}
                  {formatNumber(usage.data.usage.beagleLimit)}
                </Typography.Paragraph>
              </div>
              <Progress
                value={percent(usage.data.usage.beagleUsed, usage.data.usage.beagleLimit)}
                size="lg"
              />
            </div>

            <div
              className="grid grid-cols-1 sm:grid-cols-[repeat(var(--columns),minmax(0,1fr))]"
              style={{ '--columns': 3, gap: '0.75rem' } as React.CSSProperties}
            >
              <div className="flex flex-col" style={{ gap: 2 }}>
                <Typography.Paragraph size="xs" color="muted">
                  {t({ en: 'Sessions', zh: '对话数' })}
                </Typography.Paragraph>
                <Typography.Paragraph style={{ fontWeight: 600 }}>
                  {formatNumber(usage.data.usage.sessionCount)}
                </Typography.Paragraph>
              </div>
              <div className="flex flex-col" style={{ gap: 2 }}>
                <Typography.Paragraph size="xs" color="muted">
                  {t({ en: 'Providers', zh: '服务商' })}
                </Typography.Paragraph>
                <Typography.Paragraph style={{ fontWeight: 600 }}>
                  {formatNumber(usage.data.usage.providerCount)}
                </Typography.Paragraph>
              </div>
              <div className="flex flex-col" style={{ gap: 2 }}>
                <Typography.Paragraph size="xs" color="muted">
                  {t({ en: 'Graph nodes', zh: '图谱节点' })}
                </Typography.Paragraph>
                <Typography.Paragraph style={{ fontWeight: 600 }}>
                  {formatNumber(usage.data.usage.graphNodes)}
                </Typography.Paragraph>
              </div>
            </div>

            {usage.data.user.subscriptionEnd ? (
              <Typography.Paragraph size="sm" color="muted">
                {t({ en: 'Renews ', zh: '续期：' })}
                {formatDate(usage.data.user.subscriptionEnd)}
              </Typography.Paragraph>
            ) : null}
          </div>
        ) : null}
      </QueryBoundary>
    </SettingsSection>
  );
}

export function AccountSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [passkeysOpen, setPasskeysOpen] = useState(false);
  const [totpOpen, setTotpOpen] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState(false);

  if (account.isPending) {
    return (
      <div className="flex items-center justify-center" style={{ paddingBlock: '2rem' }}>
        <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'center' }}>
          <Spinner />
          <Typography.Paragraph size="sm" color="muted">
            {t({ en: 'Loading account', zh: '正在加载账户' })}
          </Typography.Paragraph>
        </div>
      </div>
    );
  }

  if (!account.data) {
    return (
      <SettingsSection title={t(settingFields.accountStatus.label)}>
        <Alert color="gray" icon={<AlertIcon size={18} />}>
          <div className="flex flex-col" style={{ gap: '0.75rem', alignItems: 'flex-start' }}>
            <Typography.Paragraph size="sm">
              {t({
                en: 'You are not signed in. Sign in to manage your profile, plan, and security.',
                zh: '当前未登录。登录后可管理个人资料、方案和安全设置。',
              })}
            </Typography.Paragraph>
            <Typography.Paragraph size="xs" color="muted">
              {readErrorMessage(account.error, '')}
            </Typography.Paragraph>
            <HeroButton variant="secondary" size="sm" onPress={() => void account.refetch()}>
              {t({ en: 'Check again', zh: '重新检查' })}
            </HeroButton>
          </div>
        </Alert>
      </SettingsSection>
    );
  }

  const user = account.data.user;
  const tierLabel = user.tier ? user.tier.charAt(0).toUpperCase() + user.tier.slice(1) : '—';
  const isGuest = user.isGuest;

  return (
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <SettingsSection
        title={t(settingFields.details.label)}
        action={
          <span className={styles.detailValue}>
            {isGuest
              ? t({ en: 'Guest session', zh: '访客会话' })
              : t({ en: 'Signed in', zh: '已登录' })}
          </span>
        }
      >
        <div className={styles.preferenceGroup} data-slot="settings-preference-group">
          {isGuest ? (
            <PreferenceRow
              title={t(settingFields.displayName.label)}
              description={t({
                en: 'Sign in to manage your profile.',
                zh: '登录后可管理个人资料。',
              })}
            >
              <span className={styles.detailValue}>
                {user.displayName || t({ en: 'Guest', zh: '访客' })}
              </span>
            </PreferenceRow>
          ) : (
            <DisplayNameForm key={user.id} user={user} />
          )}
          <PreferenceRow
            title={t(settingFields.email.label)}
            description={
              user.email
                ? user.verifiedAt
                  ? t({ en: 'Verified email address.', zh: '邮箱地址已验证。' })
                  : t({ en: 'Email address not verified.', zh: '邮箱地址尚未验证。' })
                : undefined
            }
          >
            <span className={styles.detailValue}>{user.email || '—'}</span>
          </PreferenceRow>
          <PreferenceRow title={t(settingFields.planTier.label)}>
            <span className={styles.detailValue}>{tierLabel}</span>
          </PreferenceRow>
          <PreferenceRow title={t(settingFields.joined.label)}>
            <span className={styles.detailValue}>{formatDate(user.createdAt)}</span>
          </PreferenceRow>
          <PreferenceRow title={t(settingFields.userId.label)}>
            <span className={styles.detailValue}>{user.id}</span>
          </PreferenceRow>
        </div>
      </SettingsSection>

      <UsageSection enabled={!isGuest} />

      <SettingsSection title={t(settingFields.accountSecurity.label)}>
        <div className={styles.preferenceGroup}>
          {isGuest ? (
            <Typography.Paragraph size="sm" color="muted">
              {t({
                en: 'Guest sessions do not have a password. Sign in to secure this account.',
                zh: '访客会话没有密码。登录后可保护此账户。',
              })}
            </Typography.Paragraph>
          ) : (
            <PreferenceRow
              title={t(settingFields.password.label)}
              description={t({
                en: 'Changing it signs out every other device.',
                zh: '修改后其他设备会被退出登录。',
              })}
            >
              <HeroButton variant="ghost" onPress={() => setPasswordOpen(true)}>
                {t({ en: 'Change password', zh: '更改密码' })}
              </HeroButton>
            </PreferenceRow>
          )}
          {passwordNotice && (
            <p className={styles.status} role="status">
              {t({ en: 'Password changed.', zh: '密码已更改。' })}
            </p>
          )}
          <PreferenceRow
            title={t(settingFields.twoFactorAuthentication.label)}
            description={t({
              en: 'Add an authenticator app as a second sign-in step.',
              zh: '添加验证器应用作为登录第二重验证。',
            })}
          >
            <HeroButton variant="ghost" onPress={() => setTotpOpen(true)}>
              {t({ en: 'Manage', zh: '管理' })}
            </HeroButton>
          </PreferenceRow>
          <PreferenceRow
            title={t(settingFields.passkeys.label)}
            description={t({
              en: 'Sign in with your device’s biometrics or PIN.',
              zh: '使用设备的生物识别或 PIN 码登录。',
            })}
          >
            <HeroButton variant="ghost" onPress={() => setPasskeysOpen(true)}>
              {t({ en: 'Manage', zh: '管理' })}
            </HeroButton>
          </PreferenceRow>
          <PreferenceRow
            title={t(settingFields.signedInDevices.label)}
            description={t({
              en: 'Review and sign out sessions on other devices.',
              zh: '查看并退出其他设备上的会话。',
            })}
          >
            <HeroButton variant="ghost" onPress={() => setSessionsOpen(true)}>
              {t({ en: 'Manage', zh: '管理' })}
            </HeroButton>
          </PreferenceRow>
          <PreferenceRow
            title={t(settingFields.thisDevice.label)}
            description={t({
              en: 'Other devices stay signed in.',
              zh: '退出后，其他设备仍保持登录。',
            })}
          >
            <HeroButton variant="ghost" onPress={() => setSignOutOpen(true)}>
              {t({ en: 'Sign out', zh: '退出登录' })}
            </HeroButton>
          </PreferenceRow>
          {!isGuest && (
            <PreferenceRow
              title={t(settingFields.deleteAccount.label)}
              description={t({
                en: 'Permanently removes this account and its data.',
                zh: '永久删除此账户及其全部数据。',
              })}
            >
              <HeroButton
                variant="danger-soft"
                className={styles.toolbarAction}
                aria-label={t(settingFields.deleteAccount.label)}
                onPress={() => setDeleteOpen(true)}
              >
                {t({ en: 'Delete', zh: '删除' })}
              </HeroButton>
            </PreferenceRow>
          )}
        </div>
      </SettingsSection>

      <ChangePasswordModal
        opened={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        onSaved={() => setPasswordNotice(true)}
      />
      <SignOutModal opened={signOutOpen} onClose={() => setSignOutOpen(false)} />
      <SessionsModal opened={sessionsOpen} onClose={() => setSessionsOpen(false)} />
      <PasskeysModal opened={passkeysOpen} onClose={() => setPasskeysOpen(false)} />
      <TotpModal opened={totpOpen} onClose={() => setTotpOpen(false)} />
      <DeleteAccountModal
        opened={deleteOpen}
        email={user.email}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
