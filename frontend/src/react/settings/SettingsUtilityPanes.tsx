import { GroupRow } from '../ui/page/GroupRow';
import { SettingsRow } from '../layout/SettingsRow';
import { getLegacyActions } from '../legacy/gateway.ts';
import type { SettingsPaneProps } from './settings.types';

export function NotificationsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsRow
        label={label('通知权限', 'Notification permissions')}
        description={label('要更改通知权限，请打开浏览器或设备的系统设置。', 'To change notification permissions, open your browser or device settings.')}
        className="settings-choice"
        control={<span className="settings-choice-value">{label('由系统管理', 'Managed by system')}</span>}
      />
    </section>
  );
}

export function AppConnectionsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <GroupRow
        title={label('管理连接', 'Manage connections')}
        description={label('浏览可在对话中使用的服务，或管理已连接的应用。', 'Browse services for your chats or manage the apps you’ve connected.')}
        onClick={() => getLegacyActions().navigation.openNav('plugins')}
      />
    </section>
  );
}

export function DataControlsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <div className="settings-section-body">
        <GroupRow
          title={label('已归档会话', 'Archived sessions')}
          description={label('恢复或永久删除归档对话。', 'Restore or permanently delete archived chats.')}
          onClick={() => getLegacyActions().navigation.openStorageModal()}
        />
        <GroupRow
          title={label('打开资料库', 'Open Library')}
          description={label('查看文件与作品。', 'View your files and artifacts.')}
          onClick={() => getLegacyActions().navigation.openNav('library')}
        />
      </div>
    </section>
  );
}
