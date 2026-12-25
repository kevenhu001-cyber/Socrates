import {
  normalizeDemonstrationProgram,
  demonstrationDomain,
  isDemonstrationBudgetError,
} from '@socrates/core/demonstrationLight';
import { compileDemonstrationRuntime } from '@socrates/core/demonstration';
import type {
  DemonstrationCurve,
  DemonstrationMetrics,
  DemonstrationPlot,
  DemonstrationPoint,
  DemonstrationProgram,
  DemonstrationRuntime,
  DemonstrationScene,
  DemonstrationTrajectory,
  DemonstrationValue,
  DemonstrationView,
} from '@socrates/core/demonstration';
import { physicsDemonstrationProgram } from '@socrates/core/physicsPrograms';
import { physicsModelDefinition } from '@socrates/core/physicsModelRegistry';
import { sampleField } from '@socrates/core/demonstrationFields/sampleField';
import type {
  ComparisonInput,
  Curve,
  Pair,
  ParameterValues,
  PlotDensity,
  Point,
  RawSource,
  SampledView,
  Scan2DInput,
  Scan2DPoint,
  ScanInput,
  ScanPoint,
  SceneShape,
  SimulationFrame,
  SimulationReply,
  SimulationRequest,
  SolverControls,
  SolverOptions,
} from './protocol';
import { MAX_COMPARISONS, MAX_SCAN_POINTS } from './protocol';
import { plotSamples } from './plotSamples';
import { scanAxis } from './scanMath';

/* The shared canonical compiler runs off the main thread: program lowering,
   solver runs and curve sampling are generator-chunked, and this worker drains
   each step fully before answering. The card only ever receives sampled views. */

const port = self as unknown as {
  onmessage: ((event: MessageEvent<SimulationRequest>) => void) | null;
  postMessage(reply: SimulationReply, transfer?: Transferable[]): void;
};

type PlotView = Extract<SampledView, { kind: 'plot' }>;
type SceneView = Extract<SampledView, { kind: 'scene' }>;
type MetricsView = Extract<SampledView, { kind: 'metrics' }>;

let program: DemonstrationProgram | null = null;
let factory: ReturnType<typeof compileDemonstrationRuntime> | null = null;
let readyTitle: string | undefined;
let readyCaption: string | undefined;
interface Run {
  key: string;
  runtime: DemonstrationRuntime;
  staticPlots: Map<number, SampledView>;
  density: PlotDensity;
  presets?: SimulationFrame['presets'];
}

let activeRun: Run | undefined;
const savedRuns = new Map<number, Run>();
const failedRuns = new Map<number, string>();
const solverFactories = new Map<string, ReturnType<typeof compileDemonstrationRuntime>>();

function getSolverControls(program: DemonstrationProgram): SolverControls | undefined {
  const d = program.dynamics;
  if (
    !d?.initial ||
    !d.derivatives ||
    d.spatial ||
    d.coupledFields ||
    d.mechanics ||
    d.reactionNetwork ||
    d.stateSpace ||
    d.circuit
  )
    return undefined;
  const size = Object.keys(d.initial).length;
  const methods: SolverControls['methods'] = ['rk45'];
  if (size <= 8) methods.push('sdirk2');
  if (size <= 6 && d.duration <= 30 && !d.events && !d.algebraic && !d.massMatrix)
    methods.unshift('rk4');
  return {
    defaults: {
      method: d.method === 'sdirk2' || d.method === 'rk45' ? d.method : 'rk4',
      step: d.step,
      rtol: d.rtol ?? 1e-6,
      atol: d.atol ?? 1e-9,
    },
    methods,
    duration: d.duration,
  };
}

function solverFactory(options?: SolverOptions) {
  if (!factory || !program) throw new Error('Simulation is not initialized');
  if (!options) return factory;
  const key = JSON.stringify(options);
  const cached = solverFactories.get(key);
  if (cached) return cached;
  const controls = getSolverControls(program);
  if (!controls?.methods.includes(options.method))
    throw new Error('Solver is incompatible with this model');
  const { method, step, rtol, atol } = options;
  const compiled = compileDemonstrationRuntime({
    ...program,
    dynamics: {
      ...program.dynamics,
      method,
      step,
      rtol: method === 'rk4' ? undefined : rtol,
      atol: method === 'rk4' ? undefined : atol,
    },
  });
  if (solverFactories.size >= MAX_COMPARISONS + 1) {
    const oldest = solverFactories.keys().next().value;
    if (oldest !== undefined) solverFactories.delete(oldest);
  }
  solverFactories.set(key, compiled);
  return compiled;
}

