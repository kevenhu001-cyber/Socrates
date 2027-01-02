import type {
  DemonstrationCurve,
  DemonstrationDiagnostics,
  DemonstrationObject,
  DemonstrationField,
  DemonstrationParameter,
  DemonstrationWarning,
} from '@socrates/core/demonstration';
import type { FieldSample } from '@socrates/core/demonstrationFields/sampleField';

/* Wire format between the surface card and its dedicated worker. The worker
   owns the shared demonstration compiler; the card only ever sees sampled,
   already-evaluated views — no expressions cross back to the main thread. */

export type Pair = [number, number];
export type Point = [number, number | null];
export type ParameterValues = Record<string, number>;
export type PlotDensity = 1 | 2 | 4;
export type SolverMethod = 'rk4' | 'rk45' | 'sdirk2';
export type SolverOptions = { method: SolverMethod; step: number; rtol: number; atol: number };
export type SolverControls = { defaults: SolverOptions; methods: SolverMethod[]; duration: number };
export type ComparisonInput = {
  id: number;
  label?: string;
  values: ParameterValues;
  solver?: SolverOptions;
};
export const MAX_COMPARISONS = 4;
export const MAX_SCAN_POINTS = 9;
export type ScanConfig = {
  parameter: string;
  view: number;
  metric: number;
  min: number;
  max: number;
  count: number;
};
export type ScanInput = {
  config: ScanConfig;
  values: ParameterValues;
  solver?: SolverOptions;
  time: number;
};
export type ScanPoint = { x: number; time: number; value: number | null; note?: string };
export type ScanMode = '1d' | '2d';
export type Scan2DConfig = {
  xParameter: string;
  yParameter: string;
  view: number;
  metric: number;
  xMin: number;
  xMax: number;
  xCount: number;
  yMin: number;
  yMax: number;
  yCount: number;
};
export type Scan2DInput = {
  config: Scan2DConfig;
  values: ParameterValues;
  solver?: SolverOptions;
  time: number;
};
export type Scan2DPoint = {
  x: number;
  y: number;
  time: number;
  value: number | null;
  note?: string;
};
export type ScanMetric = { view: number; metric: number; label?: string; unit?: string };

export type RawSource =
  | { kind: 'physics'; scene: string; parameters: Record<string, unknown> }
  | { kind: 'demonstration'; program: unknown };

export type SimulationRequest =
  | { type: 'init'; source: RawSource }
  | ({ type: 'scan'; id?: number } & ScanInput)
  | ({ type: 'scan2d'; id?: number } & Scan2DInput)
  | {
      type: 'frame';
      id: number;
      values: ParameterValues;
      comparisons: ComparisonInput[];
      solver?: SolverOptions;
      time: number;
      density: PlotDensity;
    };

export type Curve = {
  label?: string;
  color?: string;
  interpolation?: DemonstrationCurve['interpolation'];
  dashed?: boolean;
  live?: boolean;
  points: Point[];
};

type SceneColor = DemonstrationObject['color'];

/* Scene shapes are evaluated semantic objects, not renderer-specific line
   soup. The React layer owns glyph geometry, label placement and theme ink so
   a model only authors the scientific content and endpoints. */
