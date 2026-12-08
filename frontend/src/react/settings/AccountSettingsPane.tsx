import { useState, type FormEvent } from 'react';
import { Input } from '../ui/v3/input';
import { Field, FieldLabel } from '../ui/v3/form';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsSection } from './SettingsSection';
import { useProfileDispatch, useProfileSnapshot } from '../profile/profile.store';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import type { SettingsLabel, SettingsPaneProps } from './settings.types';
import { Avatar } from '../ui/page/Avatar';

function DisplayNameEditor({
  label,
  name,
  onSave,
}: Readonly<{
  label: SettingsLabel;
  name: string;
  onSave: (name: string) => Promise<boolean>;
}>) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const value = draft ?? name;
  const canSave = value.trim().length > 0 && value.trim() !== name && !saving;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(false);
    const saved = await onSave(value.trim());
    if (saved) setDraft(null);
    else setError(true);
    setSaving(false);
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <Field className="settings-name-editor">
        <FieldLabel htmlFor="settings-account-name">{label('显示名称', 'Display name')}</FieldLabel>
        <div className="settings-name-controls">
          <Input
            id="settings-account-name"
            value={value}
            onChange={(event) => setDraft(event.target.value)}
            readOnly={saving}
            maxLength={50}
            placeholder={label('你的名字', 'Your name')}
            aria-describedby={error ? 'settings-name-error' : undefined}
          />
          <Button variant="outline" type="submit" disabled={!canSave} loading={saving}>
            {label('保存', 'Save')}
          </Button>
        </div>
        {error ? (
          <p id="settings-name-error" className="settings-name-error" role="status">
            {label('没能保存名称，修改仍在，可重试。', 'Couldn’t save the name. Your edit is still here; try again.')}
          </p>
        ) : null}
      </Field>
    </form>
  );
}

export function AccountSettingsPane({ hidden, label }: SettingsPaneProps) {
  const { user } = useProfileSnapshot();
  const identity = useUserInfo();
  const actions = useProfileDispatch();
  const displayName = user.displayName || identity.displayName;
  const title = identity.isSignedIn ? displayName || user.email : label('访客模式', 'Guest session');
  const plan = identity.tier === 'diophantus' || identity.tier === 'free'
    ? label('免费版', 'Free')
    : identity.tierLabel;

  return (
    <section className="settings-pane" hidden={hidden}>
      <div className="settings-profile-summary">
        <Avatar className="settings-profile-avatar" initials={identity.isSignedIn ? user.initials : null} fallback={<Icon name="user" size={24} />} />
        <div>
          <strong>{title}</strong>
          {identity.isSignedIn && user.email && user.email !== title ? <p>{user.email}</p> : null}
          {!identity.isSignedIn ? <p>{label('登录后可管理个人资料和账号安全。', 'Sign in to manage your profile and account security.')}</p> : null}
        </div>
      </div>
      {identity.isSignedIn ? (
        <>
          <SettingsSection title={label('个人资料', 'Profile')}>
            <DisplayNameEditor key={user.userId} label={label} name={user.displayName} onSave={actions.saveName} />
            <dl className="settings-account-facts">
              <div><dt>{label('邮箱验证', 'Email verification')}</dt><dd>{user.verifiedAt ? label('已验证', 'Verified') : label('未验证', 'Not verified')}</dd></div>
              <div><dt>{label('加入时间', 'Joined')}</dt><dd>{user.joinedAt || '—'}</dd></div>
              <div><dt>{label('用户 ID', 'User ID')}</dt><dd><code>{user.userId || '—'}</code></dd></div>
            </dl>
          </SettingsSection>
          <SettingsSection title={label('方案与用量', 'Plan & usage')}>
            <SettingsRow
              label={label('当前方案', 'Current plan')}
              description={user.subEnd ? label(`续期 ${user.subEnd}`, `Renews ${user.subEnd}`) : undefined}
              control={<span className="settings-choice-value">{plan}</span>}
            />
            <SettingsRow
              label={label('Token 用量', 'Token usage')}
              description={label('本月用量与配额。', 'Usage and quota for this month.')}
              className="settings-choice"
              control={<Button variant="outline" onClick={actions.openUsage}>{label('查看', 'View')}</Button>}
            />
          </SettingsSection>
          <SettingsSection title={label('账号安全', 'Account security')}>
            <SettingsRow
              label={label('当前设备', 'This device')}
              description={label('退出后，其他设备仍保持登录。', 'Other devices stay signed in.')}
              control={<Button variant="outline" onClick={() => actions.signOut()}>{label('退出登录', 'Sign out')}</Button>}
            />
            <SettingsRow
              label={label('永久删除', 'Permanent deletion')}
              description={label('账户及其数据将被删除，无法撤销。', 'Permanently deletes your account and its data.')}
              control={<Button variant="destructive" onClick={() => actions.deleteAccount()}>{label('删除账户', 'Delete account')}</Button>}
            />
          </SettingsSection>
        </>
      ) : null}
    </section>
  );
}
