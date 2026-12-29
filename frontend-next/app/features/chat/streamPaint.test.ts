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
    expect(shown().length).toBe(160);
    advance(100);
    expect(shown().length).toBeGreaterThan(160);
    expect(shown().length).toBeLessThan(1000);
    advance(1000);
    expect(shown().length).toBe(1000);
  });

  it('drains a burst at an even rate without a long tail', () => {
    const { paint, advance, paints, shown } = harness();
    paint.queue('rawText', 'start');
    paint.queue('rawText', 'start' + '文'.repeat(300));
    advance(150);
    const lengths = paints.map((change) => change.rawText!.length);
    const gains = lengths.slice(1, -1).map((length, index) => length - lengths[index]!);
    expect(gains.length).toBeGreaterThan(4);
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThanOrEqual(1);
    expect(shown()).toHaveLength(305);
  });

  it('keeps combining marks and joined emoji intact at frame boundaries', () => {
    for (const symbol of ['👩🏽‍🔬', 'e\u0301', '🏳️‍🌈']) {
      const { paint, advance, paints } = harness();
      const prefix = '文'.repeat(159);
      paint.queue('rawText', prefix + symbol + ' rest');
      advance(250);
      for (const change of paints) expect(change.rawText?.startsWith(prefix + symbol)).toBe(true);
    }
  });

  it('reveals a small first delta in full at once', () => {
    const { paint, shown, pendingFrames } = harness();
    paint.queue('rawText', 'Hello');
    expect(shown()).toBe('Hello');
    expect(pendingFrames()).toBe(0);
  });

  it('drains a large backlog faster per second than a small one', () => {
    const small = harness();
    small.paint.queue('rawText', 'a'.repeat(160));
    small.paint.queue('rawText', 'a'.repeat(200));
    small.advance(100);
    const smallGain = small.shown().length - 160;

    const large = harness();
    large.paint.queue('rawText', 'a'.repeat(160));
    large.paint.queue('rawText', 'a'.repeat(2000));
    large.advance(100);
    const largeGain = large.shown().length - 160;

    expect(largeGain).toBeGreaterThan(smallGain * 4);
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
      expect(delivered - shown().length).toBeLessThan(220);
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

  it('snaps to a replacement instead of revealing across it', () => {
    const { paint, advance, shown } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    advance(50);
    paint.queue('rawText', 'completely different answer');
    expect(shown()).toBe('completely different answer');
  });

  it('never splits a surrogate pair at the reveal edge', () => {
    const { paint, advance, paints } = harness();
    const text = `${'a'.repeat(159)}😀${'b'.repeat(500)}`;
    paint.queue('rawText', text);
    advance(2000);
    for (const change of paints) {
      const value = change.rawText ?? '';
      const last = value.charCodeAt(value.length - 1);
      expect(last < 0xd800 || last > 0xdbff).toBe(true);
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
  it('flushes a coalesced update before a same-frame tool or stop event', () => {
    const { paint, pendingFrames, shown } = harness(true);
    paint.queue('rawText', 'First');
    paint.queue('rawText', 'First and second');
    paint.flush();
    expect(shown()).toBe('First and second');
    expect(pendingFrames()).toBe(0);
  });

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
