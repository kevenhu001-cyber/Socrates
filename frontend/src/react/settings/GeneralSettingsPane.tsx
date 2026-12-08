import { useState } from 'react';
import { Switch } from '../ui/v3/switch';
import { PreferenceSelect } from './PreferenceSelect';
import { ColorModeChoice } from './ColorModeChoice';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsSaveStatus } from './SettingsSaveStatus';
import { SettingsSection } from './SettingsSection';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import {
  getReplyLanguage,
  setReplyLanguage as persistReplyLanguage,
  type ReplyLanguage,
} from '../../chat/replyLanguage.ts';
import type { SettingsPaneProps, SaveSettingsPreference, SettingsLanguage } from './settings.types';

export function GeneralSettingsPane({
  hidden, label, language, onLanguageChange, savePreference,
}: Readonly<SettingsPaneProps & {
  language: SettingsLanguage;
  onLanguageChange: (language: string) => void;
  savePreference: SaveSettingsPreference;
}>) {
  const appearance = useSettingsPreferencesStore((state) => state.theme);
  const style = useSettingsPreferencesStore((state) => state.themeStyle);
  const showMath = useSettingsPreferencesStore((state) => state.showMath);
  const mathLabel = label('显示数学公式', 'Show math formulas');
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(getReplyLanguage);
  return (
    <section className="settings-pane settings-general" hidden={hidden}>
      <SettingsSection title={label('外观', 'Appearance')}>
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
          id="settings-theme-style"
          label={label('主题风格', 'Theme style')}
          options={[
            { value: 'socrates', label: label('现代科技', 'Modern') },
            { value: 'philosophy', label: label('古典哲学', 'Philosophy') },
          ]}
          value={style}
          onValueChange={settingsPreferenceActions.setThemeStyle}
        />
      </SettingsSection>
      <SettingsSection title={label('语言与公式', 'Language & formulas')}>
        <PreferenceSelect
          id="settings-language"
          label={label('界面语言', 'Language')}
          value={language}
          options={[{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }]}
          onValueChange={onLanguageChange}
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
          className="settings-choice settings-choice--switch"
          control={<Switch id="settings-show-math" className="settings-math-switch" aria-label={mathLabel}
            checked={showMath} onCheckedChange={settingsPreferenceActions.setShowMath} />}
        />
      </SettingsSection>
      <footer className="settings-sync-note">
        <p>{label('登录后，颜色模式和界面语言可同步到账号。此页的其他偏好仅保存在此设备。', 'When signed in, color mode and interface language sync to your account. The other preferences on this page stay on this device.')}</p>
        <SettingsSaveStatus label={label} />
      </footer>
    </section>
  );
}
