import type {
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

export type RawSource =
  | { kind: 'physics'; scene: string; parameters: Record<string, unknown> }
  | { kind: 'demonstration'; program: unknown };

export type SimulationRequest =
  | { type: 'init'; source: RawSource }
  | { type: 'frame'; id: number; values: Record<string, number>; time: number };

export type Curve = {
  label?: string;
  color?: string;
  interpolation?: 'linear' | 'step' | 'points';
  dashed?: boolean;
  points: Point[];
};

export type SceneShape =
  | { kind: 'dot'; at: Pair; radius: number; label?: string; color?: DemonstrationObject['color'] }
  | {
      kind: 'path';
      points: Pair[];
      closed?: boolean;
      dashed?: boolean;
      label?: string;
      color?: DemonstrationObject['color'];
    };

export type SampledView =
  | { kind: 'controls' }
  | { kind: 'note'; reason: 'partialScene' | 'empty' | 'failed'; label?: string; detail?: string }
  | { kind: 'field'; label?: string; height?: number; unit?: string; style?: DemonstrationField['surfaceStyle']; sample: FieldSample }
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
  warnings: DemonstrationWarning[];
  views: SampledView[];
  presets: Array<{ label?: string; values?: Record<string, number> }>;
}

export type SimulationReply =
  | {
      type: 'ready';
      parameters: DemonstrationParameter[];
      title?: string;
      caption?: string;
      controlsIndex: number;
    }
  | { type: 'frame'; id: number; frame: SimulationFrame }
  | { type: 'error'; id?: number; detail: string };
