import { useEffect, useState } from 'react';
import { LOADING_FEEDBACK_DELAY_MS, prefersMinimalSurfaceMotion } from '../../../ui/motion/index';

/** Dispose after the shared 220ms page fade, including hidden hosts that
 * never emit transitionend. A quick reopen cancels disposal. */
const EXIT_FALLBACK_MS = 320;

export function useLoadingFeedbackDelay(active = true, retainForExit = false): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (active) {
      if (visible) return;
      const timer = window.setTimeout(() => setVisible(true), LOADING_FEEDBACK_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    if (!visible) return;
    if (!retainForExit || prefersMinimalSurfaceMotion()) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [active, visible, retainForExit]);
  return (active || retainForExit) && visible;
}
