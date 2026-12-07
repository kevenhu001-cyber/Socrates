import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { Popover } from '@openai/apps-sdk-ui/components/Popover';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { i18n } from '../../ui/legacyI18n.ts';
import { openSettings } from '../settings/settings.service.ts';
import { preloadSettingsPage } from '../settings/settings.preload.ts';
import { useCallback, useEffect, useState } from 'react';
import {
  DISPLAY_PREFS_CHANGE_EVENT,
  DISPLAY_PREFS_TOGGLE_EVENT,
  getThemePreference,
  getThemeStyle,
  setThemePreference,
  setThemeStyle,
  toggleTheme,
} from '../../displayPrefs.ts';

function t(key: string, fallback: string): string {
  return i18n(key, fallback);
}

function ThemeToggleIcon() {
  return (
    <>
      <Icon name="sun" className="theme-sun" />
      <Icon name="moon" className="theme-moon" />
    </>
  );
}

const THEME_OPTIONS = [
  { value: 'system', key: 'display.themeSystem', fallback: 'System' },
  { value: 'light', key: 'display.themeLight', fallback: 'Light' },
  { value: 'dark', key: 'display.themeDark', fallback: 'Dark' },
] as const;

const STYLE_OPTIONS = [
  { value: 'socrates', key: 'display.styleModern', fallback: 'Modern' },
  { value: 'philosophy', key: 'display.stylePhilosophy', fallback: 'Philosophy' },
] as const;

function DisplaySegments<T extends string>({
  kind,
  labelKey,
  fallback,
  options,
  value,
  onChange,
}: {
  kind: 'theme' | 'style';
  labelKey: string;
  fallback: string;
  options: ReadonlyArray<{ value: T; key: string; fallback: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  const id = kind === 'theme' ? 'displayThemeSegs' : 'displayThemeStyleSegs';
  const label = t(labelKey, fallback);
  return (
    <div className="display-prefs-row">
      <span className="display-prefs-label" data-i18n-key={labelKey}>
        {label}
      </span>
      <SegmentedControl
        {...{ id, role: 'radiogroup' }}
        className="display-prefs-control"
        data-slot="toggle-group"
        data-i18n-aria={labelKey}
        aria-label={label}
        size="sm"
        block
        pill
        value={value}
        onChange={onChange}
      >
        {options.map((option) => (
          <SegmentedControl.Option
            key={option.value}
            value={option.value}
            data-slot="toggle-group-item"
            data-theme-option={kind === 'theme' ? option.value : undefined}
            data-theme-style-option={kind === 'style' ? option.value : undefined}
          >
            <span data-i18n-key={option.key}>{t(option.key, option.fallback)}</span>
          </SegmentedControl.Option>
        ))}
      </SegmentedControl>
    </div>
  );
}

function labelDisplayDialog(node: HTMLDivElement | null) {
  // v0.2.2 does not forward aria-* to its underlying Radix dialog.
  // Name that existing surface by its visible trigger; do not nest dialogs.
  node?.closest('[role="dialog"]')?.setAttribute('aria-labelledby', 'displayPrefsBtn');
}

function DisplayPreferences({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useState(() => getThemePreference());
  const [themeStyle, setThemeStyleValue] = useState(() => getThemeStyle());

  const refresh = useCallback(() => {
    setTheme(getThemePreference());
    setThemeStyleValue(getThemeStyle());
  }, []);

  useEffect(() => {
    window.addEventListener(DISPLAY_PREFS_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(DISPLAY_PREFS_CHANGE_EVENT, refresh);
  }, [refresh]);

  return (
    <div ref={labelDisplayDialog} className="display-prefs-fields" id="displayPrefsPopover">
      <DisplaySegments
        kind="theme"
        labelKey="display.theme"
        fallback="Theme"
        options={THEME_OPTIONS}
        value={theme}
        onChange={setThemePreference}
      />
      <DisplaySegments
        kind="style"
        labelKey="display.themeStyle"
        fallback="Theme style"
        options={STYLE_OPTIONS}
        value={themeStyle}
        onChange={setThemeStyle}
      />
      <Button
        variant="ghost"
        type="button"
        className="display-prefs-all"
        data-i18n-key="display.allSettings"
        onClick={() => {
          onClose();
          void openSettings({ section: 'display' });
        }}
      >
        {t('display.allSettings', 'All display settings')}
      </Button>
    </div>
  );
}

export function SidebarFooterActions() {
  const [displayPrefsOpen, setDisplayPrefsOpen] = useState(false);
  const closeDisplayPrefs = useCallback(() => setDisplayPrefsOpen(false), []);

  useEffect(() => {
    const toggle = () => setDisplayPrefsOpen((open) => !open);
    document.addEventListener(DISPLAY_PREFS_TOGGLE_EVENT, toggle);
    return () => document.removeEventListener(DISPLAY_PREFS_TOGGLE_EVENT, toggle);
  }, []);

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        className="theme-toggle"
        id="themeToggle"
        title={t('display.themeToggle', 'Toggle theme')}
        aria-label={t('display.themeToggle', 'Toggle theme')}
        data-i18n-title="display.themeToggle"
        data-i18n-aria="display.themeToggle"
        onClick={() => {
          toggleTheme();
          closeDisplayPrefs();
        }}
      >
        <ThemeToggleIcon />
      </Button>
      <Popover open={displayPrefsOpen} onOpenChange={setDisplayPrefsOpen}>
        <Popover.Trigger>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            id="displayPrefsBtn"
            title={t('chrome.displaySettings', 'Display settings')}
            aria-label={t('chrome.displaySettings', 'Display settings')}
            data-i18n-title="chrome.displaySettings"
            data-i18n-aria="chrome.displaySettings"
          >
            <Icon name="sliders" />
          </Button>
        </Popover.Trigger>
        <Popover.Content
          className="sdk-display-prefs-popover"
          minWidth={240}
          maxWidth={280}
          side="top"
          sideOffset={8}
          align="end"
          alignOffset={0}
        >
          <DisplayPreferences onClose={closeDisplayPrefs} />
        </Popover.Content>
      </Popover>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        id="apiSettingsBtn"
        title={t('chrome.apiSettings', 'API Settings')}
        aria-label={t('chrome.apiSettings', 'API Settings')}
        data-i18n-title="chrome.apiSettings"
        data-i18n-aria="chrome.apiSettings"
        onPointerEnter={preloadSettingsPage}
        onPointerDown={preloadSettingsPage}
        onFocus={preloadSettingsPage}
        onClick={() => {
          void openSettings();
        }}
      >
        <Icon name="gear" />
      </Button>
    </>
  );
}
