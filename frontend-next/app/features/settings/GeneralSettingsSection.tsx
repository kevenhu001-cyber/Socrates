import { useEffect, useRef, useState } from 'react';
import { Select, SegmentedControl, Stack, Text, useMantineColorScheme } from '@mantine/core';
import { useDisplayPrefs } from '../../lib/display';
import { useLanguage, usePreferences } from '../../lib/language';
import { MutationStatus, PreferenceRow, QueryBoundary, SettingsSection } from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import { normalizeTheme, readDeviceSetting, writeDeviceSetting } from './settings.utils';
import type { AccountTheme } from './settings.types';

const REPLY_LANGUAGE_KEY = 'socrates-reply-language';

type ReplyLanguage = 'auto' | 'zh' | 'en';

function normalizeReplyLanguage(value: string): ReplyLanguage {
  return value === 'zh' || value === 'en' ? value : 'auto';
}

/** Match the legacy rule: an explicit choice on this device wins over the
 * account value, so opening Settings never overrides the shell's choice. */
function hasLocalColorSchemeChoice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('mantine-color-scheme-value') !== null;
  } catch {
    /* empty-catch: intentional — unavailable storage means no local choice is visible. */
    return false;
  }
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
  const { setColorScheme } = useMantineColorScheme();
  const appliedTheme = useRef(false);
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguage>(() =>
    normalizeReplyLanguage(readDeviceSetting(REPLY_LANGUAGE_KEY, 'auto')),
  );
  const fontScale = useDisplayPrefs((state) => state.fontScale);
  const setFontScale = useDisplayPrefs((state) => state.setFontScale);
  const contentWidth = useDisplayPrefs((state) => state.contentWidth);
  const setContentWidth = useDisplayPrefs((state) => state.setContentWidth);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!account.data || appliedTheme.current) return;
    appliedTheme.current = true;
    const storedTheme = account.data.user.preferences.theme;
    if (storedTheme !== 'system' && storedTheme !== 'light' && storedTheme !== 'dark') return;
    if (hasLocalColorSchemeChoice()) return;
    const theme = normalizeTheme(storedTheme);
    setColorScheme(theme === 'system' ? 'auto' : theme);
  }, [account.data, setColorScheme]);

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
        title={t({ en: 'Account preferences', zh: '账户偏好' })}
        description={t({
          en: 'Changes sync to your account.',
          zh: '更改将同步到你的账户。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading account preferences', zh: '正在加载账户偏好' })}
        >
          {account.data ? (
            <Stack gap={0}>
              <PreferenceRow title={t({ en: 'Appearance', zh: '外观' })} description={t({
                en: 'A local appearance choice takes priority on this device.',
                zh: '本机单独设置的外观优先。',
              })}>
                <SegmentedControl
                  aria-label={t({ en: 'Appearance', zh: '外观' })}
                  value={normalizeTheme(account.data.user.preferences.theme)}
                  data={[
                    { value: 'system', label: t({ en: 'System', zh: '跟随系统' }) },
                    { value: 'light', label: t({ en: 'Light', zh: '浅色' }) },
                    { value: 'dark', label: t({ en: 'Dark', zh: '深色' }) },
                  ]}
                  onChange={(value) => {
                    const theme = value as AccountTheme;
                    setColorScheme(theme === 'system' ? 'auto' : theme);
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
        <Stack gap="xs">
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
