import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { useNavigationStore } from '../../sidebar/navigation.store';
import { WebUiTheme } from '../rn/WebUiTheme';
import { useSettingsSnapshot, installSettingsBridge } from './settings.bridge';
import { closeSettings } from './settings.service';
import { SettingsMobileBack, SettingsNavigation } from './SettingsPageChrome';
import { AccountPageHeader } from './AccountPageHeader';
import { SettingsPanes } from './SettingsPanes';
import { getSettingsNavigation } from './settingsNavigation';
import type { SettingsSection } from './settings.types';
import { useSettingsPreferences } from './useSettingsPreferences';

const MOBILE_SETTINGS_QUERY = '(max-width: 768px)';
const settings = installSettingsBridge();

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
  const { section, query, mobileDetail, externalApiOn } = useSettingsSnapshot();
  const mobile = useSyncExternalStore(subscribeMobileLayout, isMobileLayout);
  const preferences = useSettingsPreferences();
  const navigation = getSettingsNavigation(preferences.label, section, query);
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
      const current = settings.getSnapshot();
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
      (category ?? shellHost('settingsSearchInput'))?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (!active) return;
    indexScroll.current = 0;
    if (categoryList.current) categoryList.current.scrollTop = 0;
    const mobileBack = isMobileLayout() ? shellHost('settingsMobileBack') : null;
    (mobileBack?.getClientRects().length ? mobileBack : shellHost('settingsTitle'))?.focus({
      preventScroll: true,
    });
  }, [active]);

  const selectSection = (next: SettingsSection) => {
    if (mobile) {
      indexScroll.current = categoryList.current?.scrollTop ?? 0;
    }
    settings.publish({ section: next, mobileDetail: true });
    if (mobile) scheduleMobileFocus(true, next);
  };

  const backToIndex = () => {
    settings.publish({ mobileDetail: false });
    scheduleMobileFocus(false, section);
  };

  const changeQuery = (next: string) => {
    if (mobile && categoryList.current) categoryList.current.scrollTop = 0;
    settings.publish({
      query: next,
      section: mobile && !mobileDetail ? section : navigation.sectionForQuery(next),
    });
  };

  const mobileIndex = mobile && !mobileDetail;
  const mobileSectionTitle = getSettingsNavigation(preferences.label, section, '').categories.find(
    (category) => category.key === section,
  )?.name;
  const saveError = preferences.saveError ? (
    <p className="settings-save-error" role="status">
      {preferences.saveError}
    </p>
  ) : null;

  return (
    <WebUiTheme>
      <div className="settings-page account-page-content" data-mobile-index={String(!mobileDetail)}>
        <AccountPageHeader
          titleId="settingsTitle"
          title={
            mobile && mobileDetail
              ? (mobileSectionTitle ?? preferences.label('设置', 'Settings'))
              : preferences.label('设置', 'Settings')
          }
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
            section={section}
            mobile={mobile}
            categoryListRef={categoryList}
            savePreference={preferences.savePreference}
            onQueryChange={changeQuery}
            onSectionChange={selectSection}
          />
          <div
            className="settings-body"
            ref={body}
            role="region"
            aria-label={preferences.label('设置内容', 'Settings content')}
          >
            <SettingsPanes
              open={active}
              section={section}
              hideAll={navigation.hasNoSearchResults}
              language={preferences.language}
              externalApiOn={externalApiOn}
              label={preferences.label}
              savePreference={preferences.savePreference}
              reportSaveError={preferences.reportSaveError}
              onLanguageChange={preferences.changeLanguage}
            />
            {!mobileIndex ? saveError : null}
          </div>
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
