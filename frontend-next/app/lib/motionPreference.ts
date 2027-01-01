import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState } from 'react';

const motionSuppressedQuery = '(prefers-reduced-motion: reduce), (forced-colors: active)';
const motionPreferenceKey = 'socrates-reduce-motion';
const motionPreferenceEvent = 'socrates-motion-preference';

function readMotionOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(motionPreferenceKey) === 'true';
  } catch {
    /* empty-catch: intentional — storage disabled means the OS setting applies. */
    return false;
  }
}

export function hasReducedMotionOverride() {
  return readMotionOverride();
}

export function setReducedMotionPreference(reduced: boolean) {
  try {
    if (reduced) window.localStorage.setItem(motionPreferenceKey, 'true');
    else window.localStorage.removeItem(motionPreferenceKey);
  } catch {
    /* empty-catch: intentional — the preference still applies for this page session. */
  }
  window.dispatchEvent(new Event(motionPreferenceEvent));
}

export function shouldReduceMotion() {
  if (typeof window === 'undefined') return false;
  if (readMotionOverride()) return true;
  return window.matchMedia(motionSuppressedQuery).matches;
}

export function useMotionSuppressed() {
  const system = useMediaQuery(motionSuppressedQuery, undefined, {
    getInitialValueInEffect: false,
  });
  const [override, setOverride] = useState(readMotionOverride);

  useEffect(() => {
    const sync = () => setOverride(readMotionOverride());
    window.addEventListener(motionPreferenceEvent, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(motionPreferenceEvent, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return Boolean(system) || override;
}
