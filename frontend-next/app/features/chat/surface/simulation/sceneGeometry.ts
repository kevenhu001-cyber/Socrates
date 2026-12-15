import type { Pair, ScenePrimitive, SceneShape } from './protocol';

/* Semantic scene objects become a small set of strokes here, in the client,
   so every demonstration uses the same engineering/chemistry glyph geometry.
   Coordinates remain in scene units; the SVG stroke itself is non-scaling. */

export type SceneMetrics = { xSpan: number; ySpan: number };

type EndpointShape = Extract<SceneShape, { from: Pair }>;
type SceneColor = SceneShape['color'];

type Frame = {
  length: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  at: (along: number, normal?: number) => Pair;
};

function frameOf(from: Pair, to: Pair): Frame | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= 1e-9) return null;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  return {
    length,
    ux,
    uy,
    nx,
    ny,
    at: (along, normal = 0): Pair => [
      from[0] + ux * along + nx * normal,
      from[1] + uy * along + ny * normal,
    ],
  };
}

function stroke(
  points: Pair[],
  color?: SceneColor,
  extra?: Partial<ScenePrimitive>,
): ScenePrimitive {
  return { kind: 'path', points, color, ...extra } as ScenePrimitive;
}

function text(
  at: Pair,
  value: string,
  size: number,
  color?: SceneColor,
  anchor: 'start' | 'middle' | 'end' = 'middle',
): ScenePrimitive {
  return { kind: 'text', at, text: value, size, color, anchor };
}

function arrowhead(
  tip: Pair,
  ux: number,
  uy: number,
  size: number,
  color?: SceneColor,
): ScenePrimitive {
  const nx = -uy;
  const ny = ux;
  const back: Pair = [tip[0] - ux * size, tip[1] - uy * size];
  const wing = size * 0.48;
  return stroke(
    [[back[0] + nx * wing, back[1] + ny * wing], tip, [back[0] - nx * wing, back[1] - ny * wing]],
    color,
  );
}

function pointAlongPolyline(points: Pair[], fraction = 0.5): Pair {
  if (points.length === 1) return points[0];
  const lengths: number[] = [];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(
      points[index][0] - points[index - 1][0],
      points[index][1] - points[index - 1][1],
    );
    lengths.push(length);
    total += length;
  }
  if (total <= 1e-9) return points[0];
  let remaining = total * fraction;
  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining > lengths[index]) {
      remaining -= lengths[index];
      continue;
    }
    const local = lengths[index] <= 1e-9 ? 0 : remaining / lengths[index];
    const a = points[index];
    const b = points[index + 1];
    return [a[0] + (b[0] - a[0]) * local, a[1] + (b[1] - a[1]) * local];
  }
  return points[points.length - 1];
}

function blockCorners(shape: Extract<SceneShape, { kind: 'block' }>): Pair[] {
  const cos = Math.cos(shape.angle);
  const sin = Math.sin(shape.angle);
  return [
    [-shape.width / 2, -shape.height / 2],
    [shape.width / 2, -shape.height / 2],
    [shape.width / 2, shape.height / 2],
    [-shape.width / 2, shape.height / 2],
  ].map(([dx, dy]): Pair => [shape.at[0] + dx * cos - dy * sin, shape.at[1] + dx * sin + dy * cos]);
}

function endpointLabel(
  primitives: ScenePrimitive[],
  shape: EndpointShape,
  frame: Frame,
  clearance: number,
  size: number,
  along = frame.length / 2,
): ScenePrimitive[] {
  if (shape.label)
    primitives.push(text(frame.at(along, clearance), shape.label, size, shape.color));
  return primitives;
}

