export function formatValue(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toFixed(digits));
  /* A nonzero value that rounds to zero reads as "0" — wrong data. Fall back
     to scientific notation unless the author explicitly asked for integer
     rounding (digits=0) on a not-so-tiny value. */
  return value !== 0 && rounded === 0 && (digits > 0 || Math.abs(value) < 1e-3)
    ? String(Number(value.toPrecision(4)))
    : String(rounded);
}

/** Shared metric formatting keeps the visible readout and hidden model context identical. */
export function formatMetricValue(value: number | null, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return formatValue(value, Math.max(0, Math.min(6, digits)));
}

/** Choose enough precision for a before/after prompt not to show identical values. */
export function changeDigits(before: number, after: number): number | null {
  for (const digits of [4, 6, 8, 10, 12]) {
    if (formatValue(before, digits) !== formatValue(after, digits)) return digits;
  }
  return null;
}

/** Decimal places a slider needs so its step never collapses to one value. */
export function sliderPrecision(...values: number[]): number {
  return Math.min(
    100,
    Math.max(
      0,
      ...values.map((value) => {
        const [base, exponent = '0'] = String(value).split('e');
        return (base?.split('.')[1]?.length ?? 0) - Number(exponent);
      }),
    ),
  );
}

/** Slider tick/readout text: compact for ordinary values, scientific for tiny ones. */
export function formatSliderValue(value: number, step: number): string {
  return formatValue(value, Math.max(4, Math.min(15, sliderPrecision(step, value))));
}
