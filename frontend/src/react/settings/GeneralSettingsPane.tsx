import { useState } from 'react';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { Switch } from '../ui/v3/switch';
import { Icon } from '../icons/Icon';
import { PreferenceSelect } from './PreferenceSelect';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSaveStatus } from './SettingsSaveStatus';
import { SettingsSection } from './SettingsSection';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import {
  getReplyLanguage,
  setReplyLanguage as persistReplyLanguage,
  type ReplyLanguage,
} from '../../chat/replyLanguage.ts';
import type { SettingsPaneProps, SaveSettingsPreference, SettingsLanguage } from './settings.types';

const THEME_MODES = [
  { value: 'light', icon: 'sun', zh: '浅色', en: 'Light' },
  { value: 'dark', icon: 'moon', zh: '深色', en: 'Dark' },
  { value: 'system', icon: 'display', zh: '跟随系统', en: 'System' },
] as const;

const THEME_STYLES = [
  {
    value: 'socrates',
    icon: 'personalization',
    zh: '现代科技',
    en: 'Modern',
    zhDesc: '中性灰阶，冷色强调。',
    enDesc: 'Neutral greys with a cool accent.',
  },
  {
    value: 'philosophy',
    icon: 'library',
    zh: '古典哲学',
    en: 'Philosophy',
    zhDesc: '暖色纸面，古典衬线气质。',
    enDesc: 'Warm paper tones and a classical voice.',
  },
] as const;

/** Three miniature app windows, the LobeHub theme picker's visual grammar. */
function ThemeModeCards({
  value,
  onChange,
  label,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  label: (zh: string, en: string) => string;
}>) {
  return (
    <RadioGroup
      className="settings-theme-cards"
      direction="row"
      aria-label={label('颜色模式', 'Color mode')}
      value={value}
      onChange={(next) => {
        if (typeof next === 'string') onChange(next);
      }}
    >
      {THEME_MODES.map((mode) => (
        /* The SDK's RadioGroup.Item does not forward custom data attributes,
           so the preview pane carries `data-preview` itself. */
        <RadioGroup.Item key={mode.value} block className="settings-theme-card" value={mode.value}>
          <span className="settings-theme-preview" data-preview={mode.value} aria-hidden="true">
            <span className="settings-theme-preview-rail" />
            <span className="settings-theme-preview-main">
              <span className="settings-theme-preview-bar" />
              <span className="settings-theme-preview-bar is-short" />
              <span className="settings-theme-preview-action" />
            </span>
          </span>
          <span className="settings-theme-card-label">
            <Icon name={mode.icon} size={16} aria-hidden />
            {label(mode.zh, mode.en)}
            {value === mode.value ? (
              <Icon name="check" size={14} className="settings-theme-check" aria-hidden />
            ) : null}
          </span>
        </RadioGroup.Item>
      ))}
    </RadioGroup>
  );
}

/** The two palettes as tonal swatches plus their character, not a dropdown. */
function ThemeStyleCards({
  value,
  onChange,
  label,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  label: (zh: string, en: string) => string;
}>) {
  return (
    <RadioGroup
      className="settings-style-cards"
      direction="row"
      aria-label={label('主题风格', 'Theme style')}
      value={value}
      onChange={(next) => {
        if (typeof next === 'string') onChange(next);
      }}
    >
      {THEME_STYLES.map((style) => (
        <RadioGroup.Item
          key={style.value}
          block
          className="settings-style-card"
          data-active={value === style.value ? 'true' : undefined}
          value={style.value}
        >
          <span className="settings-style-swatch" aria-hidden="true">
            <span className="settings-style-rung" />
            <span className="settings-style-rung" />
            <span className="settings-style-rung" />
            <span className="settings-style-rung is-accent" />
          </span>
          <span className="settings-style-copy">
            <span className="settings-style-name">
              <Icon name={style.icon} size={15} aria-hidden />
              {label(style.zh, style.en)}
            </span>
            <span className="settings-style-desc">{label(style.zhDesc, style.enDesc)}</span>
          </span>
          {value === style.value ? (
            <Icon name="check" size={14} className="settings-theme-check" aria-hidden />
          ) : null}
        </RadioGroup.Item>
      ))}
    </RadioGroup>
  );
}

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
        description={label(
          '选择界面外观、语言和公式显示方式。',
          'Choose how the interface looks, the language, and how formulas appear.',
        )}
        actions={<SettingsSaveStatus label={label} />}
      />
      <SettingsSection
        title={label('外观与语言', 'Appearance & language')}
        description={label(
          '颜色模式和界面语言会同步到账号，其余选项只保存在此设备。',
          'Color mode and interface language sync to your account. The other options are saved on this device.',
        )}
      >
        <div className="settings-appearance-block">
          <p className="settings-appearance-label">{label('颜色模式', 'Color mode')}</p>
          <ThemeModeCards
            value={appearance}
            onChange={(theme) => {
              settingsPreferenceActions.setTheme(theme);
              void savePreference({ theme });
            }}
            label={label}
          />
        </div>
        <div className="settings-preference-fields" data-settings-group="">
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
            <div className="settings-appearance-block">
              <p className="settings-appearance-label">{label('主题风格', 'Theme style')}</p>
              <ThemeStyleCards
                value={style}
                onChange={settingsPreferenceActions.setThemeStyle}
                label={label}
              />
            </div>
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
