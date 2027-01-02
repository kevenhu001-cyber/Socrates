import { shouldReduceMotion } from '../../lib/motionPreference';

/* Streamed answer text arrives in provider-sized chunks: sometimes a few
   characters, sometimes whole paragraphs, with stalls between. Painting each
   chunk verbatim makes the answer lurch in bursts, so this painter buffers
   the cumulative text and types it out at a steady, adaptive rate instead —
   the way a reader expects an answer to be composed. A trickle of deltas
   reveals a few characters per frame; a large buffered chunk accelerates
   proportionally, so the transcript never lags the provider by more than a
   fraction of a second. Reveal cuts never split a grapheme, so CJK text,
   emoji and accented characters appear whole. The first paint is immediate,
   flush() (tool events, retry) reveals everything at once to preserve
   ordering, and completion overwrites with the full text, so smoothing can
   never delay the settled message. Reduced motion (or forced colors)
   restores plain per-frame coalescing. */

export type StreamText = { rawText?: string; reasoningContent?: string };
type StreamKey = keyof StreamText;

/* Characters shown synchronously on the first delta of a stream, so the
   answer starts painting immediately instead of idling a frame. Kept small:
   anything beyond this types out at the metered rate. */
const FIRST_REVEAL = 32;
/* Reveal rate in chars/sec: backlog-proportional, so the drain time stays
   near an eighth of a second at any backlog, floored so a trickle still
   types at a natural reading cadence, and capped so a giant burst cascades
   instead of teleporting. Backlog past MAX_BACKLOG snaps ahead: completion
   paints the full text at once, and the jump must stay small even when a
   burst lands right before the end. */
const DRAIN_PER_SECOND = 8;
const MIN_RATE = 80;
const MAX_RATE = 8000;
const MAX_BACKLOG = 1200;
/* Each paint re-parses the streamed markdown, so commits are throttled on
   large backlogs (~30/sec) where each frame already reveals a burst. A slow
   trickle paints on every frame instead, so the last characters arrive with
   the display's own cadence instead of stepping in 33ms chunks. The final
   characters always paint immediately. */
const FAST_PAINT_INTERVAL = 16;
const SLOW_PAINT_INTERVAL = 24;
const FAST_PAINT_BACKLOG = 320;
const MAX_FRAME_SECONDS = 0.05;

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
}

function revealRate(backlog: number) {
  return Math.min(MAX_RATE, Math.max(MIN_RATE, backlog * DRAIN_PER_SECOND));
}

/* Code points that extend the grapheme before them: combining marks,
   variation selectors, emoji modifiers, keycaps and tag sequences. A reveal
   edge that lands on one must absorb it rather than paint a dangling mark. */
function extendsGrapheme(code: number) {
  return (
    code === 0x200d || // zero-width joiner
    code === 0x20e3 || // combining enclosing keycap
    (code >= 0x0300 && code <= 0x036f) || // combining diacritical marks
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe00 && code <= 0xfe0f) || // variation selectors
    (code >= 0xfe20 && code <= 0xfe2f) ||
    (code >= 0x1f3fb && code <= 0x1f3ff) || // emoji skin-tone modifiers
    (code >= 0xe0020 && code <= 0xe007f) // tag characters (subdivision flags)
  );
}

const isRegionalIndicator = (code: number) => code >= 0x1f1e6 && code <= 0x1f1ff;

/* First index at or before which the revealed text ends on a whole grapheme.
   Stepping back past a high surrogate defers the pair; extenders, joiners
   and regional-indicator halves pull the cut forward past their cluster. */
