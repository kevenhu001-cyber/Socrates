import { useRef, useState } from 'react';
import { getLegacyActionsOrNull } from '../legacy/gateway';

export type MessageFeedbackRating = 'up' | 'down' | 'none';

/** Both toolbar presentations share the row's last acknowledged rating.
 * Serialize mutations rather than letting a late response undo a later vote. */
export function useMessageFeedback(messageId: string) {
  const inFlight = useRef(false);
  const [accepted, setAccepted] = useState<{ id: string; value: MessageFeedbackRating }>();
  const [pending, setPending] = useState(false);
  const rating = accepted?.id === messageId ? accepted.value : 'none';

  const vote = async (input: 'up' | 'down') => {
    const actions = getLegacyActionsOrNull();
    if (!messageId || !actions || inFlight.current) return;
    const next = rating === input ? 'none' : input;
    inFlight.current = true;
    setPending(true);
    try {
      if (await actions.messages.sendFeedback(messageId, next)) {
        setAccepted({ id: messageId, value: next });
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  return { rating, pending, vote };
}
