import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getCurrentUser, getLegacyActions } from '../legacy/gateway.ts';
import { apiFetch } from '../../util/api/index.ts';
import { getLocaleSnapshot, subscribeLocale } from '../../i18n/localeRevision';
import { setThemePreference } from '../../displayPrefs.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';
import type {
  SaveSettingsPreference,
  SettingsLabel,
  SettingsPreferencePatch,
} from './settings.types';
import { publishSettingsSave } from './settings.store';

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
  const [saveError, setSaveError] = useState('');
  const label = useCallback<SettingsLabel>((zh, en) => (language === 'zh' ? zh : en), [language]);
  const lastPatch = useRef<SettingsPreferencePatch | null>(null);
  const saveRef = useRef<SaveSettingsPreference | null>(null);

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
    async (patch: SettingsPreferencePatch) => {
      lastPatch.current = patch;
      publishSettingsSave({ status: 'saving', message: '', retry: null });
      try {
        const savesCustomInstructions = Object.prototype.hasOwnProperty.call(
          patch,
          'customInstructions',
        );
        const endpoint = savesCustomInstructions ? '/api/users/me' : '/api/users/me/preferences';
        const body = savesCustomInstructions
          ? { customInstructions: patch.customInstructions }
          : patch;
        const result = await apiFetch<{ preferences?: unknown; customInstructions?: unknown }>(
          endpoint,
          { method: 'PATCH', body },
        );
        const user = getCurrentUser<{ preferences?: unknown; customInstructions?: unknown }>();
        if (user) {
          if (savesCustomInstructions) user.customInstructions = result.customInstructions;
          else user.preferences = result.preferences;
        }
        setSaveError('');
        publishSettingsSave({ status: 'saved', savedAt: Date.now(), message: '', retry: null });
      } catch {
        const message = label(
          '保存失败，已暂存在此设备。',
          'Could not sync; saved on this device.',
        );
        setSaveError(message);
        publishSettingsSave({
          status: 'error',
          message,
          retry: () => {
            const previous = lastPatch.current;
            if (previous) void saveRef.current?.(previous);
          },
        });
      }
    },
    [label],
  );

  saveRef.current = savePreference;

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

  const reportSaveError = useCallback((message: string) => {
    setSaveError(message);
    publishSettingsSave({ status: 'error', message, retry: null });
  }, []);

  return {
    language,
    label,
    saveError,
    savePreference,
    changeLanguage,
    reportSaveError,
  };
}