function revealCut(text: string, cut: number): number {
  cut = Math.min(Math.max(cut, 0), text.length);
  while (cut > 0 && cut < text.length) {
    // A lone high surrogate at the edge splits a pair — defer it.
    const before = text.charCodeAt(cut - 1);
    if (before >= 0xd800 && before <= 0xdbff) {
      cut -= 1;
      continue;
    }
    const code = text.codePointAt(cut)!;
    if (extendsGrapheme(code)) {
      cut += code > 0xffff ? 2 : 1;
      // A joiner glues the next base into the same cluster — absorb it too.
      if (code === 0x200d && cut < text.length) {
        const joined = text.codePointAt(cut)!;
        cut += joined > 0xffff ? 2 : 1;
      }
      continue;
    }
    if (isRegionalIndicator(code)) {
      /* Flags paint as indicator pairs: an odd run before the cut means this
         indicator still belongs to the flag that just appeared. */
      let run = 0;
      for (let scan = cut - 2; scan >= 0 && isRegionalIndicator(text.codePointAt(scan)!); scan -= 2)
        run++;
      if (run % 2 === 1) {
        cut += 2;
        continue;
      }
    }
    break;
  }
  return cut;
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
  const dirty = new Set<StreamKey>();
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

  let lastPaintAt = -Infinity;

  const tick = (time: number) => {
    frame = undefined;
    if (disposed) return;
    const elapsed = Math.min(MAX_FRAME_SECONDS, Math.max(0, (time - lastFrameAt) / 1000));
    lastFrameAt = time;
    for (const [key, channel] of channels) {
      const backlog = backlogOf(channel);
      if (backlog <= 0) continue;
      const advance = revealRate(backlog) * elapsed + channel.carry;
      const whole = Math.floor(advance);
      channel.carry = advance - whole;
      const next = revealCut(
        channel.target,
        Math.min(channel.target.length, channel.shown + whole),
      );
      if (next > channel.shown) {
        channel.shown = next;
        if (backlogOf(channel) === 0) channel.carry = 0;
        dirty.add(key);
      }
    }
    let totalBacklog = 0;
    for (const channel of channels.values()) totalBacklog += backlogOf(channel);
    const paintInterval = totalBacklog <= FAST_PAINT_BACKLOG
      ? FAST_PAINT_INTERVAL
      : SLOW_PAINT_INTERVAL;
    if (dirty.size && (!hasBacklog() || time - lastPaintAt >= paintInterval)) {
      paintShown(dirty);
      dirty.clear();
      lastPaintAt = time;
    }
    if (hasBacklog() || dirty.size) frame = requestFrame(tick);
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
      if (existing?.target === value) return;
      if (reducedMotion()) {
        /* Plain coalescing: full text on the next frame, first delta now. */
        const first = !existing;
        channels.set(key, { target: value, shown: value.length, carry: 0 });
        if (first) paintShown([key]);
        else {
          dirty.add(key);
          if (frame === undefined) {
            frame = requestFrame(() => {
              frame = undefined;
              if (disposed) return;
              paintShown(dirty);
              dirty.clear();
              if (hasBacklog()) startLoop();
            });
          }
        }
        return;
      }
      if (!existing) {
        const shown = revealCut(
          value,
          Math.max(Math.min(value.length, FIRST_REVEAL), value.length - MAX_BACKLOG),
        );
        channels.set(key, { target: value, shown, carry: 0 });
        paintShown([key]);
        if (shown < value.length) startLoop();
        return;
      }
      /* A replacement (retry/regenerate rewrites the text) is not a stream:
         snap to it instead of revealing across unrelated content. */
      if (
        value.length < existing.shown ||
        !value.startsWith(existing.target.slice(0, existing.shown))
      ) {
        existing.target = value;
        existing.shown = value.length;
        existing.carry = 0;
        dirty.delete(key);
        paintShown([key]);
        if (!hasBacklog() && !dirty.size) stopLoop();
        return;
      }
      existing.target = value;
      if (backlogOf(existing) > MAX_BACKLOG) {
        existing.shown = revealCut(value, value.length - MAX_BACKLOG);
        paintShown([key]);
      }
      if (backlogOf(existing) > 0) startLoop();
    },
    /* Reveal everything now. Tool events and retries call this so cards and
       notices never render ahead of the text they belong to. */
    flush() {
      stopLoop();
      if (disposed) return;
      // A channel may already be caught up but still awaiting its frame.
      for (const [key, channel] of channels) {
        if (backlogOf(channel) > 0) {
          channel.shown = channel.target.length;
          channel.carry = 0;
          dirty.add(key);
        }
      }
      paintShown(dirty);
      dirty.clear();
    },
    dispose() {
      disposed = true;
      stopLoop();
      dirty.clear();
      channels.clear();
    },
  };
}
