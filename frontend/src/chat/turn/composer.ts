import { shellHost } from '../../ui/shellHosts.ts';
import { cancelActiveTurn } from './cancelActiveTurn.ts';

export interface ComposerSendOptions {
  blurAfterSend?: boolean;
}

interface ComposerTurnWindow extends Window {
  submitChatMessage?: (
    textOverride?: string | null,
    options?: ComposerSendOptions,
  ) => void | Promise<unknown>;
}

function legacyTurnActions(): ComposerTurnWindow {
  return window as ComposerTurnWindow;
}

/** React renders the primary button; this typed command owns its send/stop transition. */
export function setChatStopState(active: boolean): void {
  const button = shellHost('composerPrimaryBtn') as HTMLButtonElement | null;
  if (!button) return;
  if (active) {
    button.classList.add('chat-stop');
    button.dataset.stop = '1';
  } else {
    button.classList.remove('chat-stop');
    button.dataset.stop = '0';
  }
  /* The primary is disabled while there is nothing to send, but a live turn
     owns the button as Stop, so force it clickable before React's streaming
     snapshot commits. On the way back React owns `disabled` again (including
     the empty-draft voice disc, which the old `.active`-only write disabled
     after every finished turn). */
  if (active) button.disabled = false;
}

export function handleSendClick(): void {
  const button = shellHost('composerPrimaryBtn');
  if (button?.dataset.stop === '1') {
    stopChatResponse();
    return;
  }
  legacyTurnActions().submitChatMessage?.(null, { blurAfterSend: true });
}

export function stopChatResponse(): void {
  cancelActiveTurn('user-stop');
}
