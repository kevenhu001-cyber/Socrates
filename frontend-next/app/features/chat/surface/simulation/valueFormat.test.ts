import { describe, expect, it } from 'vitest';
import { changeDigits, formatMetricValue, formatValue } from './valueFormat';

describe('valueFormat', () => {
  it('keeps ordinary values compact', () => {
    expect(formatValue(10)).toBe('10');
    expect(formatValue(7.5)).toBe('7.5');
    expect(changeDigits(10, 7.5)).toBe(4);
  });

  it('adds precision until a small change is visible', () => {
    const before = 1.00001;
    const after = 1.00002;
    const digits = changeDigits(before, after);
    expect(digits).toBeGreaterThan(4);
    expect(formatValue(before, digits!)).not.toBe(formatValue(after, digits!));
  });

  it('falls back for changes smaller than fixed decimal precision', () => {
    expect(changeDigits(1e-15, 2e-15)).toBeNull();
  });

  it('keeps metric readouts compact and marks unavailable values', () => {
    expect(formatMetricValue(1.23456, 2)).toBe('1.23');
    expect(formatMetricValue(null)).toBe('—');
    expect(formatMetricValue(Number.NaN)).toBe('—');
  });
});
