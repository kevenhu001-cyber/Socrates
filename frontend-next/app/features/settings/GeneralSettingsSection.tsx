import { useEffect, useRef, useState } from 'react';
import { Select, SegmentedControl, Stack, Text, useMantineColorScheme } from '@mantine/core';
import { MessageSquareText } from 'lucide-react';
import { useLanguage, usePreferences } from '../../lib/language';
import { MutationStatus, QueryBoundary, SettingsSectionCard } from './SettingsShared';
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
      <SettingsSectionCard
        title={t({ en: 'Account preferences', zh: '账户偏好' })}
        description={t({
          en: 'Color mode and interface language are saved to your account and applied immediately.',
          zh: '颜色模式和界面语言会保存到账户并立即生效。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading account preferences', zh: '正在加载账户偏好' })}
        >
          {account.data ? (
            <Stack gap="md">
              <div>
                <Text size="sm" fw={600} mb={8}>
                  {t({ en: 'Color mode', zh: '颜色模式' })}
                </Text>
                <SegmentedControl
                  fullWidth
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
                <Text size="xs" c="dimmed" mt={6}>
                  {t({
                    en: 'A choice made in the app shell stays local to this device and takes precedence on load.',
                    zh: '在应用外壳中做出的选择会保存在此设备，并在加载时优先使用。',
                  })}
                </Text>
              </div>

              <div>
                <Text size="sm" fw={600} mb={8}>
                  {t({ en: 'Interface language', zh: '界面语言' })}
                </Text>
                <SegmentedControl
                  fullWidth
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
                <Text size="xs" c="dimmed" mt={6}>
                  {t({
                    en: 'Applies to the interface now and is saved to your account.',
                    zh: '立即应用到界面，并保存到账户。',
                  })}
                </Text>
              </div>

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
      </SettingsSectionCard>

      <SettingsSectionCard
        title={t({ en: 'On this device', zh: '此设备' })}
        description={t({
          en: 'These preferences stay in this browser and do not change other devices.',
          zh: '这些偏好保存在当前浏览器，不影响其他设备。',
        })}
      >
        <Stack gap="xs">
          <Select
            label={t({ en: 'Answer language', zh: '回答语言' })}
            description={t({
              en: 'Control the language of future assistant replies on this device.',
              zh: '控制此后在这台设备上的助手回答语言。',
            })}
            leftSection={<MessageSquareText size={16} />}
            value={replyLanguage}
            data={[
              { value: 'auto', label: t({ en: 'Match my writing', zh: '跟随输入' }) },
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'English' },
            ]}
            allowDeselect={false}
            onChange={changeReplyLanguage}
          />
          {deviceNotice ? (
            <Text size="xs" c="orange">
              {deviceNotice}
            </Text>
          ) : null}
        </Stack>
      </SettingsSectionCard>
    </Stack>
  );
}
