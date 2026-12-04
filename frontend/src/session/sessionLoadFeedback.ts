import { create } from 'zustand';
import { LOADING_FEEDBACK_DELAY_MS } from '../ui/motion/index';

export const useSessionLoadFeedback = create<{ visible: boolean }>(() => ({ visible: false }));

let active: symbol | null = null;

/** Each loading request owns its timer and completion. An obsolete request
 * cannot reveal or clear feedback belonging to a newer conversation. */
export function showSessionLoadFeedback(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const owner = Symbol();
  active = owner;
  const timer = setTimeout(() => {
    if (active === owner && !signal.aborted && !useSessionLoadFeedback.getState().visible)
      useSessionLoadFeedback.setState({ visible: true });
  }, LOADING_FEEDBACK_DELAY_MS);
  const finish = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', finish);
    if (active !== owner) return;
    active = null;
    // Abort and replacement can happen in one click task. Keep a painted
    // skeleton through that handoff instead of flashing the old transcript.
    const clear = () => {
      if (active === null && useSessionLoadFeedback.getState().visible)
        useSessionLoadFeedback.setState({ visible: false });
    };
    if (signal.aborted) setTimeout(clear, 0);
    else clear();
  };
  signal.addEventListener('abort', finish, { once: true });
  return finish;
}
