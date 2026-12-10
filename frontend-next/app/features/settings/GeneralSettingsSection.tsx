import { useEffect, useState } from 'react';
import { Select, SegmentedControl, Stack, Switch, Text } from '@mantine/core';
import { useAppearance, useDisplayPrefs } from '../../lib/display';
import { useLanguage, usePreferences } from '../../lib/language';
import { MutationStatus, PreferenceRow, QueryBoundary, SettingsSection } from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import { readDeviceSetting, writeDeviceSetting } from './settings.utils';
import type { AccountTheme } from './settings.types';
import styles from './settings.module.css';

const REPLY_LANGUAGE_KEY = 'socrates-reply-language';

type ReplyLanguage = 'auto' | 'zh' | 'en';

function normalizeReplyLanguage(value: string): ReplyLanguage {
  return value === 'zh' || value === 'en' ? value : 'auto';
}

function hasLocalLanguageChoice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('socrates-web-preferences') !== null;
  } catch {
    /* empty-catch: intentional — unavailable storage means no local choice is visible. */
    return false;
  }
}

export function GeneralSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const patchPreferences = usePatchPreferencesMutation();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);
  const { colorScheme, changeColorScheme, themeStyle, setThemeStyle } = useAppearance();
  const showMath = useDisplayPrefs((state) => state.showMath);
  const setShowMath = useDisplayPrefs((state) => state.setShowMath);
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(() =>
    normalizeReplyLanguage(readDeviceSetting(REPLY_LANGUAGE_KEY, 'auto')),
  );
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!account.data) return;
    const storedLanguage = account.data.user.preferences.language;
    if (storedLanguage !== 'zh' && storedLanguage !== 'en') return;
    if (hasLocalLanguageChoice()) return;
    setLanguage(storedLanguage);
  }, [account.data, setLanguage]);

  const changeReplyLanguage = (value: string | null) => {
    const next = normalizeReplyLanguage(value ?? 'auto');
    setReplyLanguage(next);
    const stored = writeDeviceSetting(REPLY_LANGUAGE_KEY, next);
    setDeviceNotice(
      stored
        ? null
        : t({
            en: 'Saved for this page only; browser storage is unavailable.',
            zh: '仅对当前页面生效，浏览器存储不可用。',
          }),
    );
  };

  return (
    <Stack gap="md">
      <SettingsSection
        title={t({ en: 'Interface preferences', zh: '界面偏好' })}
        description={t({
          en: 'Color mode and interface language follow your account.',
          zh: '颜色模式和界面语言会同步到你的账户。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading account preferences', zh: '正在加载账户偏好' })}
        >
          {account.data ? (
            <Stack gap={0} className={styles.preferenceGroup}>
              <PreferenceRow title={t({ en: 'Color mode', zh: '颜色模式' })}>
                <SegmentedControl
                  aria-label={t({ en: 'Appearance', zh: '外观' })}
                  value={colorScheme === 'auto' ? 'system' : colorScheme}
                  data={[
                    { value: 'light', label: t({ en: 'Light', zh: '浅色' }) },
                    { value: 'dark', label: t({ en: 'Dark', zh: '深色' }) },
                    { value: 'system', label: t({ en: 'System', zh: '跟随系统' }) },
                  ]}
                  onChange={(value) => {
                    const theme = value as AccountTheme;
                    changeColorScheme(theme === 'system' ? 'auto' : theme);
                    patchPreferences.mutate({ theme });
                  }}
                />
              </PreferenceRow>
              <PreferenceRow title={t({ en: 'Interface language', zh: '界面语言' })}>
                <SegmentedControl
                  aria-label={t({ en: 'Interface language', zh: '界面语言' })}
                  value={language}
                  data={[
                    { value: 'en', label: 'English' },
                    { value: 'zh', label: '中文' },
                  ]}
                  onChange={(value) => {
                    const next = value === 'zh' ? 'zh' : 'en';
                    setLanguage(next);
                    patchPreferences.mutate({ language: next });
                  }}
                />
              </PreferenceRow>
              <MutationStatus
                isPending={patchPreferences.isPending}
                isError={patchPreferences.isError}
                isSuccess={patchPreferences.isSuccess}
                error={patchPreferences.error}
                savedLabel={t({ en: 'Preference saved.', zh: '偏好已保存。' })}
              />
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              {t({ en: 'Sign in to manage account preferences.', zh: '登录后可管理账户偏好。' })}
            </Text>
          )}
        </QueryBoundary>
      </SettingsSection>

      <SettingsSection
        title={t({ en: 'On this device', zh: '此设备' })}
        description={t({
          en: 'These preferences stay in this browser and do not change other devices.',
          zh: '这些偏好保存在当前浏览器，不影响其他设备。',
        })}
      >
        <Stack gap={0} className={styles.preferenceGroup}>
          <PreferenceRow title={t({ en: 'Theme style', zh: '主题风格' })}>
            <Select className={styles.themeStyleSelect} aria-label={t({ en: 'Theme style', zh: '主题风格' })} value={themeStyle} allowDeselect={false}
              data={[
                { value: 'socrates', label: t({ en: 'Modern', zh: '现代' }) },
                { value: 'philosophy', label: t({ en: 'Philosophy', zh: '哲学' }) },
              ]}
              onChange={(value) => setThemeStyle(value === 'philosophy' ? 'philosophy' : 'socrates')} />
          </PreferenceRow>
          <PreferenceRow title={t({ en: 'Answer language', zh: '回答语言' })}>
            <Select
              aria-label={t({ en: 'Answer language', zh: '回答语言' })}
              value={replyLanguage}
              data={[
                { value: 'auto', label: t({ en: 'Match my writing', zh: '跟随输入' }) },
                { value: 'zh', label: '中文' },
                { value: 'en', label: 'English' },
              ]}
              allowDeselect={false}
              onChange={changeReplyLanguage}
            />
          </PreferenceRow>
          <PreferenceRow title={t({ en: 'Show math formulas', zh: '显示数学公式' })}
            description={t({ en: 'Turn this off to read the LaTeX source.', zh: '关闭后显示 LaTeX 源码。' })}>
            <Switch checked={showMath} aria-label={t({ en: 'Show math formulas', zh: '显示数学公式' })}
              onChange={(event) => setShowMath(event.currentTarget.checked)} />
          </PreferenceRow>
          {deviceNotice ? (
            <Text size="xs" c="orange">
              {deviceNotice}
            </Text>
          ) : null}
        </Stack>
      </SettingsSection>
    </Stack>
  );
}


