import { describe, expect, it } from 'vitest';
import { expandSceneShape } from './sceneGeometry.ts';
import type { Pair, ScenePrimitive, SceneShape } from './protocol.ts';

const metrics = { xSpan: 6, ySpan: 4 };
type EndpointKind = Extract<SceneShape, { from: Pair }>['kind'];

function endpoint(kind: EndpointKind, label = '$X$'): SceneShape {
  return { kind, from: [0, 0], to: [1, 0], label } as SceneShape;
}

describe('expandSceneShape', () => {
  it('expands every documented endpoint symbol to finite drawing primitives', () => {
    const kinds: EndpointKind[] = [
      'rod',
      'spring',
      'vector',
      'resistor',
      'capacitor',
      'inductor',
      'voltageSource',
      'acSource',
      'currentSource',
      'dimension',
      'pin',
      'roller',
      'ground',
      'bond',
      'doubleBond',
      'tripleBond',
      'reactionArrow',
      'reversibleArrow',
      'inhibition',
    ];
    for (const kind of kinds) {
      const primitives = expandSceneShape(endpoint(kind), metrics);
      expect(primitives.length, kind).toBeGreaterThan(0);
      expect(
        primitives.some((primitive) => primitive.kind === 'text' && primitive.text === '$X$'),
        `${kind} keeps its label`,
      ).toBe(true);
      for (const primitive of primitives) {
        const points =
          primitive.kind === 'text' || primitive.kind === 'circle'
            ? [primitive.at]
            : primitive.points;
        for (const [x, y] of points) {
          expect(Number.isFinite(x), `${kind} x`).toBe(true);
          expect(Number.isFinite(y), `${kind} y`).toBe(true);
        }
      }
    }
  });

  it('draws a resistor as terminal leads around one rectangular body', () => {
    const primitives = expandSceneShape(endpoint('resistor', '$R_1$'), metrics);
    const rectangle = primitives.find((primitive) => primitive.kind === 'path' && primitive.closed);
    expect(rectangle?.kind).toBe('path');
    if (rectangle?.kind !== 'path') return;
    expect(rectangle.points).toHaveLength(4);
    expect(rectangle.points.map(([, y]) => Math.abs(y))).toEqual([
      expect.closeTo(0.14),
      expect.closeTo(0.14),
      expect.closeTo(0.14),
      expect.closeTo(0.14),
    ]);
    expect(
      primitives.filter((primitive) => primitive.kind === 'path' && !primitive.closed),
    ).toHaveLength(2);
  });

  it('keeps capacitor plates perpendicular to a vertical branch', () => {
    const shape = {
      kind: 'capacitor',
      from: [0, 1],
      to: [0, 0],
      label: '$C$',
    } as SceneShape;
    const primitives = expandSceneShape(shape, metrics);
    const plates = primitives.filter(
      (primitive): primitive is Extract<ScenePrimitive, { kind: 'path' }> =>
        primitive.kind === 'path' &&
        primitive.points.length === 2 &&
        Math.abs(primitive.points[1][0] - primitive.points[0][0]) > 0.4 &&
        Math.abs(primitive.points[1][1] - primitive.points[0][1]) < 1e-9,
    );
    expect(plates).toHaveLength(2);
  });

  it('draws an AC source as a circle with an internal sine wave', () => {
    const primitives = expandSceneShape(endpoint('acSource', '$U_s$'), metrics);
    expect(primitives.some((primitive) => primitive.kind === 'circle')).toBe(true);
    expect(
      primitives.some((primitive) => primitive.kind === 'path' && primitive.points.length === 17),
    ).toBe(true);
    expect(
      primitives
        .filter((primitive) => primitive.kind === 'text')
        .map((primitive) => primitive.text),
    ).toEqual(['$U_s$']);
  });

  it('draws centered cell and atom labels without losing object labels', () => {
    const cell = expandSceneShape(
      { kind: 'cell', at: [1, 1], radius: 0.4, label: 'cell' },
      metrics,
    );
    expect(cell.some((primitive) => primitive.kind === 'circle' && primitive.fill === 'soft')).toBe(
      true,
    );
    expect(cell.some((primitive) => primitive.kind === 'text' && primitive.text === 'cell')).toBe(
      true,
    );

    const atom = expandSceneShape(
      { kind: 'atom', at: [1, 1], radius: 0.4, element: 'O', label: 'oxygen' },
      metrics,
    );
    expect(atom.some((primitive) => primitive.kind === 'text' && primitive.text === 'O')).toBe(
      true,
    );
    expect(atom.some((primitive) => primitive.kind === 'text' && primitive.text === 'oxygen')).toBe(
      true,
    );
  });
});
