import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { z } from 'zod';
import { downloadCsvRows } from '../../../../lib/download';
import {
  MAX_COMPARISONS,
  MAX_SCAN_POINTS,
  type RawSource,
  type Scan2DInput,
  type ScanInput,
  type ScanMetric,
  type SimulationFrame,
  type SolverControls,
} from './protocol';

export const EXPERIMENT_ARTIFACT_TYPE = 'socrates-experiment';
export const EXPERIMENT_FILE_VERSION = 2;
const MAX_EXPERIMENT_BYTES = 400_000;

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
const density = z.union([z.literal(1), z.literal(2), z.literal(4)]);
const source = z.union([
  z.object({
    kind: z.literal('physics'),
    scene: z.string().min(1).max(200),
    parameters: z.record(z.string(), z.unknown()),
  }),
  z.object({
    kind: z.literal('demonstration'),
    program: z.unknown(),
  }),
]);
const scan1d = z.object({
  config: z.object({
    parameter: z.string().min(1).max(64),
    view: z.number().int().min(0).max(7),
    metric: z.number().int().min(0).max(5),
    min: z.number(),
    max: z.number(),
    count: z.number().int().min(2).max(MAX_SCAN_POINTS),
  }),
  values,
  solver,
  time,
});
const scan2d = z.object({
  config: z.object({
    xParameter: z.string().min(1).max(64),
    yParameter: z.string().min(1).max(64),
    view: z.number().int().min(0).max(7),
    metric: z.number().int().min(0).max(5),
    xMin: z.number(),
    xMax: z.number(),
    xCount: z.number().int().min(2).max(MAX_SCAN_POINTS),
    yMin: z.number(),
    yMax: z.number(),
    yCount: z.number().int().min(2).max(MAX_SCAN_POINTS),
  }),
  values,
  solver,
  time,
});

export const experimentFile = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  kind: z.literal(EXPERIMENT_ARTIFACT_TYPE),
  source,
  values,
  time,
  density,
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
  scan: scan1d.optional(),
  scan2d: scan2d.optional(),
  scanMode: z.enum(['1d', '2d']).optional(),
});

export type ExperimentFile = Omit<z.infer<typeof experimentFile>, 'source' | 'scan' | 'scan2d'> & {
  source: RawSource;
  scan?: ScanInput;
  scan2d?: Scan2DInput;
};

/** Parse a saved file, artifact source or pasted JSON. Version 1 files remain
 * valid and simply have no 2D scan. */
export function parseExperimentText(text: string): ExperimentFile | null {
  if (!text || text.length > MAX_EXPERIMENT_BYTES) return null;
  try {
    const result = experimentFile.safeParse(JSON.parse(text));
    return result.success ? (result.data as ExperimentFile) : null;
  } catch {
    return null;
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key]),
        )
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}

/** Compare model sources semantically so key order from a fresh generation
 * does not prevent restoring an experiment into the matching simulation. */
export function sameSource(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Extract the token from a shared experiment link (`/a/:token`). */
export function extractExperimentShareToken(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('{')) return null;
  const match = /(?:^|[/\s])a\/([A-Za-z0-9_-]{8,200})(?=[/?#\s]|$)/.exec(trimmed);
  return match?.[1] ?? null;
}

/** Whether a parsed experiment can be restored inside a model with the given
 * parameters, metrics and solver support. */
export function experimentFitsModel(
  experiment: ExperimentFile,
  parameters: readonly DemonstrationParameter[],
  metrics: readonly ScanMetric[],
  solverControls?: SolverControls,
): boolean {
  const byId = new Map(parameters.map((parameter) => [parameter.id, parameter]));
  const validValues = (entries: Record<string, number>) =>
    Object.entries(entries).every(([id, value]) => {
      const parameter = byId.get(id);
      return Boolean(
        parameter && Number.isFinite(value) && value >= parameter.min && value <= parameter.max,
      );
    });
  const validSolver = (option: ExperimentFile['solver']) =>
    !option || Boolean(solverControls?.methods.includes(option.method));
  const validMetric = (config: { view: number; metric: number }) =>
    metrics.some((entry) => entry.view === config.view && entry.metric === config.metric);
  const validRange = (
    min: number,
    max: number,
    count: number,
    parameter: DemonstrationParameter | undefined,
  ) =>
    Boolean(
      parameter &&
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min < max &&
      min >= parameter.min &&
      max <= parameter.max &&
      Number.isInteger(count) &&
      count >= 2 &&
      count <= MAX_SCAN_POINTS,
    );

  const validScan1 = (scan: ScanInput | undefined) => {
    if (!scan) return true;
    const { config } = scan;
    return (
      validValues(scan.values) &&
      validSolver(scan.solver) &&
      validMetric(config) &&
      validRange(config.min, config.max, config.count, byId.get(config.parameter))
    );
  };
  const validScan2 = (scan: Scan2DInput | undefined) => {
    if (!scan) return true;
    const { config } = scan;
    return (
      validValues(scan.values) &&
      validSolver(scan.solver) &&
      validMetric(config) &&
      config.xParameter !== config.yParameter &&
      validRange(config.xMin, config.xMax, config.xCount, byId.get(config.xParameter)) &&
      validRange(config.yMin, config.yMax, config.yCount, byId.get(config.yParameter))
    );
  };

  return (
    validValues(experiment.values) &&
    validSolver(experiment.solver) &&
    experiment.comparisons.every(
      (entry) => validValues(entry.values) && validSolver(entry.solver),
    ) &&
    validScan1(experiment.scan) &&
    validScan2(experiment.scan2d)
  );
}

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
