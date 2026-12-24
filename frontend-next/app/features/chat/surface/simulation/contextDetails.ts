import type { DemonstrationParameter } from '@socrates/core/demonstration';
import type { SimulationFrame } from './protocol';
import { changeDigits, formatMetricValue, formatValue } from './valueFormat';

/** Compact live state for the next provider turn. Keep user-visible readouts
 * ahead of control internals, and cap the list so one busy simulation cannot
 * crowd every other widget out of the hidden context. */
export function simulationContextDetails({
  frame,
  values,
  defaults,
  baseline,
  parameters,
  time,
  playing,
  pipPinned,
}: Readonly<{
  frame: SimulationFrame | null;
  values: Record<string, number>;
  defaults: Record<string, number>;
  baseline?: Record<string, number>;
  parameters: readonly DemonstrationParameter[];
  time: number;
  playing: boolean;
  pipPinned: boolean;
}>): string {
  const parts: string[] = [];
  if (frame?.duration) {
    const atEvent = frame.time === time ? frame.eventTimes.indexOf(time) : -1;
    const event = atEvent < 0 ? '' : ` (event ${atEvent + 1} of ${frame.eventTimes.length})`;
    parts.push(
      `playback: ${playing ? 'playing' : 'paused'} at ${formatValue(time, atEvent < 0 ? 4 : 6)}/${formatValue(frame.duration)} s${event}`,
    );
  }
  if (pipPinned)
    parts.push('display: floating PiP (parameter controls and secondary views hidden)');

  const metrics: string[] = [];
  for (const [viewIndex, view] of (frame?.views ?? []).entries()) {
    if (view.kind !== 'metrics') continue;
    const result = baseline ? frame?.comparisons.find((entry) => entry.id === 1) : undefined;
    const reference = result && 'views' in result ? result.views[viewIndex] : undefined;
    for (const [index, item] of view.items.entries()) {
      if (!item.label) continue;
      const unit = item.unit ? ` ${item.unit}` : '';
      const referenceItem = reference?.kind === 'metrics' ? reference.items[index] : undefined;
      const comparison = referenceItem
        ? ` (baseline ${formatMetricValue(referenceItem.value, item.digits)}${unit})`
        : '';
      metrics.push(
        `${item.label}: ${formatMetricValue(item.value, item.digits)}${unit}${comparison}`,
      );
    }
  }
  parts.push(...metrics.slice(0, 4));

  for (const parameter of parameters) {
    const initial = baseline?.[parameter.id] ?? defaults[parameter.id];
    const current = values[parameter.id];
    if (typeof current !== 'number' || Object.is(current, initial)) continue;
    const unit = parameter.unit ? ` ${parameter.unit}` : '';
    const digits = changeDigits(initial, current);
    const currentText = digits == null ? String(current) : formatValue(current, digits);
    const comparison = baseline
      ? ` (baseline ${digits == null ? initial : formatValue(initial, digits)}${unit})`
      : '';
    parts.push(`${parameter.label || parameter.id}: ${currentText}${unit}${comparison}`);
  }
  return parts.slice(0, 7).join('; ');
}
