export function formatValue(value: number, digits = 4): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(digits))) : String(value);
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
