const MAX_POINTS = 2049;

/** Include both sides of solver events. Without these samples a line chart
    turns a state reset into a ramp between two unrelated grid samples. */
export function plotSamples(
  min: number,
  max: number,
  count: number,
  logarithmic: boolean,
  events: readonly number[] = [],
): number[] {
  if (max < min || (logarithmic && min <= 0)) return [];
  if (max === min) return [min];

  const crossings = events.filter((time) => time > min && time <= max);
  const gridCount = Math.min(count, MAX_POINTS - crossings.length * 2);
  const start = logarithmic ? Math.log(min) : min;
  const span = (logarithmic ? Math.log(max) : max) - start;
  const samples = [min];
  for (let i = 1; i < gridCount - 1; i++) {
    const point = start + (i / (gridCount - 1)) * span;
    samples.push(logarithmic ? Math.exp(point) : point);
  }
  samples.push(max);
  if (!crossings.length) return samples;

  for (const time of crossings) {
    const before = time - Math.max(Number.MIN_VALUE, Math.abs(time) * Number.EPSILON);
    if (before > min) samples.push(before);
    samples.push(time);
  }
  return Array.from(new Set(samples)).sort((a, b) => a - b);
}