function prepareRun(values: ParameterValues, options?: SolverOptions, previous?: Run): Run {
  const key = JSON.stringify([values, options]);
  if (previous?.key === key) return previous;
  const work = solverFactory(options)(values);
  let step = work.next();
  while (!step.done) step = work.next();
  return { key, runtime: step.value, staticPlots: new Map(), density: 1 };
}

function isStaticPlot(view: DemonstrationView, runtime: DemonstrationRuntime): boolean {
  if (view.kind !== 'plot' || view.history) return false;
  const expressions = [
    ...view.x,
    ...view.y,
    view.sliceY ?? 0,
    ...view.curves.map((curve) => curve.expression),
    ...(view.markers ?? []).flatMap((marker) => [marker.x, marker.y]),
  ];
  return expressions.every((expression) => (runtime.dependencies(expression) & 4) === 0);
}

function read(
  rt: DemonstrationRuntime,
  expression: DemonstrationValue,
  t: number,
  x = 0,
  y = 0,
): number | null {
  try {
    const n = rt.evaluate(expression, t, x, y);
    return Number.isFinite(n) ? n : null;
  } catch (error) {
    if (isDemonstrationBudgetError(error)) throw error;
    return null;
  }
}

function axes(
  view: DemonstrationPlot | DemonstrationTrajectory | DemonstrationScene,
  rt: DemonstrationRuntime,
  time: number,
): { x: Pair; y: Pair } {
  return {
    x: demonstrationDomain(view.x, rt, time),
    y: demonstrationDomain(view.y, rt, time),
  };
}

function samplePlot(
  view: DemonstrationPlot | DemonstrationTrajectory,
  rt: DemonstrationRuntime,
  time: number,
  density: PlotDensity,
): PlotView {
  const { x, y } = axes(view, rt, time);
  const plot = view.kind === 'plot' ? view : undefined;
  const xScale = plot?.xScale;
  const yScale = plot?.yScale;
  if ((xScale === 'log' && x[0] <= 0) || (yScale === 'log' && y[0] <= 0))
    throw new Error('Logarithmic axes need positive bounds');
  const sliceY = plot?.sliceY === undefined ? 0 : read(rt, plot.sliceY, time);
  if (sliceY === null) throw new Error('Slice coordinate must be finite');
  const source: DemonstrationCurve[] = plot?.curves ?? [
    {
      expression: (view as DemonstrationTrajectory).vertical,
      color: (view as DemonstrationTrajectory).color,
    },
  ];
  const curves: Curve[] = source.map((curve) => {
    const discrete = curve.interpolation === 'points' || curve.interpolation === 'stem';
    const count = (curve.samples ?? 121) * (discrete ? 1 : density);
    const points: Point[] = [];
    const history = plot?.history;
    const lo = history ? Math.max(0, x[0]) : x[0];
    const hi = history ? Math.min(time, x[1]) : x[1];
    const coordinates = plot
      ? plotSamples(
          lo,
          hi,
          count,
          xScale === 'log',
          history && !discrete ? rt.eventTimes : undefined,
        )
      : plotSamples(0, time, count, false);
    for (const u of coordinates) {
      const t = history || !plot ? u : time;
      const px = plot ? u : read(rt, (view as DemonstrationTrajectory).horizontal, t);
      if (px == null || Math.abs(px) > 1e9) {
        /* A trajectory gap keeps the last known x so the trace does not
             jump back to the axis origin between invalid samples. */
        if (!plot) {
          const previous = points.at(-1);
          if (previous) points.push([previous[0], null]);
        }
        continue;
      }
      const py = read(rt, curve.expression, t, px, sliceY);
      points.push([
        px,
        py == null || Math.abs(py) > 1e9 || (yScale === 'log' && py <= 0) ? null : py,
      ]);
    }
    return {
      label: curve.label,
      color: curve.color,
      dashed: curve.dashed,
      interpolation: curve.interpolation,
      live: (Boolean(history) && time === hi) || !plot,
      points,
    };
  });
  const markers = (plot?.markers ?? []).flatMap(({ x: mx, y: my, label, color }) => {
    const px = read(rt, mx, time);
    const py = read(rt, my, time);
    const at: Pair = [px ?? NaN, py ?? NaN];
    return at.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e9) &&
      !(xScale === 'log' && at[0] <= 0) &&
      !(yScale === 'log' && at[1] <= 0)
      ? [{ label, color, at }]
      : [];
  });
  return {
    kind: 'plot',
    label: view.label,
    x,
    y,
    xLabel: view.xLabel,
    yLabel: view.yLabel,
    xScale,
    yScale,
    curves,
    markers,
    partial:
      markers.length !== (plot?.markers?.length ?? 0) ||
      curves.some((curve) => curve.points.length > 0 && curve.points.every(([, v]) => v === null)),
  };
}

