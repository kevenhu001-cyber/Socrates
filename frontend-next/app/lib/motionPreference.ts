import { useMediaQuery } from '@mantine/hooks';

const motionSuppressedQuery = '(prefers-reduced-motion: reduce), (forced-colors: active)';

export function shouldReduceMotion() {
  return typeof window !== 'undefined' && window.matchMedia(motionSuppressedQuery).matches;
}

export function useMotionSuppressed() {
  return useMediaQuery(motionSuppressedQuery, undefined, { getInitialValueInEffect: false });
}
