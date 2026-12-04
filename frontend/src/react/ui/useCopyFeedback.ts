import { useEffect, useRef, useState } from 'react';

export type CopyFeedback = 'idle' | 'copied' | 'failed';

/** Keep the glyph honest and the feedback window relative to the latest click.
 * Pending writes are serialized so stale clipboard completions cannot win. */
export function useCopyFeedback(write: () => Promise<boolean>) {
  const [state, setState] = useState<CopyFeedback>('idle');
  const pending = useRef(false);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      generation.current++;
      pending.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    if (pending.current) return;
    pending.current = true;
    const attempt = ++generation.current;
    if (timer.current !== null) clearTimeout(timer.current);
    setState('idle');
    let copied = false;
    try {
      copied = await write();
    } catch {
      // A denied clipboard write is a normal recoverable state.
    }
    if (generation.current !== attempt) return;
    pending.current = false;
    setState(copied ? 'copied' : 'failed');
    timer.current = setTimeout(() => {
      timer.current = null;
      setState('idle');
    }, 1800);
  }
  return { state, copy };
}
