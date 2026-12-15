import { useEffect, useRef, useState } from 'react';

/**
 * Viewport parking for sandboxed figures.
 *
 * A rendered figure pins a whole iframe document (canvas and WebGL contexts
 * included). Long transcripts accumulate them, so a frame that has been
 * scrolled well out of view is parked: `srcDoc` is removed, which navigates
 * the frame to `about:blank` and releases its document, while the element
 * keeps its height. Re-entering the viewport restores the document and the
 * frame re-runs its normal handshake.
 *
 * The legacy client did this through `vizCardRegistry` with a 45s delay,
 * a 320px bottom margin (so the reload happens off screen), and guards for a
 * hidden tab and fullscreen. The same rules apply here.
 */

const PARK_DELAY_MS = 45_000;
const ROOT_MARGIN = '0px 0px 320px 0px';

export function useFrameParking(ready: boolean) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [parked, setParked] = useState(false);
  /* Once a frame has rendered it stays parkable; a reload after unparking
     must not tear down the observer that will park it again. */
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (ready) setEnabled(true);
  }, [ready]);

  useEffect(() => {
    if (!enabled) return;
    const element = frame.current;
    if (!element || typeof IntersectionObserver !== 'function') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        if (entry.isIntersecting) {
          clear();
          setParked(false);
          return;
        }
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          /* A tab switch reports every card as offscreen; parking then would
           reload the whole transcript on return. Fullscreen frames are in use
           and must not be released. */
          if (document.visibilityState === 'hidden' || document.fullscreenElement) return;
          setParked(true);
        }, PARK_DELAY_MS);
      },
      { rootMargin: ROOT_MARGIN },
    );
    observer.observe(element);
    return () => {
      clear();
      observer.disconnect();
    };
  }, [enabled]);

  return { frame, parked };
}
