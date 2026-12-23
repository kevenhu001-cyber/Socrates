import { describe, it, expect } from 'vitest';
import { ProgramState } from './programState';

describe('script sharing within one surface', () => {
  it('keeps defaults and event writes isolated from another answer', () => {
    const first = new ProgramState(),
      second = new ProgramState();
    let updates = 0;
    first.listeners.add(() => updates++);
    first.apply([['n', '1']], false);
    first.apply([['n', '2']], true);
    first.apply([['n', '1']], false);
    first.apply([['n', '2']], true);
    expect(first.snapshot()).toEqual([['n', '2']]);
    expect(second.snapshot()).toEqual([]);
    expect(updates).toBe(2);
  });
  it('reports the writing program so it can skip a redundant redraw', () => {
    const store = new ProgramState();
    const writer = {};
    const seen: Array<object | undefined> = [];
    store.listeners.add((origin) => seen.push(origin));
    store.apply([['n', '1']], false, writer);
    store.apply([['n', '2']], true, writer);
    expect(seen).toEqual([writer, writer]);
  });
  it('rejects malformed or oversized batches atomically', () => {
    const store = new ProgramState();
    for (const pair of [
      ['__proto__', '0'],
      ['bad', '{'],
      ['large', JSON.stringify('x'.repeat(16000))],
    ]) {
      expect(() => store.apply([['valid', '42'], pair], true)).toThrow();
      expect(store.snapshot()).toEqual([]);
    }
  });
  it('serializes updates and keeps processing after a failed task', async () => {
    const store = new ProgramState();
    store.enqueue(async () => {
      await Promise.resolve();
      store.apply([['n', '1']], true);
    });
    store.enqueue(async () => {
      throw new Error('bad frame');
    });
    await new Promise<void>((done) =>
      store.enqueue(async () => {
        store.apply([['n', String(Number(store.snapshot()[0][1]) + 1)]], true);
        done();
      }),
    );
    expect(store.snapshot()).toEqual([['n', '2']]);
  });
});
