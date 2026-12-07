import { Button } from '../ui/v3/button';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { getLegacyActions } from '../legacy/gateway.ts';
import { BellIcon, DatabaseIcon, PlugZapIcon } from 'lucide-react';
import type { SettingsPaneProps } from './settings.types';

export function NotificationsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('通知', 'Notifications')}
        icon="bell"
        eyebrow={settingsGroupLabel('notifications', label)}
        description={label(
          'Socrates 只在浏览器或系统允许时发送通知。',
          'Socrates only sends notifications when the browser or system permits them.',
        )}
      />
      <SettingsSection
        title={label('通知权限', 'Notification permissions')}
        description={label(
          '推送与通知由操作系统或浏览器统一管理。',
          'Push and notification permissions are managed by the operating system or browser.',
        )}
      >
        <SettingsRow
          leading={<BellIcon size={18} aria-hidden />}
          label={label('系统通知权限', 'Notification permissions')}
          description={label(
            '在浏览器或设备系统设置中管理 Socrates 的推送与通知权限。',
            'Manage Socrates notification and push permissions in your browser or device system settings.',
          )}
          className="settings-choice"
          control={<span className="settings-info-badge">{label('系统管理', 'System')}</span>}
        />
      </SettingsSection>
    </section>
  );
}

export function AppConnectionsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('应用与连接', 'Apps & connections')}
        icon="apps"
        eyebrow={settingsGroupLabel('apps', label)}
        description={label(
          '连接外部服务，让 Socrates 在对话中使用它们。',
          'Connect external services so Socrates can use them in chat.',
        )}
      />
      <SettingsSection
        title={label('插件与服务', 'Plugins & services')}
        description={label(
          '浏览可用连接，并管理已配置的插件。',
          'Browse available connections and manage configured plugins.',
        )}
      >
        <SettingsRow
          leading={<PlugZapIcon size={18} aria-hidden />}
          label={label('插件与服务', 'Plugins & services')}
          description={label(
            '查看可用连接，并管理已配置的插件。',
            'Browse available connections and manage configured plugins.',
          )}
          className="settings-choice"
          control={
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                const navigation = getLegacyActions().navigation;
                navigation.openNav('plugins');
              }}
            >
              {label('管理连接', 'Manage connections')}
            </Button>
          }
        />
      </SettingsSection>
    </section>
  );
}

export function DataControlsSettingsPane({ hidden, label }: SettingsPaneProps) {
  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('数据管理', 'Data controls')}
        icon="dataControls"
        eyebrow={settingsGroupLabel('data', label)}
        description={label(
          '管理归档对话和资料库中的文件。',
          'Manage archived chats and the files saved in your Library.',
        )}
      />
      <SettingsSection
        title={label('对话记录', 'Chat history')}
        description={label(
          '查看、恢复或永久删除已归档的对话。',
          'View, restore, or permanently delete archived chats.',
        )}
      >
        <SettingsRow
          label={label('已归档会话', 'Archived sessions')}
          className="settings-choice"
          control={
            <Button
              variant="outline"
              type="button"
              onClick={() => getLegacyActions().navigation.openStorageModal()}
            >
              {label('管理', 'Manage')}
            </Button>
          }
        />
        <SettingsRow
          leading={<DatabaseIcon size={18} aria-hidden />}
          label={label('文件与作品', 'Files & artifacts')}
          description={label(
            '在资料库中查看、整理或删除已保存的内容。',
            'View, organize, and delete saved items in your Library.',
          )}
          className="settings-choice"
          control={
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                const navigation = getLegacyActions().navigation;
                navigation.openNav('library');
              }}
            >
              {label('打开资料库', 'Open Library')}
            </Button>
          }
        />
      </SettingsSection>
    </section>
  );
}
