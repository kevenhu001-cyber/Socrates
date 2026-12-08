import { useState } from 'react';
import { Switch } from '../ui/v3/switch';
import { PreferenceSelect } from './PreferenceSelect';
import { ColorModeChoice } from './ColorModeChoice';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsSaveStatus } from './SettingsSaveStatus';
import { SettingsSection } from './SettingsSection';
import { useUserInfo } from '../sidebar-chrome/sidebarChrome.store';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import {
  getReplyLanguage,
  setReplyLanguage as persistReplyLanguage,
  type ReplyLanguage,
} from '../../chat/replyLanguage.ts';
import type { SettingsPaneProps, SaveSettingsPreference, SettingsLanguage } from './settings.types';

export function GeneralSettingsPane({
  hidden,
  label,
  language,
  onLanguageChange,
  savePreference,
}: Readonly<SettingsPaneProps & {
  language: SettingsLanguage;
  onLanguageChange: (language: string) => void;
  savePreference: SaveSettingsPreference;
}>) {
  const appearance = useSettingsPreferencesStore((state) => state.theme);
  const style = useSettingsPreferencesStore((state) => state.themeStyle);
  const showMath = useSettingsPreferencesStore((state) => state.showMath);
  const signedIn = useUserInfo().isSignedIn;
  const mathLabel = label('显示数学公式', 'Show math formulas');
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(getReplyLanguage);

  return (
    <section className="settings-pane settings-general" hidden={hidden}>
      <SettingsSection
        title={label('界面偏好', 'Interface preferences')}
        description={signedIn
          ? label('颜色模式与界面语言会随账号同步。', 'Color mode and interface language follow your account.')
          : label('访客的偏好保存在当前浏览器。', 'As a guest, your preferences stay in this browser.')}
        actions={<SettingsSaveStatus label={label} />}
      >
        <SettingsRow
          label={label('颜色模式', 'Color mode')}
          className="settings-choice settings-color-mode"
          control={
            <ColorModeChoice
              label={label}
              value={appearance}
              onChange={(theme) => {
                settingsPreferenceActions.setTheme(theme);
                void savePreference({ theme });
              }}
            />
          }
        />
        <PreferenceSelect
          id="settings-language"
          label={label('界面语言', 'Language')}
          value={language}
          options={[{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }]}
          onValueChange={onLanguageChange}
        />
      </SettingsSection>
      <SettingsSection
        title={label('此设备上的偏好', 'On this device')}
        description={label('不影响其他设备上的 Socrates。', 'These changes don’t affect Socrates on other devices.')}
      >
        <PreferenceSelect
          id="settings-theme-style"
          label={label('主题风格', 'Theme style')}
          options={[
            { value: 'socrates', label: label('现代科技', 'Modern') },
            { value: 'philosophy', label: label('古典哲学', 'Philosophy') },
          ]}
          value={style}
          onValueChange={settingsPreferenceActions.setThemeStyle}
        />
        <PreferenceSelect
          id="settings-reply-language"
          label={label('回答语言', 'Answer language')}
          value={replyLanguage}
          options={[
            { value: 'auto', label: label('跟随输入', 'Match my writing') },
            { value: 'zh', label: '中文' },
            { value: 'en', label: 'English' },
          ]}
          onValueChange={(next) => {
            setReplyLanguage(next as ReplyLanguage);
            persistReplyLanguage(next as ReplyLanguage);
          }}
        />
        <SettingsRow
          htmlFor="settings-show-math"
          label={mathLabel}
          description={label('关闭后显示公式的 LaTeX 原文。', 'Turn this off to read the LaTeX source.')}
          className="settings-choice settings-choice--switch"
          control={
            <Switch
              id="settings-show-math"
              aria-label={mathLabel}
              checked={showMath}
              onCheckedChange={settingsPreferenceActions.setShowMath}
            />
          }
        />
      </SettingsSection>
    </section>
  );
}
