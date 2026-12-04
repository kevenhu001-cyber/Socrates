import { useEffect, useRef, useState } from 'react';

/* Web Speech exposes speech activity, not PCM amplitude. Keep the familiar
   compact voice affordance without opening the phone microphone twice. */
const BAR_STEP = 5;
const MAX_BARS = 60;

export function VoiceSpectrum({ speaking }: { speaking: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(12);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const fit = Math.floor((entry.contentRect.width + 3) / BAR_STEP);
      setCount(Math.min(MAX_BARS, Math.max(0, fit)));
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={rootRef}
      className="composer-voice-spectrum"
      data-speaking={speaking ? 'true' : 'false'}
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}
