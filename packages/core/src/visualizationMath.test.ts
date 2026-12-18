import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFunctionExpression, sampleFunction } from './visualizationMath.js';

const finite = (p: [number, number | null]) => p[1] !== null;

const noFiniteCrossing = (pts: [number, number | null][], x0: number) => {
  for (let i = 1; i < pts.length; i++)
    assert.ok(
      !(finite(pts[i - 1]) && finite(pts[i]) && pts[i - 1][0] < x0 && pts[i][0] > x0),
      `finite edge spans x=${x0}`,
    );
};

describe('adaptive sampleFunction', () => {
  it('keeps both uniform neighbours of the 1/x pole but never joins them', () => {
    const sample = sampleFunction('1/x', [-1, 1], 760);
    const pts = sample.points;
    // The two uniform samples flanking x=0 are real measurements — present.
    const left = pts.filter((p) => p[0] < 0 && finite(p));
    const right = pts.filter((p) => p[0] > 0 && finite(p));
    assert.ok(left.length && right.length);
    const xL = Math.max(...left.map((p) => p[0]));
    const xR = Math.min(...right.map((p) => p[0]));
    // At least one null sits strictly between those finite neighbours.
    assert.ok(pts.some((p) => p[1] === null && p[0] > xL && p[0] < xR));
    // No drawn edge spans the pole.
    for (let i = 1; i < pts.length; i++)
      assert.ok(!(finite(pts[i - 1]) && finite(pts[i]) && pts[i - 1][0] < 0 && pts[i][0] > 0));
    // The y range stays readable — the pole must not dominate it.
    assert.ok(sample.extent[1] - sample.extent[0] < 100, String(sample.extent));
  });

  it('breaks drawing edges around off-grid odd and even poles', () => {
    for (const expression of ['1/(x-0.1234)', '1/(x-0.1234)^2']) {
      const sample = sampleFunction(expression, [-1, 1], 760);
      const pts = sample.points;
      for (let i = 1; i < pts.length; i++)
        assert.ok(
          !(finite(pts[i - 1]) && finite(pts[i]) && pts[i - 1][0] < 0.1234 && pts[i][0] > 0.1234),
          `${expression} drew a finite edge across its pole`,
        );
      assert.ok(pts.some((p) => p[1] === null && Math.abs(p[0] - 0.1234) < 0.01));
    }
  });

  it('gaps tan(5x) around its four poles on [-1,1]', () => {
    const sample = sampleFunction('tan(5*x)', [-1, 1], 760);
    const poles = [-0.9424777961, -0.3141592654, 0.3141592654, 0.9424777961];
    for (const pole of poles) {
      for (let i = 1; i < sample.points.length; i++)
        assert.ok(
          !(
            finite(sample.points[i - 1]) &&
            finite(sample.points[i]) &&
            sample.points[i - 1][0] < pole &&
            sample.points[i][0] > pole
          ),
          `finite edge spans pole at ${pole}`,
        );
      assert.ok(
        sample.points.some((p) => p[1] === null && Math.abs(p[0] - pole) < 0.01),
        `no gap near pole ${pole}`,
      );
    }
  });

  it('resolves a narrow smooth peak the uniform grid missed', () => {
    const sample = sampleFunction('1/(1+10000000*(x-0.125)^2)', [-1, 1], 760);
    const ys = sample.points.filter(finite).map((p) => p[1] as number);
    assert.ok(Math.max(...ys) > 0.999, String(Math.max(...ys)));
    assert.ok(sample.extent[1] >= 1, String(sample.extent));
    assert.ok(!sample.points.some((p) => p[1] === null));
    // The honest table grid stays untouched by drawing probes.
    assert.equal(sample.measurements.length, 760);
  });

  it('resolves a narrow Gaussian with no artificial gap', () => {
    const sample = sampleFunction('exp(-10000000*(x-0.125)^2)', [-1, 1], 760);
    const ys = sample.points.filter(finite).map((p) => p[1] as number);
    assert.ok(Math.max(...ys) > 0.99, String(Math.max(...ys)));
    assert.ok(sample.extent[1] >= 0.99);
    assert.ok(!sample.points.some((p) => p[1] === null));
  });

  it('does not mistake a steep continuous line for a discontinuity', () => {
    const sample = sampleFunction('10000000*x', [-1, 1], 760);
    assert.ok(!sample.points.some((p) => p[1] === null));
  });

  it('keeps sqrt endpoints and resolves domain boundaries tightly', () => {
    const symmetric = sampleFunction('sqrt(1-x^2)', [-1, 1], 760);
    assert.ok(symmetric.extent[0] <= 0 && symmetric.extent[1] >= 1, String(symmetric.extent));
    const wide = sampleFunction('sqrt(1-x^2)', [-2, 2], 760);
    const xs = wide.points.filter(finite).map((p) => p[0]);
    assert.ok(Math.abs(1 - Math.max(...xs)) < 1e-5, String(Math.max(...xs)));
    assert.ok(Math.abs(-1 - Math.min(...xs)) < 1e-5, String(Math.min(...xs)));
  });

  it('rejects invalid domains and survives an all-null function', () => {
    assert.throws(() => sampleFunction('x', [1, 1], 120));
    const dead = sampleFunction('sqrt(-1-x*x)', [-1, 1], 120);
    assert.ok(dead.points.every((p) => p[1] === null));
    assert.ok(Number.isFinite(dead.extent[0]) && Number.isFinite(dead.extent[1]));
  });

  it('stays inside budget with sorted x for high-frequency input', () => {
    const sample = sampleFunction('sin(10000*x)', [-10, 10], 760);
    assert.ok(sample.points.length <= 1600, String(sample.points.length));
    for (let i = 1; i < sample.points.length; i++)
      assert.ok(sample.points[i][0] >= sample.points[i - 1][0]);
  });

  it('breaks poles at every grid size including the 1600 cap', () => {
    for (const expression of ['1/x', '1/(x-0.5)']) {
      const pole = expression === '1/x' ? 0 : 0.5;
      for (const count of [759, 760, 1600]) {
        const sample = sampleFunction(expression, [-1, 1], count);
        assert.equal(sample.measurements.length, count);
        assert.ok(sample.points.length <= 1600, `${expression}@${count}: ${sample.points.length}`);
        noFiniteCrossing(sample.points, pole);
        const range = sample.extent[1] - sample.extent[0];
        assert.ok(range < 100, `${expression}@${count} range ${range}`);
      }
    }
  });

  it('does not break a steep bounded step (shifted atan)', () => {
    const sample = sampleFunction('atan(1000000*(x-0.1234))', [-1, 1], 760);
    /* atan is continuous: any interior null would be an artificial gap. */
    assert.ok(!sample.points.some((p) => p[1] === null));
    assert.ok(sample.extent[0] < 0 && sample.extent[1] > 0);
  });

  it('keeps x finite on a ±1e308 domain', () => {
    const sample = sampleFunction('x', [-1e308, 1e308], 760);
    assert.ok(sample.points.every((p) => Number.isFinite(p[0])));
    assert.ok(sample.measurements.every((p) => Number.isFinite(p[0])));
    assert.equal(sample.measurements[0][0], -1e308);
    assert.equal(sample.measurements[759][0], 1e308);
    assert.ok(
      Number.isFinite(sample.extent[0]) && Number.isFinite(sample.extent[1]),
      String(sample.extent),
    );
  });
});