export function DisplaySettingsSection() {
  const t = useLanguage();
  const fontScale = useDisplayPrefs((state) => state.fontScale);
  const setFontScale = useDisplayPrefs((state) => state.setFontScale);
  const contentWidth = useDisplayPrefs((state) => state.contentWidth);
  const setContentWidth = useDisplayPrefs((state) => state.setContentWidth);
  return <SettingsSection title={t({ en: 'Reading preferences', zh: '阅读偏好' })}>
    <Stack gap={0} className={styles.preferenceGroup}>
    <PreferenceRow title={t({ en: 'Text size', zh: '文字大小' })} description={t({
      en: 'Scales interface text on this device.',
      zh: '调整此设备的界面文字大小。',
    })}>
      <SegmentedControl
        aria-label={t({ en: 'Text size', zh: '文字大小' })}
        value={fontScale}
        data={[
          { value: 's', label: t({ en: 'Small', zh: '小' }) },
          { value: 'm', label: t({ en: 'Standard', zh: '标准' }) },
          { value: 'l', label: t({ en: 'Large', zh: '大' }) },
        ]}
        onChange={(value) => setFontScale(value === 's' || value === 'l' ? value : 'm')}
      />
    </PreferenceRow>
    <PreferenceRow title={t({ en: 'Reading width', zh: '阅读宽度' })} description={t({
      en: 'Width of the conversation column.',
      zh: '对话栏的宽度。',
    })}>
      <SegmentedControl
        aria-label={t({ en: 'Reading width', zh: '阅读宽度' })}
        value={contentWidth}
        data={[
          { value: 'narrow', label: t({ en: 'Narrow', zh: '窄' }) },
          { value: 'normal', label: t({ en: 'Standard', zh: '标准' }) },
          { value: 'wide', label: t({ en: 'Wide', zh: '宽' }) },
        ]}
        onChange={(value) =>
          setContentWidth(value === 'narrow' || value === 'wide' ? value : 'normal')}
      />
    </PreferenceRow>
    </Stack>
  </SettingsSection>;
}
