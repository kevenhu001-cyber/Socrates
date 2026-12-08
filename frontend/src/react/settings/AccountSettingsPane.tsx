import { Input as ShadcnInput } from '../ui/v3/input';
import { Badge } from '../ui/v3/badge';
import { Button } from '../ui/v3/button';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsSection } from './SettingsSection';
import { useProfileDispatch, useProfileSnapshot } from '../profile/profile.store';
import type { SettingsPaneProps } from './settings.types';
import { Avatar } from '../ui/page/Avatar';

function AccountDetailRows({
  profile,
  label,
}: Readonly<{
  profile: ReturnType<typeof useProfileSnapshot>;
  label: SettingsPaneProps['label'];
}>) {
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
      <SettingsSection title={label('账户管理', 'Account management')}>
        <SettingsRow label={label('Token 用量', 'Token usage')}
          description={label('本月用量与配额。', 'Usage and quota for this month.')}
          className="settings-choice" control={
            <Button variant="outline" type="button" onClick={actions.openUsage}>{label('查看', 'View')}</Button>
          } />
        <SettingsRow label={label('退出登录', 'Sign out')}
          description={label('仅退出这台设备，其他设备不受影响。', 'Sign out on this device only.')}
          className="settings-choice" control={
            <Button variant="outline" type="button" onClick={() => actions.signOut()}>{label('退出登录', 'Sign out')}</Button>
          } />
        <SettingsRow label={label('删除账户', 'Delete account')}
          description={label('永久删除账户及所有数据，无法撤销。', 'Permanently delete your account and all its data. This cannot be undone.')}
          className="settings-choice" control={
            <Button variant="destructive" type="button" onClick={() => actions.deleteAccount()}>{label('删除账户', 'Delete account')}</Button>
          } />
      </SettingsSection>
    </section>
  );
}
