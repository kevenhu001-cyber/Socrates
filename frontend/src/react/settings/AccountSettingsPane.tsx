import { Input as ShadcnInput } from '../ui/v3/input';
import { Badge } from '../ui/v3/badge';
import { Button } from '../ui/v3/button';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { useProfileDispatch, useProfileSnapshot } from '../profile/profile.store';
import type { SettingsPaneProps } from './settings.types';
import { Avatar } from '../ui/page/Avatar';

function AccountDetailRows({
  profile,
  label,
}: {
  profile: ReturnType<typeof useProfileSnapshot>;
  label: SettingsPaneProps['label'];
}) {
  return (
    <>
      <SettingsRow
        label={label('加入时间', 'Joined')}
        className="settings-choice"
        control={<span className="settings-choice-value">{profile.user.joinedAt || '—'}</span>}
      />
      <SettingsRow
        label={label('邮箱验证', 'Email verified')}
        className="settings-choice"
        control={
          <span className={'settings-choice-value' + (profile.user.verifiedAt ? ' is-yes' : '')}>
            {profile.user.verifiedAt
              ? label('已验证', 'Verified')
              : label('未验证', 'Not verified')}
          </span>
        }
      />
      <SettingsRow
        label={label('用户 ID', 'User ID')}
        className="settings-choice"
        control={
          <span className="settings-choice-value settings-mono">{profile.user.userId || '—'}</span>
        }
      />
      <SettingsRow
        label={label('续期', 'Renewal')}
        className="settings-choice"
        control={<span className="settings-choice-value">{profile.user.subEnd || '—'}</span>}
      />
    </>
  );
}

export function AccountSettingsPane({ hidden, label }: SettingsPaneProps) {
  const profile = useProfileSnapshot();
  const actions = useProfileDispatch();

  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('账户', 'Account')}
        icon="user"
        eyebrow={settingsGroupLabel('account', label)}
        description={label(
          '管理个人资料、用量与会话安全。',
          'Manage your profile, usage, and session security.',
        )}
      />
      <div className="settings-account-card">
        <Avatar
          className="user-avatar settings-account-avatar"
          initials={profile.user.initials}
          fallback="?"
          decorative={false}
        />
        <div className="settings-account-id">
          <ShadcnInput
            className="settings-account-name"
            type="text"
            maxLength={50}
            defaultValue={profile.user.displayName}
            placeholder={label('你的名字', 'Your name')}
            aria-label={label('显示名称', 'Display name')}
            onBlur={(event) => actions.saveName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            }}
          />
          <span className="settings-account-email">
            {profile.user.email || label('访客模式', 'Guest session')}
          </span>
        </div>
        <Badge variant="secondary">
          {profile.user.tier.charAt(0).toUpperCase() + profile.user.tier.slice(1)}
        </Badge>
      </div>
      <SettingsSection
        title={label('账户详情', 'Account details')}
        description={label(
          '这些信息由账户服务维护，不能在此修改。',
          'These details are maintained by the account service and cannot be edited here.',
        )}
      >
        <AccountDetailRows profile={profile} label={label} />
      </SettingsSection>
      <SettingsSection
        title={label('用量', 'Usage')}
        description={label(
          '查看本月 Token 消耗与配额。',
          'Review this month’s token usage and quota.',
        )}
      >
        <SettingsRow
          label={label('Token 用量', 'Token usage')}
          className="settings-choice"
          control={
            <Button variant="outline" type="button" onClick={actions.openUsage}>
              {label('查看', 'View')}
            </Button>
          }
        />
      </SettingsSection>
      <SettingsSection
        title={label('会话', 'Session')}
        description={label(
          '结束当前设备上的登录状态，其他设备不受影响。',
          'End the signed-in session on this device; other devices stay signed in.',
        )}
      >
        <SettingsRow
          label={label('退出当前设备上的登录状态', 'End the session on this device')}
          className="settings-choice"
          control={
            <Button variant="outline" type="button" onClick={() => actions.signOut()}>
              {label('退出登录', 'Sign out')}
            </Button>
          }
        />
      </SettingsSection>
      <SettingsSection
        title={label('危险区', 'Danger zone')}
        description={label(
          '此操作不可撤销，账户和全部数据会被永久删除。',
          'This cannot be undone. The account and all of its data are permanently deleted.',
        )}
        danger
      >
        <SettingsRow
          label={label('永久删除账户及全部数据', 'Permanently delete your account and all data')}
          labelClassName="settings-danger-text"
          className="settings-choice"
          control={
            <Button variant="destructive" type="button" onClick={() => actions.deleteAccount()}>
              {label('删除账户', 'Delete account')}
            </Button>
          }
        />
      </SettingsSection>
    </section>
  );
}