function expandEndpoint(shape: EndpointShape, extent: number): ScenePrimitive[] {
  const frame = frameOf(shape.from, shape.to);
  if (!frame) return [];
  const color = shape.color;
  const len = frame.length;
  const labelSize = extent * 0.036;
  const finish = (primitives: ScenePrimitive[], clearance: number, along = len / 2) =>
    endpointLabel(primitives, shape, frame, clearance, labelSize, along);

  switch (shape.kind) {
    case 'rod':
      return finish([stroke([shape.from, shape.to], color)], labelSize * 1.2);

    case 'spring': {
      const bend = Math.min(len / 10, extent * 0.045);
      const points: Pair[] = [shape.from];
      for (let index = 1; index < 16; index += 1) {
        const fraction = index / 16;
        const normal = (index % 2 ? 1 : -1) * bend;
        points.push(frame.at(len * fraction, normal));
      }
      points.push(shape.to);
      return finish([stroke(points, color)], bend + labelSize * 1.1);
    }

    case 'vector': {
      const head = Math.min(len / 4, extent * 0.08);
      return finish(
        [
          stroke([shape.from, shape.to], color),
          arrowhead(shape.to, frame.ux, frame.uy, head, color),
        ],
        labelSize * 1.25,
        len * 0.68,
      );
    }

    case 'resistor': {
      const bodyLength = Math.min(len * 0.52, extent * 0.32);
      const halfWidth = Math.min(len * 0.14, extent * 0.075);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      const rectangle = [
        frame.at(start, -halfWidth),
        frame.at(end, -halfWidth),
        frame.at(end, halfWidth),
        frame.at(start, halfWidth),
      ];
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          stroke(rectangle, color, { closed: true }),
          stroke([frame.at(end), shape.to], color),
        ],
        halfWidth + labelSize * 1.1,
      );
    }

    case 'capacitor': {
      const gap = Math.min(len * 0.14, extent * 0.055);
      const plateHalf = Math.min(len * 0.22, extent * 0.1);
      const left = (len - gap) / 2;
      const right = len - left;
      return finish(
        [
          stroke([shape.from, frame.at(left)], color),
          stroke([frame.at(left, -plateHalf), frame.at(left, plateHalf)], color),
          stroke([frame.at(right, -plateHalf), frame.at(right, plateHalf)], color),
          stroke([frame.at(right), shape.to], color),
        ],
        plateHalf + labelSize * 1.1,
      );
    }

    case 'inductor': {
      const bodyLength = Math.min(len * 0.62, extent * 0.38);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      const coils = 4;
      const radius = bodyLength / (coils * 2);
      const points: Pair[] = [frame.at(start)];
      for (let coil = 0; coil < coils; coil += 1) {
        for (let step = 1; step <= 8; step += 1) {
          const theta = (Math.PI * step) / 8;
          points.push(
            frame.at(
              start + coil * radius * 2 + (theta / Math.PI) * radius * 2,
              radius * Math.sin(theta),
            ),
          );
        }
      }
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          stroke(points, color),
          stroke([frame.at(end), shape.to], color),
        ],
        radius + labelSize * 1.15,
      );
    }

    case 'voltageSource':
    case 'acSource':
    case 'currentSource': {
      const radius = Math.min(len * 0.26, extent * 0.14);
      const center = len / 2;
      const primitives: ScenePrimitive[] = [
        stroke([shape.from, frame.at(center - radius)], color),
        { kind: 'circle', at: frame.at(center), radius, fill: 'none', color },
        stroke([frame.at(center + radius), shape.to], color),
      ];
      if (shape.kind === 'voltageSource') {
        primitives.push(
          text(frame.at(center + radius * 0.48), '+', radius * 0.72, color),
          text(frame.at(center - radius * 0.48), '−', radius * 0.72, color),
        );
      } else if (shape.kind === 'acSource') {
        const wave: Pair[] = [];
        for (let index = 0; index <= 16; index += 1) {
          const phase = -1 + index / 8;
          wave.push(
            frame.at(center + phase * radius * 0.72, Math.sin(Math.PI * phase) * radius * 0.36),
          );
        }
        primitives.push(stroke(wave, color));
      } else {
        const tail = frame.at(center - radius * 0.55);
        const tip = frame.at(center + radius * 0.55);
        primitives.push(
          stroke([tail, tip], color),
          arrowhead(tip, frame.ux, frame.uy, radius * 0.38, color),
        );
      }
      return finish(primitives, radius + labelSize * 1.05);
    }

    case 'dimension': {
      const head = Math.min(len / 5, extent * 0.07);
      return finish(
        [
          stroke([shape.from, shape.to], color),
          arrowhead(shape.to, frame.ux, frame.uy, head, color),
          arrowhead(shape.from, -frame.ux, -frame.uy, head, color),
        ],
        labelSize * 1.15,
      );
    }

    case 'pin':
    case 'roller': {
      const base = len * 0.58;
      const halfWidth = Math.min(len * 0.34, extent * 0.11);
      const triangle = [shape.from, frame.at(base, halfWidth), frame.at(base, -halfWidth)];
      const primitives: ScenePrimitive[] = [stroke(triangle, color, { closed: true, fill: true })];
      if (shape.kind === 'roller') {
        const radius = Math.max(halfWidth * 0.24, extent * 0.012);
        for (const side of [-0.55, 0.55]) {
          primitives.push({
            kind: 'circle',
            at: frame.at(base + radius, side * halfWidth),
            radius,
            fill: 'none',
            color,
          });
        }
      }
      return finish(primitives, halfWidth + labelSize * 1.1);
    }

    case 'ground': {
      const stem = len * 0.48;
      const width = Math.min(len * 0.58, extent * 0.16);
      const bars: Array<[number, number]> = [
        [stem, 0.95],
        [len * 0.66, 0.58],
        [len * 0.84, 0.28],
      ];
      return finish(
        [
          stroke([shape.from, frame.at(stem)], color),
          ...bars.map(([at, portion]) =>
            stroke([frame.at(at, -width * portion), frame.at(at, width * portion)], color),
          ),
        ],
        width + labelSize * 0.9,
        len * 0.66,
      );
    }

    case 'bond':
    case 'doubleBond':
    case 'tripleBond': {
      const count = shape.kind === 'bond' ? 1 : shape.kind === 'doubleBond' ? 2 : 3;
      const separation = Math.min(len * 0.08, extent * 0.03);
      const offsets =
        count === 1
          ? [0]
          : count === 2
            ? [-separation / 2, separation / 2]
            : [-separation, 0, separation];
      return finish(
        offsets.map((offset) => stroke([frame.at(0, offset), frame.at(len, offset)], color)),
        separation + labelSize * 1.05,
      );
    }

    case 'reactionArrow': {
      const head = Math.min(len / 4, extent * 0.08);
      return finish(
        [
          stroke([shape.from, shape.to], color),
          arrowhead(shape.to, frame.ux, frame.uy, head, color),
        ],
        labelSize * 1.2,
      );
    }

    case 'reversibleArrow': {
      const separation = Math.min(len * 0.08, extent * 0.032);
      const head = Math.min(len / 4, extent * 0.07);
      const upperA = frame.at(0, separation / 2);
      const upperB = frame.at(len, separation / 2);
      const lowerA = frame.at(0, -separation / 2);
      const lowerB = frame.at(len, -separation / 2);
      return finish(
        [
          stroke([upperA, upperB], color),
          arrowhead(upperB, frame.ux, frame.uy, head, color),
          stroke([lowerB, lowerA], color),
          arrowhead(lowerA, -frame.ux, -frame.uy, head, color),
        ],
        separation + labelSize * 1.1,
      );
    }

    case 'inhibition': {
      const bar = Math.min(len * 0.22, extent * 0.08);
      return finish(
        [
          stroke([shape.from, shape.to], color),
          stroke([frame.at(len, -bar), frame.at(len, bar)], color),
        ],
        bar + labelSize * 1.05,
      );
    }
  }
}

