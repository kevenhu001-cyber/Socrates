import { describe, expect, it } from 'vitest';
import { compactState, promptState } from './promptState';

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

describe('compactState', () => {
  it('unwraps OpenUI field envelopes into one-line model context', () => {
    expect(
      compactState({
        $scale: 2,
        preferences: {
          mode: { value: 'Cosine', componentType: 'SegmentedControl' },
        },
      }),
    ).toBe('$scale: 2; preferences: {"mode":"Cosine"}');
  });

  it('bounds the number and size of live fields', () => {
    const state = compactState(
      Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`field${index}`, index])),
      3,
    );
    expect(state).toBe('field0: 0; field1: 1; field2: 2; +7 more fields');
  });
});
