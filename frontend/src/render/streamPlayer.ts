/* Web playback player — the rAF seam around the pure core clock.
 *
 * This replaces the old coalescing scheduler. Instead of accumulating
 * network deltas and painting the WHOLE arrived text at a throttled cadence,
 * the player decouples the two streams:
 *
 *   push(delta)  — upstream writes into the buffer only (advances totalLen)
 *   first frame  — reveal the first arrived batch in full.
 *   later ticks  — the core PlaybackClock advances a visual cursor at an
 *                  adaptive rate; when it moves, onFrame() paints the VISIBLE
 *                  PREFIX `full.slice(0, playedLen)` — a smoothly growing
 *                  string even when upstream bursts or stalls.
 *
 * The `now` and `raf` seams are injected so the frame loop can be driven
 * deterministically in tests. A generation
 * guard drops frames queued before dispose(), so a turn torn down by a
 * session switch never paints into the new container.
 */

import {
  createPlaybackClock,
  DEFAULT_PLAYBACK_CONFIG,
  type PlaybackClock,
  type PlaybackConfig,
  type PlaybackState,
} from '@socrates/core/streamPlayer';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';

export interface StreamPlayerFrame {
  state: PlaybackState;
  /** Characters revealed by this frame (playedLen delta). */
  revealed: number;
  /** Total arrived length at this frame. */
  totalLen: number;
}

export interface StreamPlayer {
  /** Coalesce a network delta into the buffer (advances totalLen only). */
  push(delta: string): void;
  /** Current playback state without advancing. */
  getState(): PlaybackState;
  /** Visible prefix length. */
  playedLen(): number;
  /** Arrived length. */
  totalLen(): number;
  dispose(): void;
}

export interface StreamPlayerOptions {
  /** Paint the visible prefix. Called only on frames that revealed text. */
  onFrame: (visibleText: string, frame: StreamPlayerFrame) => void;
  /** False reveals each arrived batch without decorative pacing. */
  smooth?: boolean;
  /** Fired when the playback state changes (e.g. playing → starved). */
  onStateChange?: (state: PlaybackState) => void;
  config?: Partial<PlaybackConfig>;
  now?: () => number;
  raf?: (cb: () => void) => void | (() => void);
  /** Schedule a one-shot idle wake; returns a cancellation callback. */
  delay?: (cb: () => void, ms: number) => () => void;
  isHidden?: () => boolean;
  /** Subscribe to tab visibility; returns a teardown callback. */
  onVisibilityChange?: (cb: () => void) => () => void;
}

function subscribeDocumentVisibility(cb: () => void): (() => void) | undefined {
  if (typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', cb);
  return () => document.removeEventListener('visibilitychange', cb);
}

function disposeCallback(callback: (() => void) | null): null {
  callback?.();
  return null;
}

function publishStateChange(
  previous: PlaybackState,
  next: PlaybackState,
  onStateChange?: (state: PlaybackState) => void,
): PlaybackState {
  if (next === previous) return previous;
  try {
    onStateChange?.(next);
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: render/streamPlayer.ts');
    /* listener threw */
  }
  return next;
}

function resolvePlayerDependencies(options: StreamPlayerOptions) {
  const now = options.now || (() => performance.now());
  const raf =
    options.raf ||
    ((cb: () => void) => {
      const handle = requestAnimationFrame(cb);
      return () => cancelAnimationFrame(handle);
    });
  const isHidden =
    options.isHidden ||
    (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
  const delay =
    options.delay ||
    ((cb: () => void, ms: number) => {
      const timer = setTimeout(cb, ms);
      return () => clearTimeout(timer);
    });
  const starveAfterMs = Math.max(
    0,
    options.config?.starveAfterMs ?? DEFAULT_PLAYBACK_CONFIG.starveAfterMs,
  );
  const subscribeVisibility = options.onVisibilityChange || subscribeDocumentVisibility;
  return { now, raf, isHidden, delay, starveAfterMs, subscribeVisibility };
}

export function createStreamPlayer(options: StreamPlayerOptions): StreamPlayer {
  const { onFrame, onStateChange } = options;
  const { now, raf, isHidden, delay, starveAfterMs, subscribeVisibility } =
    resolvePlayerDependencies(options);
  const clock: PlaybackClock = createPlaybackClock(options.config, now());
  let full = '';
  let cancelIdle: (() => void) | null = null;
  let cancelFrame: (() => void) | null = null;
  let scheduled = false;
  let generation = 0;
  let disposed = false;
  let lastState: PlaybackState = 'idle';
  let firstPaint = true;

  function invalidateFrame() {
    generation += 1;
    scheduled = false;
    cancelFrame = disposeCallback(cancelFrame);
  }

  function tick(captured: number) {
    if (disposed || captured !== generation) return;
    scheduled = false;
    cancelFrame = null;
    const r =
      clock.playedLen() < clock.totalLen() && (firstPaint || options.smooth === false || isHidden())
        ? clock.revealNow(now())
        : clock.tick(now());
    if (r.revealed > 0) {
      firstPaint = false;
      onFrame(full.slice(0, r.playedLen), {
        state: r.state,
        revealed: r.revealed,
        totalLen: clock.totalLen(),
      });
    }
    if (disposed || captured !== generation) return;
    lastState = publishStateChange(lastState, r.state, onStateChange);
    if (disposed || captured !== generation) return;
    if (clock.playedLen() < clock.totalLen()) {
      schedule();
    } else if (r.state === 'playing') {
      cancelIdle = delay(() => {
        cancelIdle = null;
        if (!disposed && captured === generation) {
          if (isHidden()) paintHidden();
          else schedule();
        }
      }, starveAfterMs);
    }
  }

  function schedule() {
    if (disposed || scheduled) return;
    scheduled = true;
    const captured = generation;
    cancelFrame = raf(() => tick(captured)) || null;
  }

  function paintHidden() {
    invalidateFrame();
    tick(generation);
  }

  const unsubscribeVisibility = subscribeVisibility(() => {
    if (disposed) return;
    cancelIdle = disposeCallback(cancelIdle);
    if (isHidden()) paintHidden();
    else schedule();
  });

  return {
    push(delta: string): void {
      if (disposed || !delta) return;
      cancelIdle = disposeCallback(cancelIdle);
      if (clock.playedLen() === clock.totalLen()) clock.tick(now());
      full += delta;
      clock.push(full.length, now());
      if (isHidden()) paintHidden();
      else schedule();
    },
    getState: () => clock.state(),
    playedLen: () => clock.playedLen(),
    totalLen: () => clock.totalLen(),
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelIdle = disposeCallback(cancelIdle);
      invalidateFrame();
      unsubscribeVisibility?.();
    },
  };
}
