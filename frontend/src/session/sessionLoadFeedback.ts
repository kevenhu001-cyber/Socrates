import { create } from 'zustand';
import { LOADING_FEEDBACK_DELAY_MS } from '../ui/motion/index';

export const useSessionLoadFeedback = create<{ visible: boolean }>(() => ({ visible: false }));

export function showSessionLoadFeedback(signal: AbortSignal): () => void {
  const timer = setTimeout(() => {
    useSessionLoadFeedback.setState({ visible: true });
  }, LOADING_FEEDBACK_DELAY_MS);
  const finish = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', finish);
    useSessionLoadFeedback.setState({ visible: false });
  };
  signal.addEventListener('abort', finish, { once: true });
  return () => {
    if (!signal.aborted) finish();
  };
}
