import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { useNavigationStore } from '../../sidebar/navigation.store';
import { WebUiTheme } from '../rn/WebUiTheme';
import {
  getSettingsNavigationState,
  updateSettingsNavigation,
  useSettingsNavigationStore,
} from './settingsNavigation.store';
import { closeSettings } from './settings.service';
import { SettingsMobileBack, SettingsNavigation } from './SettingsPageChrome';
import { AccountPageHeader } from './AccountPageHeader';
import { SettingsPanes } from './SettingsPanes';
import { getSettingsNavigation } from './settingsNavigation';
import type { SettingsSection } from './settings.types';
import { useSettingsPreferences } from './useSettingsPreferences';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';

import { useProviderConfigStore } from '../../config/providerConfig.store';
import {
  searchProviderSettings,
  type ProviderSearchRequest,
  type ProviderSearchTarget,
} from './settingsProviderSearch';

const MOBILE_SETTINGS_QUERY = '(max-width: 768px)';

function subscribeMobileLayout(onChange: () => void) {
  const media = window.matchMedia(MOBILE_SETTINGS_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function isMobileLayout() {
  return window.matchMedia(MOBILE_SETTINGS_QUERY).matches;
}

function SettingsPage() {
  const active = useNavigationStore((state) => state.activeDestination === 'settings');
  const { section, query, mobileDetail } = useSettingsNavigationStore();
  const mobile = useSyncExternalStore(subscribeMobileLayout, isMobileLayout);
  const preferences = useSettingsPreferences();
  const theme = useSettingsPreferencesStore((state) => state.theme);
  const navigation = getSettingsNavigation(preferences.label, section, query);
  const providers = useProviderConfigStore((state) => state.providers);
  const providerResults = searchProviderSettings(query, providers, preferences.label);
  const [providerRequest, setProviderRequest] = useState<ProviderSearchRequest | null>(null);
  const resultOpener = useRef<HTMLButtonElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const categoryList = useRef<HTMLDivElement>(null);
  const indexScroll = useRef(0);
  const focusFrame = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (active && body.current) body.current.scrollTop = 0;
  }, [active, section, mobileDetail]);

  useEffect(
    () => () => {
      if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    },
    [active, mobile],
  );

  const scheduleMobileFocus = (detail: boolean, targetSection: SettingsSection) => {
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    focusFrame.current = window.requestAnimationFrame(() => {
      focusFrame.current = null;
      const current = getSettingsNavigationState();
      if (
        useNavigationStore.getState().activeDestination !== 'settings' ||
        !isMobileLayout() ||
        current.mobileDetail !== detail ||
        current.section !== targetSection
      )
        return;
      if (detail) {
        shellHost('settingsMobileBack')?.focus({ preventScroll: true });
        return;
      }
      const list = categoryList.current;
      if (!list) return;
      list.scrollTop = indexScroll.current;
      const category = list.querySelector<HTMLElement>(`[data-section="${targetSection}"]`);
      (resultOpener.current?.isConnected
        ? resultOpener.current
        : (category ?? shellHost('settingsSearchInput'))
      )?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (!active) {
      setProviderRequest(null);
      resultOpener.current = null;
      return;
    }
    indexScroll.current = 0;
    if (categoryList.current) categoryList.current.scrollTop = 0;
    const mobileBack = isMobileLayout() ? shellHost('settingsMobileBack') : null;
    (mobileBack?.getClientRects().length ? mobileBack : shellHost('settingsTitle'))?.focus({
      preventScroll: true,
    });
  }, [active]);

  const selectSection = (next: SettingsSection) => {
    resultOpener.current = null;
    setProviderRequest(null);
    if (mobile) {
      indexScroll.current = categoryList.current?.scrollTop ?? 0;
    }
    updateSettingsNavigation({ section: next, mobileDetail: true });
    if (mobile) scheduleMobileFocus(true, next);
  };

  const selectProviderResult = (target: ProviderSearchTarget, opener: HTMLButtonElement) => {
    indexScroll.current = categoryList.current?.scrollTop ?? 0;
    resultOpener.current = opener;
    setProviderRequest({ target });
    updateSettingsNavigation({ section: 'models', mobileDetail: true });
  };

  const backToIndex = () => {
    setProviderRequest(null);
    updateSettingsNavigation({ mobileDetail: false });
    scheduleMobileFocus(false, section);
  };

  const changeTheme = (next: string) => {
    settingsPreferenceActions.setTheme(next);
    void preferences.savePreference({ theme: next });
  };

  const changeQuery = (next: string) => {
    resultOpener.current = null;
    setProviderRequest(null);
    if (mobile && categoryList.current) categoryList.current.scrollTop = 0;
    // A provider-only query can preview the Models pane on desktop, without
    // opening a catalogue, creating a draft, or moving focus away from search.
    const matches = getSettingsNavigation(preferences.label, section, next);
    const nextSection =
      matches.hasNoSearchResults &&
      searchProviderSettings(next, providers, preferences.label).length
        ? 'models'
        : matches.sectionForQuery(next);
    updateSettingsNavigation({
      query: next,
      section: mobile && !mobileDetail ? section : nextSection,
    });
  };

  const mobileIndex = mobile && !mobileDetail;
  const sectionTitle = getSettingsNavigation(preferences.label, section, '').categories.find(
    (category) => category.key === section,
  )?.name;
  const settingsTitle = preferences.label('设置', 'Settings');
  let headerTitle = settingsTitle;
  if (!mobile) headerTitle = sectionTitle ?? settingsTitle;
  else if (mobileDetail && sectionTitle) headerTitle = sectionTitle;
  const saveError = preferences.saveError ? (
    <output className="settings-save-error">{preferences.saveError}</output>
  ) : null;

  return (
    <WebUiTheme>
      <div className="settings-page account-page-content" data-mobile-index={String(!mobileDetail)}>
        <AccountPageHeader
          titleId="settingsTitle"
          title={headerTitle}
          backLabel={
            mobile
              ? preferences.label('返回', 'Back')
              : preferences.label('关闭设置', 'Close settings')
          }
          backId="settingsCloseBtn"
          backIcon={mobile ? 'chevronLeft' : 'close'}
          onBack={closeSettings}
        >
          {mobile && mobileDetail ? (
            <SettingsMobileBack label={preferences.label} onBack={backToIndex} />
          ) : null}
        </AccountPageHeader>
        <div className="settings-shell">
          <SettingsNavigation
            categories={navigation.categories}
            label={preferences.label}
            query={query}
            providerResults={providerResults}
            onProviderResult={selectProviderResult}
            section={section}
            mobile={mobile}
            theme={theme}
            onThemeChange={changeTheme}
            categoryListRef={categoryList}
            onQueryChange={changeQuery}
            onSectionChange={selectSection}
          />
          <section
            className="settings-body"
            ref={body}
            aria-label={preferences.label('设置内容', 'Settings content')}
          >
            <SettingsPanes
              open={active}
              section={section}
              hideAll={navigation.hasNoSearchResults && !providerResults.length}
              providerRequest={
                active && section === 'models' && !mobileIndex ? providerRequest : null
              }
              language={preferences.language}
              label={preferences.label}
              savePreference={preferences.savePreference}
              reportSaveError={preferences.reportSaveError}
              onLanguageChange={preferences.changeLanguage}
            />
            {/* General and Display state the save outcome in their pane header;
                the other panes still report it beside the body. */}
            {!mobileIndex && section !== 'general' && section !== 'display' ? saveError : null}
          </section>
        </div>
        {mobileIndex ? saveError : null}
      </div>
    </WebUiTheme>
  );
}

export function mountSettingsPage(): void {
  const host = shellHost('settingsPage');
  if (host) mountOwnedRoot(host, 'settings-page', <SettingsPage />);
}
