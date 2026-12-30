/* Streamed answer text arrives in provider-sized chunks: sometimes a few
   characters, sometimes whole paragraphs, with stalls between. This painter
   coalesces every delta that lands in the same animation frame and paints the
   full text for that frame. There is no artificial per-character pacing:
   the transcript smooths the visual change with a short fade on the active
   block, so content reads as one flowing answer instead of a typing ticker.
   flush() (tool events, retry) reveals everything immediately, and completion
   overwrites with the full text. */

export type StreamText = { rawText?: string; reasoningContent?: string };
type StreamKey = keyof StreamText;

export interface StreamPaintOptions {
  requestFrame?: (callback: (time: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}

export function createStreamPaint(
  paint: (change: StreamText) => void,
  options: StreamPaintOptions = {},
) {
  const requestFrame = options.requestFrame ?? ((callback) => requestAnimationFrame(callback));
  const cancelFrame = options.cancelFrame ?? ((handle) => cancelAnimationFrame(handle));

  const channels = new Map<StreamKey, string>();
  const dirty = new Set<StreamKey>();
  let frame: number | undefined;
  let disposed = false;

  const publish = (keys: Iterable<StreamKey>) => {
    const change: StreamText = {};
    for (const key of keys) {
      const value = channels.get(key);
      if (value !== undefined) change[key] = value;
    }
    if (change.rawText !== undefined || change.reasoningContent !== undefined) paint(change);
  };

  const stopLoop = () => {
    if (frame !== undefined) cancelFrame(frame);
    frame = undefined;
  };

  const tick = () => {
    frame = undefined;
    if (disposed) return;
    if (!dirty.size) return;
    const keys = [...dirty];
    dirty.clear();
    publish(keys);
  };

  const schedule = () => {
    if (frame !== undefined || disposed) return;
    frame = requestFrame(tick);
  };

  return {
    queue(key: StreamKey, value: string) {
      if (disposed) return;
      if (channels.get(key) === value) return;
      channels.set(key, value);
      dirty.add(key);
      schedule();
    },
    /* Reveal everything now. Tool events and retries call this so cards and
       notices never render ahead of the text they belong to. */
    flush() {
      stopLoop();
      if (disposed || !dirty.size) return;
      const keys = [...dirty];
      dirty.clear();
      publish(keys);
    },
    dispose() {
      disposed = true;
      stopLoop();
      channels.clear();
      dirty.clear();
    },
  };
}
