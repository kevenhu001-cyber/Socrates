import { Button as HeroButton } from '@heroui/react/button';
import { settingFields } from './settingFields';
import { useEffect, useState } from 'react';

import { SegmentedControl, Switch } from '../../ui/ChoiceControls';

import { useMediaQuery } from '@mantine/hooks';
import { useAppearance, useDisplayPrefs } from '../../lib/display';
import { useLanguage, usePreferences } from '../../lib/language';
import {
  hasReducedMotionOverride,
  setReducedMotionPreference,
  useMotionSuppressed,
} from '../../lib/motionPreference';
import {
  normalizeReplyLanguage,
  readReplyLanguage,
  writeReplyLanguage,
  type ReplyLanguage,
} from '../../lib/replyLanguage';
import {
  MutationStatus,
  PreferenceRow,
  PreferenceSegments,
  PreferenceSelect,
  QueryBoundary,
  SettingsSection,
} from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import { readDeviceSetting } from './settings.utils';
import styles from './settings.module.css';

type ThemeChoice = 'system' | 'light' | 'dark';

export function GeneralSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const themeSave = usePatchPreferencesMutation();
  const languageSave = usePatchPreferencesMutation();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const { colorScheme, changeColorScheme } = useAppearance();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const showMath = useDisplayPrefs((state) => state.showMath);
  const setShowMath = useDisplayPrefs((state) => state.setShowMath);
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(() => readReplyLanguage());
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(() => hasReducedMotionOverride());
  const motionSuppressed = useMotionSuppressed();

  useEffect(() => {
    const stored = account.data?.user.preferences.language;
    if ((stored === 'zh' || stored === 'en') && !readDeviceSetting('socrates-web-preferences', ''))
      setLanguage(stored);
  }, [account.data, setLanguage]);

  const colorLabel = t(settingFields.colorMode.label);
  const languageLabel = t(settingFields.interfaceLanguage.label);
  const replyLabel = t(settingFields.answerLanguage.label);
  const saveTheme = (theme: ThemeChoice) => {
    changeColorScheme(theme === 'system' ? 'auto' : theme);
    if (account.data) themeSave.mutate({ theme });
  };
  const themeOptions: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: t({ en: 'System', zh: '跟随系统' }) },
    { value: 'light', label: t({ en: 'Light', zh: '浅色' }) },
    { value: 'dark', label: t({ en: 'Dark', zh: '深色' }) },
  ];

  return (
    <div className="flex flex-col" style={{ gap: '1.25rem' }}>
      <SettingsSection
        title={t(settingFields.appearanceLanguage.label)}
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
              htmlFor={mobile ? 'settings-color-mode' : undefined}
              description={t({
                en: 'Choose the reading surface for day, night, or your device setting.',
                zh: '选择适合白天、夜晚或跟随设备的阅读界面。',
              })}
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
              {mobile ? (
                <PreferenceSelect
                  id="settings-color-mode"
                  label={colorLabel}
                  value={colorScheme === 'auto' ? 'system' : colorScheme}
                  options={[
                    { value: 'light', label: t({ en: 'Light', zh: '浅色' }) },
                    { value: 'dark', label: t({ en: 'Dark', zh: '深色' }) },
                    { value: 'system', label: t({ en: 'System', zh: '跟随系统' }) },
                  ]}
                  onChange={(theme) => saveTheme(theme as ThemeChoice)}
                />
              ) : (
                <SegmentedControl
                  aria-label={colorLabel}
                  value={colorScheme === 'auto' ? 'system' : colorScheme}
                  onChange={(theme) => saveTheme(theme as ThemeChoice)}
                  className={styles.segments}
                >
                  {themeOptions.map((option) => (
                    <SegmentedControl.Option
                      key={option.value}
                      value={option.value}
                      aria-label={option.label}
                    >
                      <span className={styles.themeOptionContent}>
                        <span
                          className={styles.themePreview}
                          data-preview={option.value}
                          aria-hidden="true"
                        />
                        <span>{option.label}</span>
                      </span>
                    </SegmentedControl.Option>
                  ))}
                </SegmentedControl>
              )}
            </PreferenceRow>
            <PreferenceRow
              title={languageLabel}
              htmlFor="settings-interface-language"
              description={t({
                en: 'Language for menus, buttons, and settings.',
                zh: '菜单、按钮和设置使用的语言。',
              })}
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
        title={t(settingFields.onThisDevice.label)}
        description={t({
          en: 'These preferences stay in this browser.',
          zh: '这些偏好只保存在当前浏览器。',
        })}
      >
        <div className={styles.preferenceGroup} data-slot="settings-preference-group">
          <PreferenceRow
            title={replyLabel}
            htmlFor="settings-answer-language"
            description={t({
              en: 'Choose which language answers use when possible.',
              zh: '选择回答优先使用的语言。',
            })}
          >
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
                const value = normalizeReplyLanguage(next);
                setReplyLanguage(value);
                setStorageUnavailable(!writeReplyLanguage(value));
              }}
            />
          </PreferenceRow>
          <PreferenceRow
            title={t(settingFields.showMathFormulas.label)}
            htmlFor="settings-math"
            description={t({
              en: 'Turn this off to read the LaTeX source.',
              zh: '关闭后显示 LaTeX 源码。',
            })}
          >
            <Switch id="settings-math" checked={showMath} onCheckedChange={setShowMath} />
          </PreferenceRow>
          <PreferenceRow
            title={t(settingFields.reduceMotion.label)}
            htmlFor="settings-reduce-motion"
            description={
              motionSuppressed && !reduceMotion
                ? t({
                    en: 'Your device already asks for reduced motion; this switch forces it on other devices too.',
                    zh: '系统已请求减少动效；此开关可在其他设备上也强制启用。',
                  })
                : t({
                    en: 'Reduce interface animation and streaming motion on this device.',
                    zh: '减少此设备上的界面动画和流式动态效果。',
                  })
            }
          >
            <Switch
              id="settings-reduce-motion"
              checked={reduceMotion || motionSuppressed}
              onCheckedChange={(checked) => {
                setReduceMotion(checked);
                setReducedMotionPreference(checked);
              }}
            />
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
    </div>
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
  const sizeLabel = t(settingFields.textSize.label);
  const widthLabel = t(settingFields.readingWidth.label);
  const canvasLabel = t(settingFields.canvasColor.label);
  const gridLabel = t(settingFields.showGrid.label);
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
    <div className="flex flex-col" style={{ gap: '1.25rem' }}>
      <figure className={styles.readingPreview} data-grid={showGrid || undefined}>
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
      <SettingsSection title={t(settingFields.readingLayout.label)}>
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
                <HeroButton
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    setBackgroundDark('');
                    setBackgroundLight('');
                  }}
                >
                  {t({ en: 'Reset', zh: '重置' })}
                </HeroButton>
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
    </div>
  );
}
