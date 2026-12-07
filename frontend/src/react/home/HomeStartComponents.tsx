import { useSyncExternalStore } from 'react';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import { i18n } from '../../ui/legacyI18n';
import { getGreeting, subscribeGreeting } from '../../state/greetingState';

/**
 * The landing hero: one short line above the composer.
 *
 * Both viewports draw the same rotating line from the same pool
 * (`app/lifecycle/greeting.ts`). The phone used to substitute a fixed
 * `home.mobilePrompt` string (now removed), so the one surface where the
 * reference prefers a calm, varying invitation was pinned to a single sentence
 * while the desktop rotated — `greeting.chat.<n>` was never consulted on
 * phones at all. The phone now renders the greeting every other viewport
 * renders; only the type step changes (`polish/home.css`,
 * `--ui-mobile-font-greeting`), which is the actual viewport difference the
 * reference draws.
 *
 * The store can be empty before the first `renderGreeting()` pass (boot,
 * sign-in, language switch). The fallback is the locale's own `greeting.chat`
 * line rather than a second hard-coded string, so a cold render and a warm one
 * read the same.
 */
export function HomeHeroRoot() {
  useLocaleRefresh();
  const greeting = useSyncExternalStore(subscribeGreeting, getGreeting);
  const compact = useMobileViewport();
  const line = greeting || i18n('greeting.chat', 'Ready when you are');

  return (
    <h1 id="topicTitle" className={compact ? 'topic-title mobile-home-greeting' : 'topic-title'}>
      {line}
    </h1>
  );
}