function sampleScene(view: DemonstrationScene, rt: DemonstrationRuntime, time: number): SceneView {
  const { x, y } = axes(view, rt, time);
  const point = (pair: DemonstrationPoint): Pair | null => {
    const px = read(rt, pair[0], time);
    const py = read(rt, pair[1], time);
    return px != null && py != null && Math.abs(px) <= 1e9 && Math.abs(py) <= 1e9 ? [px, py] : null;
  };
  const positiveSize = (expression: DemonstrationValue): number | null => {
    const value = read(rt, expression, time);
    return value != null && value > 0 && value <= 1e9 ? value : null;
  };
  const shapes: SceneShape[] = [];
  let partial = false;
  for (const object of view.objects) {
    if (object.kind === 'body' || object.kind === 'cell' || object.kind === 'atom') {
      const at = point(object.center);
      const radius = positiveSize(object.radius);
      if (!at || radius == null) {
        partial = true;
        continue;
      }
      if (object.kind === 'atom')
        shapes.push({
          kind: 'atom',
          at,
          radius,
          element: object.element,
          color: object.color,
          label: object.label,
        });
      else
        shapes.push({
          kind: object.kind,
          at,
          radius,
          color: object.color,
          label: object.label,
        });
    } else if (object.kind === 'block') {
      const at = point(object.center);
      const width = positiveSize(object.width);
      const height = positiveSize(object.height);
      const angle = read(rt, object.angle ?? 0, time);
      if (!at || width == null || height == null || angle == null) {
        partial = true;
        continue;
      }
      shapes.push({
        kind: 'block',
        at,
        width,
        height,
        angle,
        color: object.color,
        label: object.label,
      });
    } else if (object.kind === 'path') {
      const sampled = object.points.map(point);
      if (sampled.length >= 2 && sampled.every((p) => p !== null)) {
        shapes.push({
          kind: 'path',
          points: sampled as Pair[],
          closed: object.closed,
          dashed: object.dashed,
          color: object.color,
          label: object.label,
        });
      } else partial = true;
    } else {
      const from = point(object.from);
      const to = point(object.to);
      if (!from || !to || Math.hypot(to[0] - from[0], to[1] - from[1]) <= 1e-9) {
        partial = true;
        continue;
      }
      shapes.push({
        kind: object.kind,
        from,
        to,
        color: object.color,
        label: object.label,
      });
    }
  }
  return { kind: 'scene', label: view.label, x, y, shapes, partial };
}

function sampleMetrics(
  view: DemonstrationMetrics,
  rt: DemonstrationRuntime,
  time: number,
): MetricsView {
  return {
    kind: 'metrics',
    label: view.label,
    items: view.values.map((item) => ({
      label: item.label,
      value: read(rt, item.expression, time),
      unit: item.unit,
      digits: item.digits,
    })),
  };
}

function sampleView(
  view: DemonstrationView,
  rt: DemonstrationRuntime,
  time: number,
  density: PlotDensity,
): SampledView {
  switch (view.kind) {
    case 'controls':
      return { kind: 'controls' };
    case 'field': {
      const work = sampleField(view, rt, time, false);
      let result = work.next();
      while (!result.done) result = work.next();
      return {
        kind: 'field',
        label: view.label,
        height: view.height,
        unit: view.unit,
        style: view.surfaceStyle ?? (view.presentation === 'isosurface' ? 'shaded' : undefined),
        sample: result.value,
      };
    }
    case 'plot':
    case 'trajectory': {
      const sampled = samplePlot(view, rt, time, density);
      const hasData =
        sampled.markers.length > 0 ||
        sampled.curves.some((curve) => curve.points.some((point) => point[1] !== null));
      /* A trajectory or history plot at t = 0 legitimately has no movement
         yet: keep its axes and zero-length series instead of a data note. */
      const keepAxes =
        !hasData &&
        (view.kind === 'trajectory' || (view.kind === 'plot' && Boolean(view.history))) &&
        time === 0;
      if (!hasData && !keepAxes) {
        return { kind: 'note', reason: 'empty', label: view.label ?? sampled.label };
      }
      return sampled;
    }
    case 'scene':
      return sampleScene(view, rt, time);
    case 'metrics':
      return sampleMetrics(view, rt, time);
    default:
      return { kind: 'note', reason: 'partialScene', label: (view as { label?: string }).label };
  }
}

