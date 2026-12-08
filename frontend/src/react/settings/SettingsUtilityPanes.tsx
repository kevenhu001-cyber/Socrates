import { useEffect, useState } from 'react';
import { Icon } from '../icons/Icon';
import { GroupRow } from '../ui/page/GroupRow';
import { SettingsSection } from './SettingsSection';
import { getLegacyActions } from '../legacy/gateway.ts';
import type { SettingsPaneProps } from './settings.types';

function readNotificationPermission(): NotificationPermission | 'unavailable' {
  return typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
}

export function NotificationsSettingsPane({ hidden, label }: SettingsPaneProps) {
  const [permission, setPermission] = useState(readNotificationPermission);
  useEffect(() => {
    if (hidden) return;
    const refresh = () => setPermission(readNotificationPermission());
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [hidden]);

  const status = {
    granted: label('浏览器已允许', 'Allowed by browser'),
    denied: label('浏览器已阻止', 'Blocked by browser'),
    default: label('浏览器尚未授权', 'Not granted yet'),
    unavailable: label('当前浏览器无法使用通知', 'Unavailable in this browser'),
  }[permission];

  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsSection title={label('浏览器权限', 'Browser permission')}>
        <div className="settings-permission-detail">
          <strong><Icon name="bell" size={18} aria-hidden />{status}</strong>
          <p>{permission === 'unavailable'
            ? label('可在支持站点通知的浏览器中使用此功能。', 'Use a browser that supports website notifications to receive them.')
            : label('要更改权限，请在地址栏的网站设置或设备设置中管理通知。', 'To make changes, manage notifications in the site controls in your address bar or in your device settings.')}</p>
        </div>
      </SettingsSection>
    </section>
  );
}

export function AppConnectionsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsSection title={label('已连接的服务', 'Connected services')}>
        <GroupRow
          leading={<Icon name="plug" size={20} aria-hidden />}
          title={label('管理连接', 'Manage connections')}
          description={label('前往应用目录添加、重新连接或断开服务。', 'Find, reconnect, or disconnect services in the Apps directory.')}
          onClick={() => getLegacyActions().navigation.openNav('plugins')}
        />
      </SettingsSection>
    </section>
  );
}

export function DataControlsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsSection title={label('已保存的内容', 'Saved content')}>
        <GroupRow
          leading={<Icon name="storage" size={20} aria-hidden />}
          title={label('已归档会话', 'Archived sessions')}
          description={label('查看、恢复或永久删除归档的对话。', 'View, restore, or permanently delete archived chats.')}
          onClick={() => getLegacyActions().navigation.openStorageModal()}
          aria-haspopup="dialog"
        />
        <GroupRow
          leading={<Icon name="library" size={20} aria-hidden />}
          title={label('打开资料库', 'Open Library')}
          description={label('整理上传的文件和对话生成的作品。', 'Organize uploaded files and artifacts created in chat.')}
          onClick={() => getLegacyActions().navigation.openNav('library')}
        />
      </SettingsSection>
    </section>
  );
}
