import { useEffect, useState } from 'react';
import { LOADING_FEEDBACK_DELAY_MS } from '../../../ui/motion/index';

export function useLoadingFeedbackDelay(active = true): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setVisible(true), LOADING_FEEDBACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [active]);
  return visible;
}