/** Expand one evaluated semantic scene object. Degenerate endpoint objects
 *  return no primitives; the sampler already marks them partial. */
export function expandSceneShape(shape: SceneShape, metrics: SceneMetrics): ScenePrimitive[] {
  const xSpan = Math.abs(metrics.xSpan);
  const ySpan = Math.abs(metrics.ySpan);
  const extent = Math.max(1e-6, Math.min(xSpan, ySpan));
  const labelSize = extent * 0.036;
  const color = shape.color;

  switch (shape.kind) {
    case 'body': {
      const primitives: ScenePrimitive[] = [
        { kind: 'circle', at: shape.at, radius: shape.radius, fill: 'solid', color },
      ];
      if (shape.label)
        primitives.push(
          text(
            [shape.at[0], shape.at[1] + shape.radius + labelSize * 1.1],
            shape.label,
            labelSize,
            color,
          ),
        );
      return primitives;
    }

    case 'cell': {
      const primitives: ScenePrimitive[] = [
        { kind: 'circle', at: shape.at, radius: shape.radius, fill: 'soft', color },
      ];
      if (shape.label) primitives.push(text(shape.at, shape.label, labelSize, color));
      return primitives;
    }

    case 'atom': {
      const primitives: ScenePrimitive[] = [
        { kind: 'circle', at: shape.at, radius: shape.radius, fill: 'none', color },
        text(shape.at, shape.element, Math.min(shape.radius * 0.78, labelSize * 1.2), color),
      ];
      if (shape.label)
        primitives.push(
          text(
            [shape.at[0], shape.at[1] + shape.radius + labelSize * 1.1],
            shape.label,
            labelSize,
            color,
          ),
        );
      return primitives;
    }

    case 'block': {
      const primitives: ScenePrimitive[] = [
        stroke(blockCorners(shape), color, { closed: true, fill: true }),
      ];
      if (shape.label) primitives.push(text(shape.at, shape.label, labelSize, color));
      return primitives;
    }

    case 'path': {
      const primitives: ScenePrimitive[] = [
        stroke(shape.points, color, {
          closed: shape.closed,
          dashed: shape.dashed,
          fill: shape.closed,
        }),
      ];
      if (shape.label) {
        const midpoint = pointAlongPolyline(shape.points);
        primitives.push(
          text([midpoint[0], midpoint[1] + labelSize * 1.1], shape.label, labelSize, color),
        );
      }
      return primitives;
    }

    default:
      return expandEndpoint(shape, extent);
  }
}
