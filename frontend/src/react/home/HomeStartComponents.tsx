import { useSyncExternalStore } from 'react';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import { i18n } from '../../ui/legacyI18n';
import { getGreeting, subscribeGreeting } from '../../state/greetingState';

export function HomeHeroRoot() {
  useLocaleRefresh();
  const greeting = useSyncExternalStore(subscribeGreeting, getGreeting);
  const compact = useMobileViewport();

  return (
    <h1 id="topicTitle" className={compact ? 'topic-title mobile-home-greeting' : 'topic-title'}>
      {compact
        ? i18n('home.mobilePrompt', 'What’s on your mind today?')
        : greeting || i18n('greeting.chat', 'Ready when you are')}
    </h1>
  );
}
