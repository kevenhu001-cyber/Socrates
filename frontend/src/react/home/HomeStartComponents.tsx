/**
 * Landing empty state — web adapter for the shared React Native hero module
 * (packages/ui/src/home). The module draws; this file supplies copy (i18n)
 * and the web theme, keeping those host bindings out of the shared module.
 *
 * The landing entries that used to sit under the composer (chat shortcuts,
 * the phone suggestion line and the tutor starter cards) were removed on
 * 2026-11-16: the landing is the greeting plus the composer, nothing else.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAppMode } from '../app-mode/useAppMode';
import { toggleAppMode } from '../../app/lifecycle/mode';
import { openNav } from '../../sidebar/navigation.service';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { WebUiTheme, useLocaleRefresh } from '../rn/WebUiTheme';
import { HomeHero } from '@socrates/ui/home';
import { i18n } from '../../ui/legacyI18n.ts';
import { getGreeting, subscribeGreeting } from '../../state/greetingState';
import { DISPLAY_PREFS_CHANGE_EVENT, getThemeStyle } from '../../displayPrefs.ts';

function t(key: string, fallback: string): string {
  return i18n(key, fallback);
}

const COMPACT_QUERY = '(max-width: 768px)';

function subscribeCompact(listener: () => void): () => void {
  const query = window.matchMedia(COMPACT_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

function compactSnapshot(): boolean {
  return window.matchMedia(COMPACT_QUERY).matches;
}

function useCompactLayout(): boolean {
  return useSyncExternalStore(subscribeCompact, compactSnapshot, () => false);
}

function subscribeThemeStyle(listener: () => void): () => void {
  window.addEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
  return () => window.removeEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
}

export function HomeHeroRoot() {
  useLocaleRefresh();
  const greeting = useSyncExternalStore(subscribeGreeting, getGreeting);
  const compact = useCompactLayout();
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (!compact) return;
    const timer = window.setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => window.clearInterval(timer);
  }, [compact]);
  const themeStyle = useSyncExternalStore(subscribeThemeStyle, getThemeStyle, () => 'socrates');
  if (compact) {
    return (
      <div className="mobile-home-greeting">
        <h1 id="topicTitle">{dayGreeting(hour)}</h1>
        <p>{t('home.help', 'What can I help you with?')}</p>
      </div>
    );
  }
  return (
    <WebUiTheme>
      <HomeHero
        titleId="topicTitle"
        /* The philosophy theme is a display-face theme; the shared hero takes
           the family from the host because its span owns the inline font. */
        titleFontFamily={themeStyle === 'philosophy' ? 'var(--font-display)' : undefined}
        title={greeting || t('greeting.chat', 'Ready when you are')}
      />
    </WebUiTheme>
  );
}

function dayGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return t('home.morning', 'Good morning');
  if (hour >= 12 && hour < 18) return t('home.afternoon', 'Good afternoon');
  return t('home.evening', 'Good evening');
}

export function MobileHomeNav() {
  useLocaleRefresh();
  const mode = useAppMode();
  return (
    <nav className="mobile-home-dock" aria-label={t('home.navigation', 'Home navigation')}>
      <Button type="button" variant="ghost" className="mobile-home-dock-action"
        aria-label={t('tutor.modeChat', 'Chat')} aria-pressed={mode === 'chat'}
        onClick={() => void toggleAppMode('chat')}>
        <Icon name="home" size={24} />
      </Button>
      <Button type="button" variant="ghost" className="mobile-home-dock-action"
        aria-label={t('tutor.modeTutor', 'Tutor')} aria-pressed={mode === 'tutor'}
        onClick={() => void toggleAppMode('tutor')}>
        <Icon name="bulb" size={24} />
      </Button>
      <Button type="button" variant="ghost" className="mobile-home-dock-action"
        aria-label={t('sidebar.nav.plugins', 'Plugins')} onClick={() => openNav('plugins')}>
        <Icon name="appsGrid" size={24} />
      </Button>
    </nav>
  );
}
