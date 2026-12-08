import { useLocaleRefresh } from '../rn/WebUiTheme';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import { i18n } from '../../ui/legacyI18n';
import { getLegacyActions } from '../legacy/gateway.ts';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';

/**
 * Welcome starting points.
 *
 * LobeHub's empty conversation opens with a short row of prompts you can send
 * with one tap; the Socrates landing page was a lone greeting above the
 * composer, which left a first-time reader with nothing to act on. The chips
 * are prompts, not shortcuts: pressing one submits the sentence, so the first
 * turn always starts from something concrete.
 */
const SUGGESTIONS: ReadonlyArray<{
  key: string;
  labelKey: string;
  promptKey: string;
  icon: 'bulb' | 'tasks' | 'checkCircle';
}> = [
  {
    key: 'explain',
    labelKey: 'home.suggest.explain',
    promptKey: 'home.suggest.explainPrompt',
    icon: 'bulb',
  },
  {
    key: 'practice',
    labelKey: 'home.suggest.practice',
    promptKey: 'home.suggest.practicePrompt',
    icon: 'tasks',
  },
  {
    key: 'check',
    labelKey: 'home.suggest.check',
    promptKey: 'home.suggest.checkPrompt',
    icon: 'checkCircle',
  },
];

/** The shell hides the whole landing block once a conversation is active. */
export function HomeSuggestionsRoot() {
  useLocaleRefresh();
  /* Phones take the 44px touch rung; pointer widths keep the compact chip. */
  const compact = useMobileViewport();

  const send = (promptKey: string) => {
    const prompt = i18n(promptKey, '').trim();
    if (!prompt) return;
    void Promise.resolve(getLegacyActions().composer.submitChatMessage(prompt));
  };

  return (
    <>
      {SUGGESTIONS.map(({ key, labelKey, promptKey, icon }) => (
        <Button
          key={key}
          className="home-suggestion"
          variant="outline"
          size={compact ? 'touch' : 'sm'}
          onClick={() => send(promptKey)}
        >
          <Icon name={icon} size={16} aria-hidden="true" />
          <span>{i18n(labelKey, '')}</span>
        </Button>
      ))}
    </>
  );
}
