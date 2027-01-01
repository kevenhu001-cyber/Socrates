import { describe, expect, it } from 'vitest';
import { createStreamPaint, type StreamText } from './streamPaint';

/* Manual clock + frame queue: frames run only when the test advances time,
   so reveal rates are asserted exactly instead of by wall-clock luck. */
function harness(reducedMotion = false) {
  let time = 0;
  let nextHandle = 1;
  const frames = new Map<number, (time: number) => void>();
  const paints: StreamText[] = [];
  const paint = createStreamPaint((change) => paints.push(change), {
    now: () => time,
    requestFrame: (callback) => {
      const handle = nextHandle++;
      frames.set(handle, callback);
      return handle;
    },
    cancelFrame: (handle) => frames.delete(handle),
    reducedMotion: () => reducedMotion,
  });
  const advance = (ms: number) => {
    const step = 1000 / 60;
    for (let elapsed = 0; elapsed < ms; elapsed += step) {
      time += step;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback(time);
    }
  };
  const shown = () => paints[paints.length - 1]?.rawText ?? '';
  return { paint, paints, advance, shown, pendingFrames: () => frames.size };
}

describe('createStreamPaint smoothing', () => {
  it('paints the first delta immediately, capped, then reveals the rest', () => {
    const { paint, advance, shown } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    expect(shown().length).toBe(32);
    advance(100);
    expect(shown().length).toBeGreaterThan(32);
    expect(shown().length).toBeLessThan(1000);
    advance(1000);
    expect(shown().length).toBe(1000);
  });

  it('reveals a small first delta in full at once', () => {
    const { paint, shown, pendingFrames } = harness();
    paint.queue('rawText', 'Hello');
    expect(shown()).toBe('Hello');
    expect(pendingFrames()).toBe(0);
  });

  it('drains a large backlog faster per second than a small one', () => {
    const small = harness();
    small.paint.queue('rawText', 'a'.repeat(32));
    small.paint.queue('rawText', 'a'.repeat(200));
    small.advance(100);
    const smallGain = small.shown().length - 32;

    const large = harness();
    large.paint.queue('rawText', 'a'.repeat(32));
    large.paint.queue('rawText', 'a'.repeat(2000));
    large.advance(100);
    const largeGain = large.shown().length - 32;

    expect(largeGain).toBeGreaterThan(smallGain * 4);
  });

  it('clamps stalled frame gaps so the reveal stays smooth', () => {
    let time = 0;
    let nextHandle = 1;
    const frames = new Map<number, (time: number) => void>();
    const paints: StreamText[] = [];
    const paint = createStreamPaint((change) => paints.push(change), {
      now: () => time,
      requestFrame: (callback) => {
        const handle = nextHandle++;
        frames.set(handle, callback);
        return handle;
      },
      cancelFrame: (handle) => frames.delete(handle),
      reducedMotion: () => false,
    });
    paint.queue('rawText', 'a'.repeat(1000));
    expect(paints[paints.length - 1]?.rawText?.length).toBe(32);
    // Simulate a 500ms layout stall on the next animation frame.
    time = 500;
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(time);
    const revealed = paints[paints.length - 1]?.rawText?.length ?? 0;
    // Clamped to 50ms of backlog-proportional reveal (968 * 8 * 0.05 ≈ 387 chars),
    // rather than dumping the entire 1000-character buffer in one frame.
    expect(revealed).toBeLessThan(450);
    expect(revealed).toBeGreaterThan(32);
  });

  it('catches up within a bounded time after a burst', () => {
    const { paint, advance, shown } = harness();
    paint.queue('rawText', 'x');
    paint.queue('rawText', 'x'.repeat(3000));
    advance(500);
    expect(shown().length).toBeGreaterThan(2950);
    advance(500);
    expect(shown().length).toBe(3000);
  });

  it('keeps lag bounded under a steady fast provider', () => {
    const { paint, advance, shown } = harness();
    let delivered = 0;
    // 600 chars/sec for two seconds, delivered in 100ms chunks.
    for (let chunk = 0; chunk < 20; chunk++) {
      delivered += 60;
      paint.queue('rawText', 'a'.repeat(delivered));
      advance(100);
      expect(delivered - shown().length).toBeLessThan(300);
    }
    advance(500);
    expect(shown().length).toBe(delivered);
  });

  it('flush reveals everything immediately and stops the loop', () => {
    const { paint, advance, shown, paints, pendingFrames } = harness();
    paint.queue('rawText', 'a'.repeat(2000));
    advance(50);
    expect(shown().length).toBeLessThan(2000);
    paint.flush();
    expect(shown().length).toBe(2000);
    const count = paints.length;
    advance(500);
    expect(paints.length).toBe(count);
    expect(pendingFrames()).toBe(0);
  });

  it('flushes coalesced deltas before a tool event even with reduced motion', () => {
    const { paint, shown, pendingFrames } = harness(true);
    paint.queue('rawText', '由此得到 ');
    paint.queue('rawText', '由此得到 $x=2$。');
    paint.flush();
    expect(shown()).toBe('由此得到 $x=2$。');
    expect(pendingFrames()).toBe(0);
  });

  it('snaps to a replacement instead of revealing across it', () => {
    const { paint, advance, shown } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    advance(50);
    paint.queue('rawText', 'completely different answer');
    expect(shown()).toBe('completely different answer');
  });

  it('never splits a surrogate pair at the reveal edge', () => {
    const { paint, advance, paints } = harness();
    const text = `${'a'.repeat(31)}😀${'b'.repeat(500)}`;
    paint.queue('rawText', text);
    advance(2000);
    for (const change of paints) {
      const value = change.rawText ?? '';
      const last = value.charCodeAt(value.length - 1);
      expect(last < 0xd800 || last > 0xdbff).toBe(true);
    }
    expect(paints[paints.length - 1]?.rawText).toBe(text);
  });

  it('never reveals a partial grapheme cluster', () => {
    const { paint, advance, paints } = harness();
    // Accented letter, skin-toned emoji, ZWJ family and a flag.
    const text = `é👋🏽👨‍👩‍👧🇫🇷${'x'.repeat(400)}`;
    const cuts = new Set([0]);
    for (const segment of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text))
      cuts.add(segment.index + segment.segment.length);
    paint.queue('rawText', text);
    advance(2000);
    for (const change of paints) {
      const value = change.rawText ?? '';
      expect(text.startsWith(value)).toBe(true);
      expect(cuts.has(value.length), `cut at ${value.length} splits a grapheme`).toBe(true);
    }
    expect(paints[paints.length - 1]?.rawText).toBe(text);
  });

  it('dispose drops pending text and ignores later queues', () => {
    const { paint, advance, paints } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    paint.dispose();
    const count = paints.length;
    advance(1000);
    paint.queue('rawText', 'a'.repeat(2000));
    advance(1000);
    expect(paints.length).toBe(count);
  });

  it('does not paint when the text does not grow', () => {
    const { paint, advance, paints } = harness();
    paint.queue('rawText', 'hello');
    paint.queue('rawText', 'hello');
    advance(200);
    expect(paints).toHaveLength(1);
  });

  it('smooths reasoning and answer channels independently', () => {
    const { paint, advance, paints } = harness();
    paint.queue('reasoningContent', 'r'.repeat(1000));
    paint.queue('rawText', 'answer');
    expect(paints[paints.length - 1]?.rawText).toBe('answer');
    advance(1000);
    const lastReasoning = [...paints].reverse().find((c) => c.reasoningContent)?.reasoningContent;
    expect(lastReasoning?.length).toBe(1000);
  });
});

describe('createStreamPaint reduced motion', () => {
  it('paints full text with per-frame coalescing, no metering', () => {
    const { paint, advance, shown, paints } = harness(true);
    paint.queue('rawText', 'a'.repeat(1000));
    expect(shown().length).toBe(1000);
    paint.queue('rawText', 'a'.repeat(1500));
    paint.queue('rawText', 'a'.repeat(2000));
    expect(shown().length).toBe(1000);
    advance(20);
    expect(shown().length).toBe(2000);
    expect(paints).toHaveLength(2);
  });
});
