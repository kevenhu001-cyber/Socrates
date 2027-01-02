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

function arrowBetween(from: Pair, to: Pair, size: number, color?: SceneColor): ScenePrimitive[] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const distance = Math.hypot(dx, dy);
  if (distance <= 1e-9) return [];
  return [stroke([from, to], color), arrowhead(to, dx / distance, dy / distance, size, color)];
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

    case 'battery': {
      const span = Math.min(len * 0.34, extent * 0.15);
      const halfWidth = Math.min(len * 0.22, extent * 0.1);
      const gap = span / 4;
      const start = len / 2 - span / 2;
      const plates: ScenePrimitive[] = [];
      for (let index = 0; index < 4; index += 1) {
        const long = index % 2 === 0;
        const half = long ? halfWidth : halfWidth * 0.55;
        const at = start + gap * index;
        plates.push(stroke([frame.at(at, -half), frame.at(at, half)], color));
      }
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          ...plates,
          stroke([frame.at(start + gap * 3), shape.to], color),
        ],
        halfWidth + labelSize * 1.05,
      );
    }

    case 'diode':
    case 'led':
    case 'photodiode':
    case 'zenerDiode': {
      const bodyLength = Math.min(len * 0.42, extent * 0.17);
      const halfWidth = Math.min(len * 0.15, extent * 0.065);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      const triangle: Pair[] = [
        frame.at(start, -halfWidth),
        frame.at(start, halfWidth),
        frame.at(end),
      ];
      const primitives: ScenePrimitive[] = [
        stroke([shape.from, frame.at(start)], color),
        stroke(triangle, color, { closed: true, fill: true }),
        stroke([frame.at(end), shape.to], color),
      ];
      if (shape.kind === 'zenerDiode') {
        const hook = halfWidth * 0.5;
        primitives.push(
          stroke([frame.at(end, -halfWidth), frame.at(end, halfWidth)], color),
          stroke([frame.at(end, -halfWidth), frame.at(end + hook, -halfWidth - hook)], color),
          stroke([frame.at(end, halfWidth), frame.at(end - hook, halfWidth + hook)], color),
        );
      } else {
        primitives.push(stroke([frame.at(end, -halfWidth), frame.at(end, halfWidth)], color));
      }
      if (shape.kind === 'led' || shape.kind === 'photodiode') {
        const direction = shape.kind === 'led' ? 1 : -1;
        for (const offset of [-0.35, 0.35]) {
          const from = frame.at(
            end + bodyLength * 0.28 + offset * bodyLength * 0.2,
            -halfWidth * 1.4,
          );
          const to = frame.at(
            end + bodyLength * 0.28 + offset * bodyLength * 0.2 + direction * bodyLength * 0.28,
            -halfWidth * (direction > 0 ? 2.2 : 1.1),
          );
          primitives.push(
            ...(direction > 0
              ? arrowBetween(from, to, Math.min(bodyLength * 0.16, 6), color)
              : arrowBetween(to, from, Math.min(bodyLength * 0.16, 6), color)),
          );
        }
      }
      return finish(primitives, halfWidth + labelSize * 1.1);
    }

    case 'switch': {
      const gap = Math.min(len * 0.22, extent * 0.09);
      const a = (len - gap) / 2;
      const b = len - a;
      return finish(
        [
          stroke([shape.from, frame.at(a)], color),
          stroke([frame.at(a), frame.at(b, -gap * 0.9)], color),
          stroke([frame.at(b), shape.to], color),
        ],
        gap + labelSize * 0.9,
      );
    }

    case 'fuse': {
      const bodyLength = Math.min(len * 0.46, extent * 0.2);
      const halfWidth = Math.min(len * 0.13, extent * 0.055);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          stroke(
            [
              frame.at(start, -halfWidth),
              frame.at(end, -halfWidth),
              frame.at(end, halfWidth),
              frame.at(start, halfWidth),
            ],
            color,
            { closed: true },
          ),
          stroke([frame.at(start), frame.at(end)], color),
          stroke([frame.at(end), shape.to], color),
        ],
        halfWidth + labelSize * 1.1,
      );
    }

    case 'lamp': {
      const radius = Math.min(len * 0.24, extent * 0.09);
      const center = len / 2;
      const a = frame.at(center - radius);
      const b = frame.at(center + radius);
      return finish(
        [
          stroke([shape.from, a], color),
          { kind: 'circle', at: frame.at(center), radius, fill: 'none', color },
          stroke(
            [
              frame.at(center - radius * 0.5, -radius * 0.5),
              frame.at(center + radius * 0.5, radius * 0.5),
            ],
            color,
          ),
          stroke(
            [
              frame.at(center - radius * 0.5, radius * 0.5),
              frame.at(center + radius * 0.5, -radius * 0.5),
            ],
            color,
          ),
          stroke([b, shape.to], color),
        ],
        radius + labelSize * 1.05,
      );
    }

    case 'ammeter':
    case 'voltmeter': {
      const radius = Math.min(len * 0.26, extent * 0.09);
      const center = len / 2;
      const letter = shape.kind === 'ammeter' ? 'A' : 'V';
      return finish(
        [
          stroke([shape.from, frame.at(center - radius)], color),
          { kind: 'circle', at: frame.at(center), radius, fill: 'none', color },
          text(frame.at(center), letter, radius * 1.15, color),
          stroke([frame.at(center + radius), shape.to], color),
        ],
        radius + labelSize * 1.05,
      );
    }

    case 'potentiometer':
    case 'variableResistor': {
      const bodyLength = Math.min(len * 0.5, extent * 0.3);
      const halfWidth = Math.min(len * 0.13, extent * 0.065);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      const primitives: ScenePrimitive[] = [
        stroke([shape.from, frame.at(start)], color),
        stroke(
          [
            frame.at(start, -halfWidth),
            frame.at(end, -halfWidth),
            frame.at(end, halfWidth),
            frame.at(start, halfWidth),
          ],
          color,
          { closed: true },
        ),
        stroke([frame.at(end), shape.to], color),
      ];
      if (shape.kind === 'potentiometer') {
        const center = (start + end) / 2;
        const arrowStart = frame.at(center, -halfWidth * 3.2);
        const arrowEnd = frame.at(center, -halfWidth * 1.15);
        primitives.push(...arrowBetween(arrowStart, arrowEnd, Math.max(4, halfWidth * 0.8), color));
      } else {
        const diagonalStart = frame.at(start + bodyLength * 0.15, -halfWidth * 2.2);
        const diagonalEnd = frame.at(end - bodyLength * 0.15, halfWidth * 2.2);
        primitives.push(
          ...arrowBetween(diagonalStart, diagonalEnd, Math.max(4, halfWidth * 0.8), color),
        );
      }
      return finish(primitives, halfWidth * 2.4 + labelSize * 1.05);
    }

    case 'variableCapacitor': {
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
          ...arrowBetween(
            frame.at(left - gap * 1.4, -plateHalf * 1.2),
            frame.at(right + gap * 1.1, plateHalf * 1.2),
            Math.max(4, plateHalf * 0.55),
            color,
          ),
        ],
        plateHalf + labelSize * 1.1,
      );
    }

    case 'transformer': {
      const coreHalf = Math.min(len * 0.06, extent * 0.035);
      const coilSpan = Math.min(len * 0.62, extent * 0.42);
      const start = (len - coilSpan) / 2;
      const separator = Math.min(len * 0.12, extent * 0.06);
      const primitives: ScenePrimitive[] = [];
      for (const side of [-1, 1]) {
        const normal = side * separator;
        const loopRadius = Math.min(coilSpan / 8, extent * 0.055);
        const points: Pair[] = [];
        for (let loop = 0; loop < 4; loop += 1) {
          for (let step = 0; step <= 8; step += 1) {
            const theta = (Math.PI * step) / 8;
            points.push(
              frame.at(
                start + loop * loopRadius * 2 + (theta / Math.PI) * loopRadius * 2,
                normal + Math.sin(theta) * loopRadius * 0.9,
              ),
            );
          }
        }
        primitives.push(stroke(points, color));
        primitives.push(
          stroke(
            [frame.at(start, normal - loopRadius), frame.at(start + coilSpan, normal - loopRadius)],
            color,
          ),
        );
      }
      primitives.push(
        stroke([frame.at(len / 2, -coreHalf), frame.at(len / 2, coreHalf)], color),
        stroke(
          [
            frame.at(len / 2 - separator * 0.15, -coreHalf),
            frame.at(len / 2 - separator * 0.15, coreHalf),
          ],
          color,
        ),
      );
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          ...primitives,
          stroke([frame.at(start + coilSpan), shape.to], color),
        ],
        separator * 2 + labelSize * 1.05,
      );
    }

    case 'amplifier': {
      const bodyLength = Math.min(len * 0.5, extent * 0.32);
      const halfWidth = Math.min(len * 0.24, extent * 0.15);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      const triangle: Pair[] = [
        frame.at(start, -halfWidth),
        frame.at(start, halfWidth),
        frame.at(end),
      ];
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          stroke(triangle, color, { closed: true, fill: true }),
          text(frame.at(start + bodyLength * 0.16, -halfWidth * 0.55), '+', labelSize * 0.9, color),
          text(frame.at(start + bodyLength * 0.16, halfWidth * 0.55), '−', labelSize * 0.9, color),
          stroke([frame.at(end), shape.to], color),
        ],
        halfWidth + labelSize * 1.05,
      );
    }

    case 'wall':
    case 'mirror':
    case 'curvedMirror': {
      const hatch = Math.min(len * 0.12, extent * 0.045);
      const step = len / 8;
      const primitives: ScenePrimitive[] = [];
      if (shape.kind === 'curvedMirror') {
        const bulge = Math.min(len * 0.12, extent * 0.06);
        const points: Pair[] = [];
        for (let index = 0; index <= 16; index += 1) {
          const t = index / 16;
          points.push(frame.at(len * t, Math.sin(Math.PI * t) * bulge));
        }
        primitives.push(stroke(points, color));
      } else {
        primitives.push(stroke([shape.from, shape.to], color));
      }
      for (let index = 1; index < 8; index += 1) {
        const at = step * index;
        const curve =
          shape.kind === 'curvedMirror'
            ? Math.sin(Math.PI * (at / len)) * Math.min(len * 0.12, extent * 0.06)
            : 0;
        primitives.push(
          stroke([frame.at(at, curve), frame.at(at + hatch * 0.45, curve + hatch)], color),
        );
      }
      return finish(primitives, hatch + labelSize * 1.05);
    }

    case 'damper': {
      const bodyLength = Math.min(len * 0.48, extent * 0.28);
      const halfWidth = Math.min(len * 0.15, extent * 0.07);
      const start = (len - bodyLength) / 2;
      const end = len - start;
      return finish(
        [
          stroke([shape.from, frame.at(start)], color),
          stroke(
            [
              frame.at(start, -halfWidth),
              frame.at(end, -halfWidth),
              frame.at(end, halfWidth),
              frame.at(start, halfWidth),
            ],
            color,
            { closed: true },
          ),
          stroke([frame.at(start), frame.at(end - bodyLength * 0.28)], color),
          stroke(
            [
              frame.at(end - bodyLength * 0.28, -halfWidth),
              frame.at(end - bodyLength * 0.28, halfWidth),
            ],
            color,
          ),
          stroke([frame.at(end), shape.to], color),
        ],
        halfWidth + labelSize * 1.1,
      );
    }

    case 'pulley': {
      const radius = Math.min(len * 0.26, extent * 0.11);
      const center = len / 2;
      return finish(
        [
          stroke([shape.from, frame.at(center - radius)], color),
          { kind: 'circle', at: frame.at(center), radius, fill: 'none', color },
          {
            kind: 'circle',
            at: frame.at(center),
            radius: Math.max(radius * 0.14, 0.5),
            fill: 'solid',
            color,
          },
          stroke([frame.at(center + radius), shape.to], color),
        ],
        radius + labelSize * 1.05,
      );
    }

    case 'convexLens':
    case 'concaveLens': {
      const halfThickness = Math.min(len * 0.14, extent * 0.055);
      const left: Pair[] = [];
      const right: Pair[] = [];
      for (let index = 0; index <= 14; index += 1) {
        const t = index / 14;
        const taper = Math.sin(Math.PI * t);
        const offset =
          shape.kind === 'convexLens' ? halfThickness * taper : halfThickness * (1 - 0.7 * taper);
        left.push(frame.at(len * t, -offset));
        right.push(frame.at(len * t, offset));
      }
      return finish(
        [stroke([...left, ...right.reverse()], color, { closed: true })],
        halfThickness + labelSize * 1.05,
      );
    }

    case 'prism': {
      const height = Math.min(len * 0.72, extent * 0.17);
      return finish(
        [stroke([shape.from, shape.to, frame.at(len / 2, height)], color, { closed: true })],
        labelSize * 1.1,
      );
    }

    case 'dativeBond':
      return finish(
        [
          stroke([shape.from, shape.to], color),
          arrowhead(shape.to, frame.ux, frame.uy, Math.min(len * 0.22, extent * 0.07), color),
        ],
        labelSize * 1.15,
      );

    case 'resonanceArrow': {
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