function presetsOf(rt: DemonstrationRuntime): SimulationFrame['presets'] {
  const list = program?.presets;
  if (!Array.isArray(list) || !list.length) return [];
  const parameters = program?.parameters ?? [];
  return list.map((preset) => {
    const entries = preset.values ? Object.entries(preset.values) : [];
    if (!entries.length) return { label: preset.label };
    const values: Record<string, number> = {};
    let valid = true;
    rt.resetBudget();
    try {
      for (const [key, expression] of entries) {
        const value = read(rt, expression, 0);
        const parameter = parameters.find((item) => item.id === key);
        if (value == null || !parameter || value < parameter.min || value > parameter.max) {
          valid = false;
          break;
        }
        values[key] = value;
      }
    } catch {
      valid = false;
    }
    /* A preset that cannot resolve keeps its label but loses its values, so
       the card can render it disabled instead of applying a partial map. */
    return valid ? { label: preset.label, values } : { label: preset.label };
  });
}

function sampleRunView(
  run: Run,
  view: DemonstrationView,
  index: number,
  time: number,
): SampledView {
  const cached = run.staticPlots.get(index);
  if (cached) return cached;
  run.runtime.resetBudget();
  try {
    const cacheable = isStaticPlot(view, run.runtime);
    const sampled = sampleView(view, run.runtime, time, run.density);
    if (cacheable) run.staticPlots.set(index, sampled);
    return sampled;
  } catch (error) {
    return {
      kind: 'note',
      reason: 'failed',
      label: 'label' in view ? view.label : undefined,
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 200),
    };
  }
}

function setPlotDensity(run: Run, density: PlotDensity) {
  if (run.density === density) return;
  run.density = density;
  run.staticPlots.clear();
}

function frame(
  values: ParameterValues,
  time: number,
  density: PlotDensity,
  comparisons: ComparisonInput[],
  solver?: SolverOptions,
): SimulationFrame {
  if (!program) throw new Error('Simulation is not initialized');
  const run = prepareRun(values, solver, activeRun);
  activeRun = run;
  setPlotDensity(run, density);
  const runtime = run.runtime;
  const clamped = Math.max(0, Math.min(runtime.duration, time));
  const views = program.views.map((view, index) => sampleRunView(run, view, index, clamped));
  const requested = comparisons.slice(0, MAX_COMPARISONS);
  for (const id of savedRuns.keys()) {
    if (!requested.some((entry) => entry.id === id)) savedRuns.delete(id);
  }
  for (const id of failedRuns.keys()) {
    if (!requested.some((entry) => entry.id === id)) failedRuns.delete(id);
  }
  const results = requested.map(({ id, values, solver }) => {
    const failure = failedRuns.get(id);
    if (failure !== undefined) return { id, error: failure };
    try {
      const reference = prepareRun(values, solver, savedRuns.get(id) ?? run);
      savedRuns.set(id, reference);
      setPlotDensity(reference, density);
      const referenceTime = Math.min(reference.runtime.duration, clamped);
      return {
        id,
        time: referenceTime,
        warnings: reference.runtime.warnings.slice(0, 3),
        views: program!.views.map((view, index) => {
          if (view.kind !== 'plot' && view.kind !== 'trajectory' && view.kind !== 'metrics')
            return null;
          return reference === run
            ? views[index]!
            : sampleRunView(reference, view, index, referenceTime);
        }),
      };
    } catch (error) {
      const detail = (error instanceof Error ? error.message : String(error)).slice(0, 180);
      failedRuns.set(id, detail);
      return { id, error: detail };
    }
  });
  return {
    duration: runtime.duration,
    time: clamped,
    eventTimes: runtime.eventTimes ?? [],
    diagnostics: program.diagnostics || solver ? runtime.diagnostics : undefined,
    warnings: runtime.warnings.slice(0, 3),
    views,
    comparisons: results,
    presets: (run.presets ??= presetsOf(runtime)),
  };
}

