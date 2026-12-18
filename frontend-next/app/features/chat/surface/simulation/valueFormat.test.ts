import { describe, expect, it } from 'vitest';
import {
  changeDigits,
  formatMetricValue,
  formatSliderValue,
  formatValue,
  sliderPrecision,
} from './valueFormat';

describe('valueFormat', () => {
  it('keeps ordinary values compact', () => {
    expect(formatValue(10)).toBe('10');
    expect(formatValue(7.5)).toBe('7.5');
    expect(changeDigits(10, 7.5)).toBe(4);
  });

  it('shows nonzero tiny values in scientific notation instead of zero', () => {
    expect(formatValue(1e-7)).toBe('1e-7');
    expect(formatValue(2e-7, 2)).toBe('2e-7');
    expect(formatValue(-3e-9)).toBe('-3e-9');
    /* An explicit integer rounding (digits=0) still rounds 0.4 to 0. */
    expect(formatValue(0.4, 0)).toBe('0');
    expect(formatValue(1e-7, 0)).toBe('1e-7');
  });

  it('adds precision until a small change is visible', () => {
    const before = 1.00001;
    const after = 1.00002;
    const digits = changeDigits(before, after);
    expect(digits).toBeGreaterThan(4);
    expect(formatValue(before, digits!)).not.toBe(formatValue(after, digits!));
  });

  it('distinguishes tiny changes in scientific notation', () => {
    const digits = changeDigits(1e-15, 2e-15);
    expect(digits).not.toBeNull();
    expect(formatValue(1e-15, digits!)).not.toBe(formatValue(2e-15, digits!));
  });

  it('falls back for changes smaller than fixed decimal precision', () => {
    expect(changeDigits(1e-15, 1e-15 + 1e-30)).toBeNull();
  });

  it('keeps metric readouts compact and marks unavailable values', () => {
    expect(formatMetricValue(1.23456, 2)).toBe('1.23');
    expect(formatMetricValue(1e-7, 2)).toBe('1e-7');
    expect(formatMetricValue(null)).toBe('—');
    expect(formatMetricValue(Number.NaN)).toBe('—');
  });

  it('derives slider precision from the step so keyboard steps never collapse', () => {
    expect(sliderPrecision(0, 10, 1)).toBe(0);
    expect(sliderPrecision(1e-7, 9e-7, 1e-7)).toBe(7);
    expect(sliderPrecision(0, 1, 0.25)).toBe(2);
    expect(sliderPrecision(1.00001, 2, 0.00001)).toBe(5);
  });

  it('formats slider ticks without binary noise or rows of zeros', () => {
    expect(formatSliderValue(1e-7, 1e-7)).toBe('1e-7');
    expect(formatSliderValue(5e-7, 1e-7)).toBe('5e-7');
    expect(formatSliderValue(0.5, 0.5)).toBe('0.5');
    expect(formatSliderValue(1.00002, 0.00001)).toBe('1.00002');
  });
});
