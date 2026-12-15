import { useEffect, useState } from 'react';
import { Stack } from '@mantine/core';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { useAppearance, useDisplayPrefs } from '../../lib/display';
import { useLanguage, usePreferences } from '../../lib/language';
import {
  MutationStatus,
  PreferenceRow,
  PreferenceSegments,
  PreferenceSelect,
  QueryBoundary,
  SettingsSection,
} from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import { readDeviceSetting, writeDeviceSetting } from './settings.utils';
import styles from './settings.module.css';

const REPLY_LANGUAGE_KEY = 'socrates-reply-language';
type ReplyLanguage = 'auto' | 'zh' | 'en';

function normalizeReplyLanguage(value: string): ReplyLanguage {
  return value === 'zh' || value === 'en' ? value : 'auto';
}

export function GeneralSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const themeSave = usePatchPreferencesMutation();
  const languageSave = usePatchPreferencesMutation();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const { colorScheme, changeColorScheme, themeStyle, setThemeStyle } = useAppearance();
  const showMath = useDisplayPrefs((state) => state.showMath);
  const setShowMath = useDisplayPrefs((state) => state.setShowMath);
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(() =>
    normalizeReplyLanguage(readDeviceSetting(REPLY_LANGUAGE_KEY, 'auto')),
  );
  const [storageUnavailable, setStorageUnavailable] = useState(false);

  useEffect(() => {
    const stored = account.data?.user.preferences.language;
    if ((stored === 'zh' || stored === 'en') && !readDeviceSetting('socrates-web-preferences', ''))
      setLanguage(stored);
  }, [account.data, setLanguage]);

  const colorLabel = t({ en: 'Color mode', zh: '颜色模式' });
  const languageLabel = t({ en: 'Interface language', zh: '界面语言' });
  const themeStyleLabel = t({ en: 'Theme style', zh: '主题风格' });
  const replyLabel = t({ en: 'Answer language', zh: '回答语言' });

  return (
    <Stack gap="lg">
      <SettingsSection
        title={t({ en: 'Appearance & language', zh: '外观与语言' })}
        description={
          account.data
            ? t({ en: 'These choices sync to your account.', zh: '这些选项会同步到你的账户。' })
            : t({
                en: 'Changes apply to this browser. Sign in to sync across devices.',
                zh: '选项保存在此浏览器，登录后可跨设备同步。',
              })
        }
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading account preferences', zh: '正在加载账户偏好' })}
        >
          <div className={styles.preferenceGroup} data-slot="settings-preference-group">
            <PreferenceRow
              title={colorLabel}
              htmlFor="settings-color-mode"
              feedback={
                <MutationStatus
                  {...themeSave}
                  compact
                  savedLabel={t({ en: 'Color mode saved.', zh: '颜色模式已保存。' })}
                  onRetry={() => {
                    if (themeSave.variables) themeSave.mutate(themeSave.variables);
                  }}
                />
              }
            >
              <PreferenceSelect
                id="settings-color-mode"
                label={colorLabel}
                value={colorScheme === 'auto' ? 'system' : colorScheme}
                options={[
                  { value: 'light', label: t({ en: 'Light', zh: '浅色' }) },
                  { value: 'dark', label: t({ en: 'Dark', zh: '深色' }) },
                  { value: 'system', label: t({ en: 'System', zh: '跟随系统' }) },
                ]}
                onChange={(theme) => {
                  changeColorScheme(theme === 'system' ? 'auto' : theme);
                  if (account.data) themeSave.mutate({ theme });
                }}
              />
            </PreferenceRow>
            <PreferenceRow
              title={languageLabel}
              htmlFor="settings-interface-language"
              feedback={
                <MutationStatus
                  {...languageSave}
                  compact
                  savedLabel={t({ en: 'Language saved.', zh: '界面语言已保存。' })}
                  onRetry={() => {
                    if (languageSave.variables) languageSave.mutate(languageSave.variables);
                  }}
                />
              }
            >
              <PreferenceSelect
                id="settings-interface-language"
                label={languageLabel}
                value={language}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'zh', label: '中文' },
                ]}
                onChange={(next) => {
                  setLanguage(next);
                  if (account.data) languageSave.mutate({ language: next });
                }}
              />
            </PreferenceRow>
          </div>
        </QueryBoundary>
      </SettingsSection>
      <SettingsSection
        title={t({ en: 'On this device', zh: '此设备' })}
        description={t({
          en: 'These preferences stay in this browser.',
          zh: '这些偏好只保存在当前浏览器。',
        })}
      >
        <div className={styles.preferenceGroup} data-slot="settings-preference-group">
          <PreferenceRow title={themeStyleLabel} htmlFor="settings-theme-style">
            <PreferenceSelect
              id="settings-theme-style"
              label={themeStyleLabel}
              value={themeStyle}
              options={[
                { value: 'socrates', label: t({ en: 'Modern', zh: '现代' }) },
                { value: 'philosophy', label: t({ en: 'Philosophy', zh: '哲学' }) },
              ]}
              onChange={setThemeStyle}
            />
          </PreferenceRow>
          <PreferenceRow title={replyLabel} htmlFor="settings-answer-language">
            <PreferenceSelect
              id="settings-answer-language"
              label={replyLabel}
              value={replyLanguage}
              options={[
                { value: 'auto', label: t({ en: 'Match my writing', zh: '跟随输入' }) },
                { value: 'zh', label: '中文' },
                { value: 'en', label: 'English' },
              ]}
              onChange={(next) => {
                setReplyLanguage(next);
                setStorageUnavailable(!writeDeviceSetting(REPLY_LANGUAGE_KEY, next));
              }}
            />
          </PreferenceRow>
          <PreferenceRow
            title={t({ en: 'Show math formulas', zh: '显示数学公式' })}
            htmlFor="settings-math"
            description={t({
              en: 'Turn this off to read the LaTeX source.',
              zh: '关闭后显示 LaTeX 源码。',
            })}
          >
            <Switch id="settings-math" checked={showMath} onCheckedChange={setShowMath} />
          </PreferenceRow>
          {storageUnavailable && (
            <div className={styles.status} role="status">
              {t({
                en: 'Active for this page only; browser storage is unavailable.',
                zh: '浏览器存储不可用，这项更改仅对当前页面生效。',
              })}
            </div>
          )}
        </div>
      </SettingsSection>
    </Stack>
  );
}

