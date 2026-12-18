export function formatValue(value: number, digits = 4): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(digits))) : String(value);
}

/** Choose enough precision for a before/after prompt not to show identical values. */
export function changeDigits(before: number, after: number): number | null {
  for (const digits of [4, 6, 8, 10, 12]) {
    if (formatValue(before, digits) !== formatValue(after, digits)) return digits;
  }
  return null;
}