type ScanCacheEntry = { points: ScanPoint[] } | { points: Scan2DPoint[] };
const scanCache = new Map<string, ScanCacheEntry>();
const SCAN_CACHE_LIMIT = 8;

function stableKey(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableKey).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(
          (key) => JSON.stringify(key) + ':' + stableKey((value as Record<string, unknown>)[key]),
        )
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}

function readCache<T>(key: string): T | undefined {
  const entry = scanCache.get(key);
  if (!entry) return undefined;
  /* Refresh recency so the last few experiments stay instant to replay. */
  scanCache.delete(key);
  scanCache.set(key, entry);
  return entry.points as T;
}

function writeCache(key: string, points: ScanPoint[] | Scan2DPoint[]) {
  if (scanCache.size >= SCAN_CACHE_LIMIT) {
    const oldest = scanCache.keys().next().value;
    if (oldest !== undefined) scanCache.delete(oldest);
  }
  scanCache.set(key, { points } as ScanCacheEntry);
}

function validScanRange(
  min: number,
  max: number,
  count: number,
  parameter: { min: number; max: number },
) {
  return (
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    min < max &&
    min >= parameter.min &&
    max <= parameter.max &&
    Number.isInteger(count) &&
    count >= 2 &&
    count <= MAX_SCAN_POINTS
  );
}

function scan1d(
  { config, values, solver, time }: ScanInput,
  progress?: (done: number, total: number) => void,
): { points: ScanPoint[]; cached: boolean } {
  const parameter = program?.parameters?.find((entry) => entry.id === config.parameter);
  const view = program?.views[config.view];
  const item = view?.kind === 'metrics' ? view.values[config.metric] : undefined;
  const { min, max, count } = config;
  if (!parameter || !item || !validScanRange(min, max, count, parameter)) {
    throw new Error('Invalid parameter scan range, count or metric');
  }
  const key = 'scan:' + stableKey({ config, values, solver: solver ?? null, time });
  const cached = readCache<ScanPoint[]>(key);
  if (cached) return { points: cached, cached: true };
  const execute = solverFactory(solver);
  const axis = scanAxis(min, max, count);
  const results: ScanPoint[] = [];
  for (let i = 0; i < axis.length; i++) {
    const x = axis[i]!;
    try {
      const work = execute({ ...values, [parameter.id]: x });
      let step = work.next();
      while (!step.done) step = work.next();
      const runtime = step.value;
      const at = Math.min(runtime.duration, Math.max(0, time));
      runtime.resetBudget();
      const value = read(runtime, item.expression, at);
      const note = runtime.warnings[0]?.message;
      results.push({ x, time: at, value, note });
    } catch (error) {
      results.push({
        x,
        time,
        value: null,
        note: (error instanceof Error ? error.message : String(error)).slice(0, 180),
      });
    }
    progress?.(i + 1, axis.length);
  }
  writeCache(key, results);
  return { points: results, cached: false };
}

function scan2d(
  { config, values, solver, time }: Scan2DInput,
  progress?: (done: number, total: number) => void,
): { points: Scan2DPoint[]; cached: boolean } {
  const xParameter = program?.parameters?.find((entry) => entry.id === config.xParameter);
  const yParameter = program?.parameters?.find((entry) => entry.id === config.yParameter);
  const view = program?.views[config.view];
  const item = view?.kind === 'metrics' ? view.values[config.metric] : undefined;
  if (
    !xParameter ||
    !yParameter ||
    xParameter.id === yParameter.id ||
    !item ||
    !validScanRange(config.xMin, config.xMax, config.xCount, xParameter) ||
    !validScanRange(config.yMin, config.yMax, config.yCount, yParameter)
  ) {
    throw new Error('Invalid 2D parameter scan range, count or metric');
  }
  const key = 'scan2d:' + stableKey({ config, values, solver: solver ?? null, time });
  const cached = readCache<Scan2DPoint[]>(key);
  if (cached) return { points: cached, cached: true };
  const execute = solverFactory(solver);
  const xs = scanAxis(config.xMin, config.xMax, config.xCount);
  const ys = scanAxis(config.yMin, config.yMax, config.yCount);
  const total = xs.length * ys.length;
  const results: Scan2DPoint[] = [];
  let done = 0;
  /* Row-major order: y ascending on the outside, x ascending within a row. */
  for (const y of ys) {
    for (const x of xs) {
      try {
        const work = execute({ ...values, [xParameter.id]: x, [yParameter.id]: y });
        let step = work.next();
        while (!step.done) step = work.next();
        const runtime = step.value;
        const at = Math.min(runtime.duration, Math.max(0, time));
        runtime.resetBudget();
        const value = read(runtime, item.expression, at);
        const note = runtime.warnings[0]?.message;
        results.push({ x, y, time: at, value, note });
      } catch (error) {
        results.push({
          x,
          y,
          time,
          value: null,
          note: (error instanceof Error ? error.message : String(error)).slice(0, 180),
        });
      }
      done += 1;
      progress?.(done, total);
    }
  }
  writeCache(key, results);
  return { points: results, cached: false };
}