export type SceneShape =
  | { kind: 'body'; at: Pair; radius: number; label?: string; color?: SceneColor }
  | { kind: 'cell'; at: Pair; radius: number; label?: string; color?: SceneColor }
  | {
      kind: 'atom';
      at: Pair;
      radius: number;
      element: string;
      label?: string;
      color?: SceneColor;
    }
  | {
      kind: 'block';
      at: Pair;
      width: number;
      height: number;
      angle: number;
      label?: string;
      color?: SceneColor;
    }
  | {
      kind: 'path';
      points: Pair[];
      closed?: boolean;
      dashed?: boolean;
      label?: string;
      color?: SceneColor;
    }
  | {
      kind:
        | 'rod'
        | 'spring'
        | 'vector'
        | 'resistor'
        | 'capacitor'
        | 'inductor'
        | 'voltageSource'
        | 'acSource'
        | 'currentSource'
        | 'dimension'
        | 'pin'
        | 'roller'
        | 'ground'
        | 'battery'
        | 'diode'
        | 'led'
        | 'photodiode'
        | 'zenerDiode'
        | 'switch'
        | 'fuse'
        | 'lamp'
        | 'ammeter'
        | 'voltmeter'
        | 'potentiometer'
        | 'variableResistor'
        | 'variableCapacitor'
        | 'transformer'
        | 'amplifier'
        | 'wall'
        | 'damper'
        | 'pulley'
        | 'convexLens'
        | 'concaveLens'
        | 'prism'
        | 'mirror'
        | 'curvedMirror'
        | 'bond'
        | 'doubleBond'
        | 'tripleBond'
        | 'dativeBond'
        | 'reactionArrow'
        | 'reversibleArrow'
        | 'resonanceArrow'
        | 'inhibition';
      from: Pair;
      to: Pair;
      label?: string;
      color?: SceneColor;
    };

/* Primitive strokes produced by the client-side glyph expander. Text stays a
   separate primitive so every label can be typeset after the drawing pass. */
export type ScenePrimitive =
  | {
      kind: 'circle';
      at: Pair;
      radius: number;
      fill: 'solid' | 'soft' | 'none';
      color?: SceneColor;
    }
  | {
      kind: 'path';
      points: Pair[];
      closed?: boolean;
      dashed?: boolean;
      fill?: boolean;
      color?: SceneColor;
    }
  | {
      kind: 'text';
      at: Pair;
      text: string;
      color?: SceneColor;
      anchor?: 'start' | 'middle' | 'end';
      size: number;
    };

export type SampledView =
  | { kind: 'controls' }
  | { kind: 'note'; reason: 'partialScene' | 'empty' | 'failed'; label?: string; detail?: string }
  | {
      kind: 'field';
      label?: string;
      height?: number;
      unit?: string;
      style?: DemonstrationField['surfaceStyle'];
      sample: FieldSample;
    }
  | {
      kind: 'plot';
      label?: string;
      x: Pair;
      y: Pair;
      xLabel?: string;
      yLabel?: string;
      xScale?: 'linear' | 'log';
      yScale?: 'linear' | 'log';
      curves: Curve[];
      markers: Array<{ label?: string; at: Pair; color?: string }>;
      partial?: boolean;
    }
  | { kind: 'scene'; label?: string; x: Pair; y: Pair; shapes: SceneShape[]; partial: boolean }
  | {
      kind: 'metrics';
      label?: string;
      items: Array<{ label?: string; value: number | null; unit?: string; digits?: number }>;
    };

export interface SimulationFrame {
  duration: number;
  time: number;
  eventTimes: number[];
  diagnostics?: DemonstrationDiagnostics;
  warnings: DemonstrationWarning[];
  views: SampledView[];
  comparisons: Array<
    | { id: number; error: string }
    | {
        id: number;
        time: number;
        warnings: DemonstrationWarning[];
        views: Array<SampledView | null>;
      }
  >;
  presets: Array<{ label?: string; values?: Record<string, number> }>;
}

export type SimulationReply =
  | {
      type: 'ready';
      parameters: DemonstrationParameter[];
      title?: string;
      caption?: string;
      controlsIndex: number;
      canAdjustPlotDensity: boolean;
      solverControls?: SolverControls;
      scanMetrics: ScanMetric[];
    }
  | {
      type: 'scan';
      id?: number;
      points: ScanPoint[];
      elapsedMs: number;
      cached: boolean;
    }
  | {
      type: 'scan2d';
      id?: number;
      points: Scan2DPoint[];
      elapsedMs: number;
      cached: boolean;
    }
  | { type: 'scan-progress'; id?: number; done: number; total: number }
  | { type: 'frame'; id: number; frame: SimulationFrame }
  | { type: 'error'; id?: number; detail: string };