describe('piecewise expression support', () => {
  it('parses ternary, comparisons and variadic functions correctly', () => {
    const cases: Array<[string, number, number]> = [
      ['x > 0 ? x : -x', 1, 1],
      ['x > 0 ? x : -x', -2, 2],
      ['min(x, 2)', 3, 2],
      ['max(0, x)', -1, 0],
      ['sign(x - 1) + 1', 2, 2],
      ['heaviside(x)', -0.5, 0],
      ['heaviside(x)', 0.5, 1],
      ['if(x > 1, x^2, 0)', 2, 4],
      ['if(x > 1, x^2, 0)', 0, 0],
      ['x >= 1 ? 10 : 5', 2, 10],
      ['min(max(x, 0), 1)', 5, 1],
      ['min(max(x, 0), 1)', 0.5, 0.5],
      ['(x < 0 ? -1 : 1) * x', -3, 3],
    ];
    for (const [expr, x, want] of cases)
      assert.ok(
        Math.abs(parseFunctionExpression(expr)(x) - want) < 1e-9,
        `${expr} at ${x}: got ${parseFunctionExpression(expr)(x)}, want ${want}`,
      );
  });

  it('keeps unary minus precedence and rejects malformed piecewise syntax', () => {
    assert.equal(parseFunctionExpression('-x^2')(2), -4);
    for (const bad of ['x ? 1', 'min(x)', 'if(x, 1)', 'x >', 'x > 0 ? 1'])
      assert.throws(() => parseFunctionExpression(bad), undefined, bad);
  });

  it('samples a triangular pulse with its peak intact', () => {
    const sample = sampleFunction('abs(x) < 1 ? 1 - abs(x) : 0', [-2, 2], 400);
    const finitePts = sample.measurements.filter((p): p is [number, number] => p[1] !== null);
    const peak = Math.max(...finitePts.map((p) => p[1]));
    assert.ok(Math.abs(peak - 1) < 0.02, `peak ${peak}`);
    const edges = finitePts.filter((p) => Math.abs(p[0]) > 1.5);
    assert.ok(
      edges.every((p) => Math.abs(p[1]) < 1e-9),
      'pulse tails must be zero',
    );
  });

  it('square wave sign(sin(x)) only takes values ±1', () => {
    const sample = sampleFunction('sign(sin(x))', [-3.2, 3.2], 400);
    const values = sample.measurements.filter((p) => p[1] !== null).map((p) => p[1] as number);
    assert.ok(values.length > 100);
    assert.ok(values.every((v) => Math.abs(Math.abs(v) - 1) < 1e-9));
  });
});