function init(source: RawSource) {
  let raw: unknown;
  if (source.kind === 'physics') {
    raw = physicsDemonstrationProgram(source.scene, source.parameters);
    if (!raw) throw new Error('Unknown physics scene');
    const model = physicsModelDefinition(source.scene);
    readyTitle = model?.title || undefined;
    readyCaption = model?.assumption;
  } else {
    raw = source.program;
  }
  const candidate = normalizeDemonstrationProgram(raw);
  /* The compiler validates and lowers the candidate; only after it accepts
     the input do we trust the normalized shape for view metadata. */
  const compiled = compileDemonstrationRuntime(candidate);
  program = candidate as DemonstrationProgram;
  factory = compiled;
  scanCache.clear();
  const authored = program as { title?: unknown; caption?: unknown };
  if (typeof authored.title === 'string') readyTitle = authored.title;
  if (typeof authored.caption === 'string') readyCaption = authored.caption;
}

port.onmessage = (event: MessageEvent<SimulationRequest>) => {
  const request = event.data;
  const requestId = 'id' in request ? request.id : undefined;
  try {
    if (request.type === 'init') {
      init(request.source);
      port.postMessage({
        type: 'ready',
        parameters: program?.parameters ?? [],
        title: readyTitle,
        caption: readyCaption,
        controlsIndex: (program?.views ?? []).findIndex((view) => view.kind === 'controls'),
        scanMetrics: (program?.views ?? []).flatMap((view, index) =>
          view.kind === 'metrics'
            ? view.values.map(({ label, unit }, metric) => ({ view: index, metric, label, unit }))
            : [],
        ),
        solverControls: program ? getSolverControls(program) : undefined,
        canAdjustPlotDensity: (program?.views ?? []).some(
          (view) =>
            view.kind === 'trajectory' ||
            (view.kind === 'plot' &&
              view.curves.some(
                (curve) => curve.interpolation !== 'stem' && curve.interpolation !== 'points',
              )),
        ),
      } satisfies SimulationReply);
      return;
    }
    if (request.type === 'scan') {
      const started = performance.now();
      const result = scan1d(request, (done, total) =>
        port.postMessage({ type: 'scan-progress', id: request.id, done, total }),
      );
      port.postMessage({
        type: 'scan',
        id: request.id,
        points: result.points,
        elapsedMs: result.cached ? 0 : Math.round((performance.now() - started) * 10) / 10,
        cached: result.cached,
      } satisfies SimulationReply);
      return;
    }
    if (request.type === 'scan2d') {
      const started = performance.now();
      const result = scan2d(request, (done, total) =>
        port.postMessage({ type: 'scan-progress', id: request.id, done, total }),
      );
      port.postMessage({
        type: 'scan2d',
        id: request.id,
        points: result.points,
        elapsedMs: result.cached ? 0 : Math.round((performance.now() - started) * 10) / 10,
        cached: result.cached,
      } satisfies SimulationReply);
      return;
    }
    const result = frame(
      request.values,
      request.time,
      request.density,
      request.comparisons,
      request.solver,
    );
    const pixels = result.views.flatMap((view) =>
      view.kind === 'field' && view.sample.pixels.byteLength ? [view.sample.pixels] : [],
    );
    port.postMessage({ type: 'frame', id: request.id, frame: result }, pixels);
  } catch (error) {
    port.postMessage({
      type: 'error',
      id: requestId,
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 300),
    } satisfies SimulationReply);
  }
};