export function DisplaySettingsSection() {
  const t = useLanguage();
  const {
    fontScale,
    setFontScale,
    contentWidth,
    setContentWidth,
    backgroundDark,
    backgroundLight,
    setBackgroundDark,
    setBackgroundLight,
    showGrid,
    setShowGrid,
  } = useDisplayPrefs();
  const sizeLabel = t({ en: 'Text size', zh: '文字大小' });
  const widthLabel = t({ en: 'Reading width', zh: '阅读宽度' });
  const canvasLabel = t({ en: 'Canvas color', zh: '画布颜色' });
  const gridLabel = t({ en: 'Show grid', zh: '显示网格' });
  const canvasPickers = [
    {
      mode: 'dark' as const,
      value: backgroundDark,
      set: setBackgroundDark,
      fallback: '#0d0d0d',
      label: t({ en: 'Dark', zh: '深色' }),
    },
    {
      mode: 'light' as const,
      value: backgroundLight,
      set: setBackgroundLight,
      fallback: '#ffffff',
      label: t({ en: 'Light', zh: '浅色' }),
    },
  ];
  return (
    <Stack gap="lg">
      <figure className={styles.readingPreview}>
        <figcaption>{t({ en: 'Reading preview', zh: '阅读效果预览' })}</figcaption>
        <div className={styles.readingSample} data-width={contentWidth}>
          <p className={styles.sampleQuestion}>
            {t({
              en: 'Why don’t we see most stars during the day?',
              zh: '为什么白天看不到大多数星星？',
            })}
          </p>
          <p>
            {t({
              en: 'The stars are still there. Air scatters sunlight in every direction, making starlight difficult to see against the bright sky.',
              zh: '星星一直都在。白天，大气把阳光散射到各个方向，微弱的星光就很难从明亮的天空中分辨出来。',
            })}
          </p>
        </div>
      </figure>
      <SettingsSection title={t({ en: 'Reading & layout', zh: '阅读与版式' })}>
        <div className={styles.preferenceGroup} data-slot="settings-preference-group">
          <PreferenceRow
            title={sizeLabel}
            description={t({
              en: 'Scales interface text on this device.',
              zh: '调整此设备的界面文字大小。',
            })}
          >
            <PreferenceSegments
              label={sizeLabel}
              value={fontScale}
              options={[
                { value: 's', label: t({ en: 'Small', zh: '小' }) },
                { value: 'm', label: t({ en: 'Standard', zh: '标准' }) },
                { value: 'l', label: t({ en: 'Large', zh: '大' }) },
              ]}
              onChange={setFontScale}
            />
          </PreferenceRow>
          <PreferenceRow
            title={widthLabel}
            description={t({
              en: 'Width of the conversation column.',
              zh: '调整对话正文的宽度。',
            })}
          >
            <PreferenceSegments
              label={widthLabel}
              value={contentWidth}
              options={[
                { value: 'narrow', label: t({ en: 'Narrow', zh: '窄' }) },
                { value: 'normal', label: t({ en: 'Standard', zh: '标准' }) },
                { value: 'wide', label: t({ en: 'Wide', zh: '宽' }) },
              ]}
              onChange={setContentWidth}
            />
          </PreferenceRow>
          <PreferenceRow
            title={canvasLabel}
            description={t({
              en: 'Custom background for each color mode on this device.',
              zh: '自定义此设备在各颜色模式下的背景。',
            })}
          >
            <div className={styles.bgPickers}>
              {canvasPickers.map((picker) => (
                <label key={picker.mode} className={styles.bgPicker}>
                  <input
                    type="color"
                    value={picker.value || picker.fallback}
                    aria-label={`${canvasLabel} · ${picker.label}`}
                    onChange={(event) => picker.set(event.currentTarget.value)}
                  />
                  <span>{picker.label}</span>
                </label>
              ))}
              {(backgroundDark || backgroundLight) && (
                <SdkButton
                  size="xs"
                  variant="ghost"
                  color="secondary"
                  onClick={() => {
                    setBackgroundDark('');
                    setBackgroundLight('');
                  }}
                >
                  {t({ en: 'Reset', zh: '重置' })}
                </SdkButton>
              )}
            </div>
          </PreferenceRow>
          <PreferenceRow
            title={gridLabel}
            htmlFor="settings-grid"
            description={t({
              en: 'A subtle dot grid behind the workspace.',
              zh: '在工作区背景显示细密点阵。',
            })}
          >
            <Switch id="settings-grid" checked={showGrid} onCheckedChange={setShowGrid} />
          </PreferenceRow>
        </div>
      </SettingsSection>
    </Stack>
  );
}
