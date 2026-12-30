import { describe, expect, it } from 'vitest';
import { createStreamPaint, type StreamText } from './streamPaint';

/* Manual frame queue: frames run only when the test advances time, so
   coalescing is asserted exactly instead of by wall-clock luck. */
function harness() {
  let time = 0;
  let nextHandle = 1;
  const frames = new Map<number, (time: number) => void>();
  const paints: StreamText[] = [];
  const paint = createStreamPaint((change) => paints.push(change), {
    requestFrame: (callback) => {
      const handle = nextHandle++;
      frames.set(handle, callback);
      return handle;
    },
    cancelFrame: (handle) => frames.delete(handle),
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

describe('createStreamPaint frame coalescing', () => {
  it('publishes the complete latest text on the next frame', () => {
    const { paint, paints, advance, shown } = harness();
    paint.queue('rawText', 'First paragraph.');
    expect(paints).toHaveLength(0);
    advance(20);
    expect(shown()).toBe('First paragraph.');
    expect(paints).toHaveLength(1);
  });

  it('coalesces every delta inside one frame into one paint', () => {
    const { paint, paints, advance, shown, pendingFrames } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    paint.queue('rawText', 'a'.repeat(1000) + 'b'.repeat(400));
    paint.queue('rawText', 'a'.repeat(1000) + 'b'.repeat(400) + 'c'.repeat(200));
    expect(pendingFrames()).toBe(1);
    advance(20);
    expect(paints).toHaveLength(1);
    expect(shown().length).toBe(1600);
    expect(shown().endsWith('c'.repeat(200))).toBe(true);
  });

  it('never reveals characters progressively across frames', () => {
    const { paint, paints, advance } = harness();
    paint.queue('rawText', 'x'.repeat(3000));
    advance(200);
    expect(paints).toHaveLength(1);
    expect(paints[0]?.rawText).toBe('x'.repeat(3000));
  });

  it('keeps painting later chunks frame by frame without truncation', () => {
    const { paint, paints, advance, shown } = harness();
    paint.queue('rawText', 'one ');
    advance(20);
    paint.queue('rawText', 'one two ');
    advance(20);
    paint.queue('rawText', 'one two three');
    advance(20);
    expect(paints.map((change) => change.rawText)).toEqual(['one ', 'one two ', 'one two three']);
    expect(shown()).toBe('one two three');
  });

  it('flush reveals everything immediately and stops the loop', () => {
    const { paint, advance, shown, paints, pendingFrames } = harness();
    paint.queue('rawText', 'a'.repeat(2000));
    expect(pendingFrames()).toBe(1);
    paint.flush();
    expect(shown()).toBe('a'.repeat(2000));
    expect(pendingFrames()).toBe(0);
    const count = paints.length;
    advance(500);
    expect(paints.length).toBe(count);
  });

  it('snaps to a replacement instead of revealing across it', () => {
    const { paint, advance, shown } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    advance(20);
    paint.queue('rawText', 'completely different answer');
    advance(20);
    expect(shown()).toBe('completely different answer');
  });

  it('does not paint when the text does not grow', () => {
    const { paint, advance, paints } = harness();
    paint.queue('rawText', 'hello');
    advance(20);
    paint.queue('rawText', 'hello');
    advance(200);
    expect(paints).toHaveLength(1);
  });

  it('coalesces reasoning and answer channels independently', () => {
    const { paint, advance, paints } = harness();
    paint.queue('reasoningContent', 'r'.repeat(1000));
    paint.queue('rawText', 'answer');
    advance(20);
    expect(paints).toHaveLength(1);
    expect(paints[0]).toEqual({ rawText: 'answer', reasoningContent: 'r'.repeat(1000) });
  });

  it('dispose drops pending text and ignores later queues', () => {
    const { paint, advance, paints, pendingFrames } = harness();
    paint.queue('rawText', 'a'.repeat(1000));
    paint.dispose();
    expect(pendingFrames()).toBe(0);
    advance(200);
    paint.queue('rawText', 'a'.repeat(2000));
    advance(200);
    expect(paints).toHaveLength(0);
  });
});
