import { describe, expect, it } from 'vitest';
import { promptState } from './promptState';

const en = (copy: Readonly<{ en: string; zh: string }>) => copy.en;

describe('promptState', () => {
  it('uses readable lines for scalar form values', () => {
    expect(promptState({ scale: 2, mode: 'Cosine' }, en)).toBe(
      '\n\nCurrent interactive state:\n- scale: 2\n- mode: Cosine',
    );
  });

  it('preserves multiline answers as multiline draft text', () => {
    expect(promptState({ answer: 'first line\nsecond line' }, en)).toBe(
      '\n\nCurrent interactive state:\n- answer:\n  first line\n  second line',
    );
  });

  it('marks long values instead of silently truncating them', () => {
    const value = `start${'x'.repeat(2200)}end`;
    const state = promptState({ answer: value }, en);
    expect(state).toContain('start');
    expect(state).toContain('… [');
    expect(state).toContain('characters omitted]');
    expect(state).not.toContain('end');
  });

  it('ignores non-object state', () => {
    expect(promptState(null, en)).toBe('');
    expect(promptState([], en)).toBe('');
  });
});
