import { useLayoutEffect, useRef, useState } from 'react';

export type CopyFeedback = 'idle' | 'copied' | 'failed';

/** Keep the glyph honest and the feedback window relative to the latest click.
 * Pending writes are serialized so stale clipboard completions cannot win. */
export function useCopyFeedback(write: () => Promise<boolean>, scope?: string) {
  const [feedback, setFeedback] = useState<{ scope?: string; state: CopyFeedback }>({
    scope,
    state: 'idle',
  });
  const state = feedback.scope === scope ? feedback.state : 'idle';
  const pending = useRef(false);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => {
    setFeedback((previous) => (previous.scope === scope ? previous : { scope, state: 'idle' }));
    return () => {
      generation.current++;
      pending.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [scope]);

  async function copy() {
    if (pending.current) return;
    pending.current = true;
    const attempt = ++generation.current;
    if (timer.current !== null) clearTimeout(timer.current);
    setFeedback({ scope, state: 'idle' });
    let copied = false;
    try {
      copied = await write();
    } catch {
      /* empty-catch: intentional — a denied clipboard write is a normal recoverable UI state */
    }
    if (generation.current !== attempt) return;
    pending.current = false;
    setFeedback({ scope, state: copied ? 'copied' : 'failed' });
    timer.current = setTimeout(() => {
      timer.current = null;
      setFeedback({ scope, state: 'idle' });
    }, 1800);
  }
  return { state, copy };
}
