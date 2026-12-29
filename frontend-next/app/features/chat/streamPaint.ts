import { shouldReduceMotion } from '../../lib/motionPreference';

/* Streamed answer text arrives in provider-sized chunks: sometimes a few
   characters, sometimes whole paragraphs, with stalls between. Painting each
   chunk as it lands makes the answer lurch. This painter buffers the
   cumulative text and reveals it at a steady, adaptive rate instead — the
   backlog drains in roughly a tenth of a second, so perceived speed stays
   even without ever lagging the provider by more than that. The first paint
   is immediate, flush() (tool events, retry) reveals everything at once to
   preserve ordering, and completion overwrites with the full text, so
   smoothing can never delay the settled message. Reduced motion (or forced
   colors) restores plain per-frame coalescing. */

export type StreamText = { rawText?: string; reasoningContent?: string };
type StreamKey = keyof StreamText;

/* Characters shown synchronously on the first delta of a stream, so the
   answer starts painting immediately even when the first chunk is huge
   (fast provider flush, resumed turn replay). */
const FIRST_REVEAL = 160;
/* Reveal rate in chars/sec: backlog-proportional, so the drain time stays
   near a tenth of a second at any backlog, floored so a trickle still flows
   and capped so a giant burst cascades instead of teleporting. Backlog past
   MAX_BACKLOG snaps ahead: completion paints the full text at once, and the
   jump must stay small even when a burst lands right before the end. */
const DRAIN_PER_SECOND = 8;
const MIN_RATE = 60;
const MAX_RATE = 8000;
const MAX_BACKLOG = 1200;

export interface StreamPaintOptions {
  now?: () => number;
  requestFrame?: (callback: (time: number) => void) => number;
  cancelFrame?: (handle: number) => void;
  reducedMotion?: () => boolean;
}

interface Channel {
  target: string;
  shown: number;
  carry: number;
  rate: number;
}

function revealRate(backlog: number) {
  return Math.min(MAX_RATE, Math.max(MIN_RATE, backlog * DRAIN_PER_SECOND));
}

// Advance through the whole grapheme when the budget lands inside an
// emoji, combining sequence or complex script. Avoid segmenting ordinary
// Latin and CJK frames, including long math-heavy replies.
const segmenter =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined;

function safeCut(text: string, cut: number) {
  if (cut <= 0 || cut >= text.length) return Math.min(Math.max(cut, 0), text.length);
  if (segmenter && /[^\x20-\x7e\u3000-\u9fff]/.test(text.slice(cut - 1, cut + 1))) {
    const cluster = segmenter.segment(text).containing(cut);
    if (cluster && cluster.index < cut) return cluster.index + cluster.segment.length;
  }
  const code = text.charCodeAt(cut - 1);
  return code >= 0xd800 && code <= 0xdbff ? cut + 1 : cut;
}

export function createStreamPaint(
  paint: (change: StreamText) => void,
  options: StreamPaintOptions = {},
) {
  const now = options.now ?? (() => performance.now());
  const requestFrame = options.requestFrame ?? ((callback) => requestAnimationFrame(callback));
  const cancelFrame = options.cancelFrame ?? ((handle) => cancelAnimationFrame(handle));
  const reducedMotion = options.reducedMotion ?? shouldReduceMotion;

  const channels = new Map<StreamKey, Channel>();
  let frame: number | undefined;
  let lastFrameAt = 0;
  let disposed = false;

  const backlogOf = (channel: Channel) => channel.target.length - channel.shown;
  const hasBacklog = () => [...channels.values()].some((channel) => backlogOf(channel) > 0);

  const paintShown = (keys: Iterable<StreamKey>) => {
    const change: StreamText = {};
    for (const key of keys) {
      const channel = channels.get(key);
      if (channel) change[key] = channel.target.slice(0, channel.shown);
    }
    if (change.rawText !== undefined || change.reasoningContent !== undefined) paint(change);
  };

  const stopLoop = () => {
    if (frame !== undefined) cancelFrame(frame);
    frame = undefined;
  };

  const tick = (time: number) => {
    frame = undefined;
    if (disposed) return;
    const elapsed = Math.max(0, (time - lastFrameAt) / 1000);
    const immediate = reducedMotion();
    lastFrameAt = time;
    const changed: StreamKey[] = [];
    for (const [key, channel] of channels) {
      const backlog = backlogOf(channel);
      if (backlog <= 0) continue;
      // Hold the rate until new data arrives: recalculating against the
      // shrinking backlog every frame makes each burst slow to a crawl.
      const advance = immediate ? backlog : channel.rate * elapsed + channel.carry;
      // Carry the signed rounding residual across fractional frame times.
      const whole = Math.round(advance);
      const next = safeCut(channel.target, Math.min(channel.target.length, channel.shown + whole));
      if (next > channel.shown) {
        channel.shown = next;
        changed.push(key);
      }
      channel.carry = backlogOf(channel) ? advance - whole : 0;
    }
    if (changed.length) paintShown(changed);
    if (hasBacklog()) frame = requestFrame(tick);
  };

  const startLoop = () => {
    if (frame !== undefined || disposed) return;
    lastFrameAt = now();
    frame = requestFrame(tick);
  };

  return {
    queue(key: StreamKey, value: string) {
      if (disposed) return;
      const existing = channels.get(key);
      if (!existing) {
        const shown = reducedMotion()
          ? value.length
          : safeCut(
              value,
              Math.max(Math.min(value.length, FIRST_REVEAL), value.length - MAX_BACKLOG),
            );
        channels.set(key, {
          target: value,
          shown,
          carry: 0,
          rate: revealRate(value.length - shown),
        });
        paintShown([key]);
        if (shown < value.length) startLoop();
        return;
      }
      if (existing.target === value) return;
      /* A replacement (retry/regenerate rewrites the text) is not a stream:
         snap to it instead of revealing across unrelated content. */
      if (
        value.length < existing.shown ||
        !value.startsWith(existing.target.slice(0, existing.shown))
      ) {
        existing.target = value;
        existing.shown = value.length;
        existing.carry = 0;
        paintShown([key]);
        if (!hasBacklog()) stopLoop();
        return;
      }
      existing.target = value;
      if (backlogOf(existing) > MAX_BACKLOG && !reducedMotion()) {
        existing.shown = safeCut(value, value.length - MAX_BACKLOG);
        paintShown([key]);
      }
      existing.rate = revealRate(backlogOf(existing));
      if (backlogOf(existing) > 0) startLoop();
    },
    /* Reveal everything now. Tool events and retries call this so cards and
       notices never render ahead of the text they belong to. */
    flush() {
      stopLoop();
      if (disposed) return;
      const changed: StreamKey[] = [];
      for (const [key, channel] of channels) {
        if (backlogOf(channel) > 0) {
          channel.shown = channel.target.length;
          channel.carry = 0;
          changed.push(key);
        }
      }
      if (changed.length) paintShown(changed);
    },
    dispose() {
      disposed = true;
      stopLoop();
      channels.clear();
    },
  };
}
