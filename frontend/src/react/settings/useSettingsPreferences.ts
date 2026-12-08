import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { getCurrentUser, getLegacyActions } from '../legacy/gateway.ts';
import { apiFetch } from '../../util/api/index.ts';
import { getLocaleSnapshot, subscribeLocale } from '../../i18n/localeRevision';
import { setThemePreference } from '../../displayPrefs.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';
import type { SaveSettingsPreference, SettingsLabel } from './settings.types';
import { publishSettingsSave, useSettingsSaveStore } from './settings.store';
import { createPreferenceWriter, type PreferenceAccount } from './settingsPreferenceWriter';
import { sidebarUserState } from '../../state/sidebarUserState.ts';

const getAccount = () => getCurrentUser<PreferenceAccount>();
const writer = createPreferenceWriter(
  getAccount,
  (path, body, signal) => apiFetch<PreferenceAccount>(path, { method: 'PATCH', body, signal }),
  (status, retry) => {
    const message =
      status !== 'error'
        ? ''
        : getLocaleSnapshot().lang === 'zh'
          ? '部分设置尚未同步到账号。'
          : 'Some settings haven’t synced to your account.';
    publishSettingsSave({
      status,
      message,
      retry: retry ?? null,
      savedAt: status === 'saved' ? Date.now() : null,
    });
  },
);

type SettingsAccountPreferences = Record<string, unknown>;

function readAccountPreferences(): SettingsAccountPreferences {
  const preferences = getCurrentUser<{ preferences?: unknown }>()?.preferences;
  return preferences && typeof preferences === 'object' && !Array.isArray(preferences)
    ? (preferences as SettingsAccountPreferences)
    : {};
}

function hasLocalValue(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function hasExplicitLanguageChoice(): boolean {
  try {
    return localStorage.getItem('socrates-lang-user-choice') === '1';
  } catch {
    return false;
  }
}

export function useSettingsPreferences() {
  const { lang: language } = useSyncExternalStore(subscribeLocale, getLocaleSnapshot);
  const account = useSyncExternalStore(sidebarUserState.subscribe, getAccount);
  const accountError = useSettingsSaveStore((state) => state.message);
  const [otherError, setOtherError] = useState<{
    account: PreferenceAccount | null;
    message: string;
  } | null>(null);
  const label = useCallback<SettingsLabel>((zh, en) => (language === 'zh' ? zh : en), [language]);

  useEffect(() => {
    writer.syncAccount();
  }, [account]);

  useEffect(() => {
    const preferences = readAccountPreferences();
    if (
      !hasLocalValue('socrates-theme') &&
      (preferences.theme === 'system' ||
        preferences.theme === 'light' ||
        preferences.theme === 'dark')
    ) {
      setThemePreference(preferences.theme);
    }
    if (
      !hasExplicitLanguageChoice() &&
      (preferences.language === 'zh' || preferences.language === 'en')
    ) {
      getLegacyActions().profile.setLang(preferences.language);
    }
  }, []);

  const savePreference = useCallback<SaveSettingsPreference>(
    (patch) => writer.save(account, patch),
    [account],
  );

  const changeLanguage = useCallback(
    (nextLanguage: string) => {
      if (nextLanguage !== 'zh' && nextLanguage !== 'en') return;
      try {
        localStorage.setItem('socrates-lang-user-choice', '1');
      } catch (error) {
        reportEmptyCatch(
          error,
          'empty catch: react/settings/useSettingsPreferences.ts:language-choice',
          'expected',
        );
      }
      getLegacyActions().profile.setLang(nextLanguage);
      void savePreference({ language: nextLanguage });
    },
    [savePreference],
  );

  const reportSaveError = useCallback(
    (message: string) => {
      if (account === getAccount()) setOtherError({ account, message });
    },
    [account],
  );

  return {
    language,
    label,
    saveError: accountError || (otherError?.account === account ? otherError.message : ''),
    savePreference,
    changeLanguage,
    reportSaveError,
  };
}
