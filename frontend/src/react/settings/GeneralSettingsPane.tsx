import { useState } from 'react';
import { Switch } from '../ui/v3/switch';
import { Icon } from '../icons/Icon';
import { PreferenceSelect } from './PreferenceSelect';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import {
  getReplyLanguage,
  setReplyLanguage as persistReplyLanguage,
  type ReplyLanguage,
} from '../../chat/replyLanguage.ts';
import type { SettingsPaneProps, SaveSettingsPreference, SettingsLanguage } from './settings.types';

/**
 * General: theme, theme style, interface language, and the answer-language
 * preference. All of it reads the settings store, so a value painted here is
 * the value the rest of the app is already showing (no DOM re-read, no
 * MutationObserver round trip).
 */
export function GeneralSettingsPane({
  hidden,
  label,
  language,
  onLanguageChange,
  savePreference,
}: Readonly<
  SettingsPaneProps & {
    language: SettingsLanguage;
    onLanguageChange: (language: string) => void;
    savePreference: SaveSettingsPreference;
  }
>) {
  const appearance = useSettingsPreferencesStore((state) => state.theme);
  const style = useSettingsPreferencesStore((state) => state.themeStyle);
  const showMath = useSettingsPreferencesStore((state) => state.showMath);
  const mathLabel = label('显示数学公式', 'Show math formulas');
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(getReplyLanguage);
  return (
    <section className="settings-pane settings-general" hidden={hidden}>
      <SettingsPaneHeader
        title={label('常规', 'General')}
        eyebrow={settingsGroupLabel('general', label)}
        description={label(
          '选择界面外观、语言和公式显示方式。',
          'Choose how the interface looks, the language, and how formulas appear.',
        )}
        actions={
          <output className="settings-save-hint">
            <Icon name="check" size={14} aria-hidden />
            {label('自动保存', 'Saved automatically')}
          </output>
        }
      />
      <SettingsSection
        title={label('外观与语言', 'Appearance & language')}
        description={label(
          '这些偏好会立即应用，并同步到你的账户。',
          'These preferences apply immediately and sync to your account.',
        )}
      >
        <div className="settings-preference-fields" data-settings-group="">
          <PreferenceSelect
            id="settings-appearance"
            label={label('主题', 'Theme')}
            description={label(
              '选择界面使用的明暗配色。',
              'Choose the light or dark palette used across the interface.',
            )}
            value={appearance}
            options={[
              { value: 'system', label: label('系统', 'System') },
              { value: 'light', label: label('浅色', 'Light') },
              { value: 'dark', label: label('深色', 'Dark') },
            ]}
            onValueChange={(theme) => {
              settingsPreferenceActions.setTheme(theme);
              void savePreference({ theme });
            }}
          />
          <PreferenceSelect
            id="settings-language"
            label={label('语言', 'Language')}
            description={label(
              '更改菜单、标签和提示所用的语言。',
              'Changes the language used by menus, labels, and hints.',
            )}
            value={language}
            options={[
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'English' },
            ]}
            onValueChange={onLanguageChange}
          />
          <SettingsRow
            htmlFor="settings-show-math"
            label={mathLabel}
            description={label(
              '使用 KaTeX 渲染对话中的数学表达式。',
              'Render mathematical expressions in the conversation with KaTeX.',
            )}
            className="settings-choice settings-choice--switch"
            control={
              <Switch
                id="settings-show-math"
                className="settings-math-switch"
                aria-label={mathLabel}
                checked={showMath}
                onCheckedChange={settingsPreferenceActions.setShowMath}
              />
            }
          />
        </div>
        <details className="settings-general-more">
          <summary>{label('更多外观与语言选项', 'More appearance and language options')}</summary>
          <div className="settings-preference-fields" data-settings-group="">
            <PreferenceSelect
              id="settings-theme-style"
              label={label('主题风格', 'Theme style')}
              value={style}
              options={[
                { value: 'socrates', label: label('现代科技', 'Modern') },
                { value: 'philosophy', label: label('古典哲学', 'Philosophy') },
              ]}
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
          </div>
        </details>
      </SettingsSection>
    </section>
  );
}
