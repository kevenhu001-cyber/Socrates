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
  Curve,
  Pair,
  Point,
  RawSource,
  SampledView,
  SceneShape,
  SimulationFrame,
  SimulationReply,
  SimulationRequest,
} from './protocol';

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
let cachedKey = '';
let cachedRuntime: DemonstrationRuntime | null = null;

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
): PlotView {
  const { x, y } = axes(view, rt, time);
  const plot = view.kind === 'plot' ? view : undefined;
  const xScale = plot?.xScale;
  const yScale = plot?.yScale;
  if ((xScale === 'log' && x[0] <= 0) || (yScale === 'log' && y[0] <= 0))
    throw new Error('Logarithmic axes need positive bounds');
  const sliceY = plot?.sliceY === undefined ? 0 : read(rt, plot.sliceY, time);
  if (sliceY === null) throw new Error('Slice coordinate must be finite');
  const source: DemonstrationCurve[] =
    plot?.curves ?? [
      {
        expression: (view as DemonstrationTrajectory).vertical,
        color: (view as DemonstrationTrajectory).color,
      },
    ];
  const curves: Curve[] = source
    .filter((curve) => curve.interpolation !== 'stem')
    .map((curve) => {
      const count = Math.min(160, curve.samples ?? 121);
      const points: Point[] = [];
      const history = plot?.history;
      const lo = history ? Math.max(0, x[0]) : x[0];
      const hi = history ? Math.min(time, x[1]) : x[1];
      if (hi >= lo && (xScale !== 'log' || lo > 0)) {
        for (let i = 0; i < count; i++) {
          const f = i / (count - 1);
          const u =
            xScale === 'log'
              ? Math.exp(Math.log(lo) + f * (Math.log(hi) - Math.log(lo)))
              : lo + f * (hi - lo);
          const t = history ? u : !plot ? time * f : time;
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
      }
      return {
        label: curve.label,
        color: curve.color,
        dashed: curve.dashed,
        interpolation: curve.interpolation === 'stem' ? undefined : curve.interpolation,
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
    partial: curves.length !== source.length,
  };
}

function sampleScene(view: DemonstrationScene, rt: DemonstrationRuntime, time: number): SceneView {
  const { x, y } = axes(view, rt, time);
  const point = (pair: DemonstrationPoint): Pair | null => {
    const px = read(rt, pair[0], time);
    const py = read(rt, pair[1], time);
    return px != null && py != null && Math.abs(px) <= 1e9 && Math.abs(py) <= 1e9
      ? [px, py]
      : null;
  };
  const shapes: SceneShape[] = [];
  let partial = false;
  for (const object of view.objects) {
    if (object.kind === 'body') {
      const at = point(object.center);
      const radius = read(rt, object.radius, time);
      if (at && radius != null && radius > 0 && radius <= 1e9) {
        shapes.push({ kind: 'dot', at, radius, color: object.color, label: object.label });
      } else partial = true;
    } else if (object.kind === 'block') {
      const at = point(object.center);
      const w = read(rt, object.width, time);
      const h = read(rt, object.height, time);
      const a = read(rt, object.angle ?? 0, time);
      if (!at || w == null || h == null || a == null || w <= 0 || h <= 0 || w > 1e9 || h > 1e9) {
        partial = true;
        continue;
      }
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const corners: Pair[] = [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ];
      shapes.push({
        kind: 'path',
        points: corners.map(([dx, dy]): Pair => [
          at[0] + dx * cos - dy * sin,
          at[1] + dx * sin + dy * cos,
        ]),
        closed: true,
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
    } else if (object.kind === 'rod' || object.kind === 'spring' || object.kind === 'vector') {
      const a = point(object.from);
      const b = point(object.to);
      if (!a || !b) {
        partial = true;
        continue;
      }
      const vx = b[0] - a[0];
      const vy = b[1] - a[1];
      const length = Math.hypot(vx, vy);
      if (object.kind === 'spring' && length > 0) {
        const bend = Math.min(length / 10, (y[1] - y[0]) * 0.035);
        const points: Pair[] = [a];
        for (let i = 1; i < 16; i++) {
          const f = i / 16;
          const n = (i % 2 ? 1 : -1) * bend;
          points.push([a[0] + f * vx - (n * vy) / length, a[1] + f * vy + (n * vx) / length]);
        }
        points.push(b);
        shapes.push({ kind: 'path', points, color: object.color, label: object.label });
      } else {
        shapes.push({ kind: 'path', points: [a, b], color: object.color, label: object.label });
        if (object.kind === 'vector' && length > 0) {
          const s = Math.min(length / 3, (x[1] - x[0]) * 0.035) / length;
          shapes.push({
            kind: 'path',
            points: [
              [b[0] - s * vx + s * 0.5 * vy, b[1] - s * vy - s * 0.5 * vx],
              b,
              [b[0] - s * vx - s * 0.5 * vy, b[1] - s * vy + s * 0.5 * vx],
            ],
            color: object.color,
          });
        }
      }
    } else partial = true;
  }
  return { kind: 'scene', label: view.label, x, y, shapes, partial };
}

function sampleMetrics(view: DemonstrationMetrics, rt: DemonstrationRuntime, time: number): MetricsView {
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

function sampleView(view: DemonstrationView, rt: DemonstrationRuntime, time: number): SampledView {
  switch (view.kind) {
    case 'controls':
      return { kind: 'controls' };
    case 'field': {
      const work = sampleField(view, rt, time, false);
      let result = work.next();
      while (!result.done) result = work.next();
      return {
        kind: 'field', label: view.label, height: view.height, unit: view.unit,
        style: view.surfaceStyle ?? (view.presentation === 'isosurface' ? 'shaded' : undefined),
        sample: result.value,
      };
    }
    case 'plot':
    case 'trajectory': {
      const sampled = samplePlot(view, rt, time);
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

function frame(values: Record<string, number>, time: number): SimulationFrame {
  if (!program || !factory) throw new Error('Simulation is not initialized');
  const key = JSON.stringify(values);
  if (!cachedRuntime || cachedKey !== key) {
    const work = factory(values);
    let step = work.next();
    while (!step.done) step = work.next();
    cachedRuntime = step.value;
    cachedKey = key;
  }
  const runtime = cachedRuntime;
  const clamped = Math.max(0, Math.min(runtime.duration, time));
  const views: SampledView[] = [];
  for (const view of program.views ?? []) {
    runtime.resetBudget();
    try {
      views.push(sampleView(view, runtime, clamped));
    } catch (error) {
      views.push({
        kind: 'note',
        reason: 'failed',
        label: (view as { label?: string }).label,
        detail: (error instanceof Error ? error.message : String(error)).slice(0, 200),
      });
    }
  }
  let presets: SimulationFrame['presets'];
  try {
    presets = presetsOf(runtime);
  } catch {
    presets = [];
  }
  return {
    duration: runtime.duration,
    time: clamped,
    warnings: runtime.warnings.slice(0, 3),
    views,
    presets,
  };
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
  const authored = program as { title?: unknown; caption?: unknown };
  if (typeof authored.title === 'string') readyTitle = authored.title;
  if (typeof authored.caption === 'string') readyCaption = authored.caption;
}

port.onmessage = (event: MessageEvent<SimulationRequest>) => {
  const request = event.data;
  try {
    if (request.type === 'init') {
      init(request.source);
      port.postMessage({
        type: 'ready',
        parameters: program?.parameters ?? [],
        title: readyTitle,
        caption: readyCaption,
        controlsIndex: (program?.views ?? []).findIndex((view) => view.kind === 'controls'),
      } satisfies SimulationReply);
      return;
    }
    const result = frame(request.values ?? {}, request.time);
    const pixels = result.views.flatMap((view) => view.kind === 'field' && view.sample.pixels.byteLength
      ? [view.sample.pixels] : []);
    port.postMessage({ type: 'frame', id: request.id, frame: result }, pixels);
  } catch (error) {
    port.postMessage({
      type: 'error',
      id: request.type === 'frame' ? request.id : undefined,
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 300),
    } satisfies SimulationReply);
  }
};
