import { useEffect, useState } from 'react';
import { prefersMinimalSurfaceMotion } from '../../ui/motion/index';

type CursorMode = 'visible' | 'exit' | 'hidden';

// The CSS fast transition is 150ms. Give non-painting hosts and cancelled
// transitions a bounded fallback; normal exits dispose on transitionend.
const EXIT_FALLBACK_MS = 220;

export function StreamCursor({ mode, state }: { mode: CursorMode; state?: string }) {
  const [previousMode, setPreviousMode] = useState(mode);
  const [retained, setRetained] = useState(false);

  // Reconcile before commit, not from a passive effect after the old node
  // has already been removed. Only a real visible -> exit transition fades.
  if (mode !== previousMode) {
    setPreviousMode(mode);
    setRetained(mode === 'exit' && previousMode === 'visible' && !prefersMinimalSurfaceMotion());
  }

  const settling = mode === 'exit' && retained;
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setRetained(false), EXIT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [settling]);

  if (mode !== 'visible' && !settling) return null;
  const stateClass = state === 'starved' ? ' is-starved' : '';
  const settleClass = settling ? ' is-settling' : '';
  // CSS draws the dot; no glyph leaks into copied text or accessible names.
  return (
    <span
      className={'stream-cursor' + stateClass + settleClass}
      aria-hidden="true"
      onTransitionEnd={(event) => {
        if (settling && event.target === event.currentTarget && event.propertyName === 'opacity')
          setRetained(false);
      }}
    />
  );
}
