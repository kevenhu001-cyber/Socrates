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
  parameters,
  time,
  playing,
  pipPinned,
}: Readonly<{
  frame: SimulationFrame | null;
  values: Record<string, number>;
  defaults: Record<string, number>;
  parameters: readonly DemonstrationParameter[];
  time: number;
  playing: boolean;
  pipPinned: boolean;
}>): string {
  const parts: string[] = [];
  if (frame?.duration)
    parts.push(
      `playback: ${playing ? 'playing' : 'paused'} at ${formatValue(time)}/${formatValue(frame.duration)} s`,
    );
  if (pipPinned)
    parts.push('display: floating PiP (parameter controls and secondary views hidden)');

  const metrics: string[] = [];
  for (const view of frame?.views ?? []) {
    if (view.kind !== 'metrics') continue;
    for (const item of view.items) {
      if (!item.label) continue;
      const unit = item.unit ? ` ${item.unit}` : '';
      metrics.push(`${item.label}: ${formatMetricValue(item.value, item.digits)}${unit}`);
    }
  }
  parts.push(...metrics.slice(0, 4));

  for (const parameter of parameters) {
    const initial = defaults[parameter.id];
    const current = values[parameter.id];
    if (typeof current !== 'number' || Object.is(current, initial)) continue;
    const unit = parameter.unit ? ` ${parameter.unit}` : '';
    const digits = changeDigits(initial, current);
    const currentText = digits == null ? String(current) : formatValue(current, digits);
    parts.push(`${parameter.label || parameter.id}: ${currentText}${unit}`);
  }
  return parts.slice(0, 7).join('; ');
}
