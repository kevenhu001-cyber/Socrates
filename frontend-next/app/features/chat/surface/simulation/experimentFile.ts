import { z } from 'zod';
import { downloadCsvRows } from '../../../../lib/download';
import { MAX_COMPARISONS, MAX_SCAN_POINTS, type SimulationFrame } from './protocol';

const values = z.record(z.string(), z.number());
const solver = z
  .object({
    method: z.enum(['rk4', 'rk45', 'sdirk2']),
    step: z.number().positive().max(1),
    rtol: z.number().min(1e-10).max(0.01),
    atol: z.number().min(1e-10).max(0.01),
  })
  .optional();
const time = z.number().nonnegative().max(300);

export const experimentFile = z.object({
  version: z.literal(1),
  kind: z.literal('socrates-experiment'),
  source: z.unknown(),
  values,
  time,
  density: z.union([z.literal(1), z.literal(2), z.literal(4)]),
  solver,
  comparisons: z
    .array(
      z.object({
        id: z.number().int().positive().max(1_000_000),
        label: z.string().max(220).optional(),
        values,
        solver,
      }),
    )
    .max(MAX_COMPARISONS)
    .refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length),
  scan: z
    .object({
      config: z.object({
        parameter: z.string(),
        view: z.number().int().min(0).max(7),
        metric: z.number().int().min(0).max(5),
        min: z.number(),
        max: z.number(),
        count: z.number().int().min(2).max(MAX_SCAN_POINTS),
      }),
      values,
      solver,
      time,
    })
    .optional(),
});

export type ExperimentFile = z.infer<typeof experimentFile>;

export function exportSimulation(
  title: string,
  frame: SimulationFrame,
  experiment: ExperimentFile,
) {
  const rows = [
    ['run', 'type', 'view', 'series', 'x', 'value', 'x_axis', 'y_axis', 'unit', 'time_s', 'detail'],
  ];
  const append = (
    name: string,
    time: number,
    views: Array<SimulationFrame['views'][number] | null>,
    settings: object,
    notes: string[],
  ) => {
    const at = String(time);
    rows.push([name, 'run', '', '', '', '', '', '', '', at, JSON.stringify(settings)]);
    for (const note of notes) rows.push([name, 'note', '', '', '', '', '', '', '', at, note]);
    for (const [index, view] of views.entries()) {
      if (view?.kind !== 'plot' && view?.kind !== 'metrics') continue;
      const label = view.label || String(index + 1);
      if (view.kind === 'metrics') {
        view.items.forEach((item, i) =>
          rows.push([
            name,
            'metric',
            label,
            item.label || String(i + 1),
            '',
            String(item.value ?? ''),
            '',
            '',
            item.unit ?? '',
            at,
            '',
          ]),
        );
      } else {
        view.curves.forEach((curve, i) =>
          curve.points.forEach(([x, y]) =>
            rows.push([
              name,
              'curve',
              label,
              curve.label || String(i + 1),
              String(x),
              String(y ?? ''),
              view.xLabel ?? '',
              view.yLabel ?? '',
              '',
              at,
              '',
            ]),
          ),
        );
      }
    }
  };
  append(
    'current',
    frame.time,
    frame.views,
    { values: experiment.values, solver: experiment.solver },
    frame.warnings.map(({ message }) => message),
  );
  for (const entry of experiment.comparisons) {
    const sampled = frame.comparisons.find(({ id }) => id === entry.id);
    const name = entry.label ?? `run-${entry.id}`;
    if (sampled && 'views' in sampled) {
      append(
        name,
        sampled.time,
        sampled.views,
        { values: entry.values, solver: entry.solver },
        sampled.warnings.map(({ message }) => message),
      );
    } else if (sampled) {
      rows.push([name, 'error', '', '', '', '', '', '', '', String(frame.time), sampled.error]);
    }
  }
  downloadCsvRows(title, rows);
}
