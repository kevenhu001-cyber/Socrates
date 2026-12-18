import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFunctionExpression } from './visualizationMath.js';
import {
  derivative,
  findExtrema,
  findIntersections,
  findZeros,
  integrate,
} from './functionAnalysis.js';

const f = (source: string) => parseFunctionExpression(source);

describe('findZeros', () => {
  it('refines sign-change roots to high precision', () => {
    const zeros = findZeros(f('x^2-2'), 0, 2);
    assert.equal(zeros.length, 1);
    assert.ok(Math.abs(zeros[0] - Math.SQRT2) < 1e-8, String(zeros[0]));
  });

  it('finds all three roots of x^3-x', () => {
    const zeros = findZeros(f('x^3-x'), -2, 2);
    assert.equal(zeros.length, 3);
    assert.ok(Math.abs(zeros[0] + 1) < 1e-8);
    assert.ok(Math.abs(zeros[1]) < 1e-8);
    assert.ok(Math.abs(zeros[2] - 1) < 1e-8);
  });

  it('never reports a pole as a zero', () => {
    /* 1/x flips sign across the asymptote: the bisection bracket converges
       on the pole, where |f| explodes instead of vanishing. */
    assert.deepEqual(findZeros(f('1/x'), -1, 1), []);
    assert.deepEqual(findZeros(f('1/(x-1)'), 0, 2), []);
  });

  it('skips non-finite regions without inventing zeros', () => {
    assert.deepEqual(findZeros(f('ln(x)'), -5, 0.5), []);
    const zeros = findZeros(f('ln(x)'), 0.5, 5);
    assert.equal(zeros.length, 1);
    assert.ok(Math.abs(zeros[0] - 1) < 1e-8);
  });

  it('marks tangential and endpoint zeros', () => {
    const touching = findZeros(f('x^2'), -1, 1);
    assert.equal(touching.length, 1);
    assert.ok(Math.abs(touching[0]) < 1e-8);
    const endpoint = findZeros(f('x-1'), 0, 1);
    assert.deepEqual(endpoint, [1]);
    const periodicEndpoint = findZeros(f('sin(x)'), 0, Math.PI);
    assert.equal(periodicEndpoint.length, 2);
    assert.ok(Math.abs(periodicEndpoint[1] - Math.PI) < 1e-8);
    assert.deepEqual(findZeros(f('x^2+1'), -1, 1), []);
    /* exp(-x^2) is small at ±5 but never zero; endpoint residue admission
       must mean floating-point noise, not merely a tiny positive tail. */
    assert.deepEqual(findZeros(f('exp(-x*x)'), -5, 5), []);
    const cusp = findZeros(f('abs(x*x-2)^0.75'), 0, 3);
    assert.equal(cusp.length, 1);
    assert.ok(Math.abs(cusp[0] - Math.SQRT2) < 1e-8, String(cusp[0]));
    assert.deepEqual(findZeros(f('sqrt(abs(x-3))'), 0, 8), [3]);
    assert.deepEqual(findZeros(f('sqrt(abs(x-0.1))'), 0, 8), [0.1]);
    assert.deepEqual(findZeros(f('sqrt(abs(x))'), -1, 1), [0]);
    assert.deepEqual(findZeros(f('abs(x*x-2)^0.75'), 0, Math.SQRT2), [Math.SQRT2]);
    assert.deepEqual(findZeros(f('abs(x-1)^0.1+0.01'), 0, 3), []);
    assert.deepEqual(findZeros(f('x^2+1e-8'), -1, 1), []);
    assert.deepEqual(findZeros(f('sqrt(2-x)+1e-10'), 0, 2), []);
    assert.deepEqual(findZeros(f('(sin(pi*x))^0.75'), 0, 1), [0, 1]);
    assert.deepEqual(findZeros(f('abs(sin(pi*x))^0.0625'), 0.5, 1), [1]);
    assert.deepEqual(findZeros(f('sqrt(abs(x))+1e-13'), -1, 1), []);
    assert.deepEqual(findZeros(f('heaviside(x)'), 0, 1), []);
    assert.deepEqual(findZeros(f('sign(x)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('ceil(x)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('floor(x)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('round(x)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('(x>0)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('if(x>0,1,0)+2'), 0, 1), []);
    assert.deepEqual(findZeros(f('(x+1)^2+heaviside(sqrt(x))'), -2, -0.5), [-1]);
    /* NaN operands follow JavaScript comparison semantics instead of making
       the whole comparison undefined: ordering is false, inequality true. */
    assert.deepEqual(findZeros(f('(x+sqrt(2))^2+(sqrt(x)<1)'), -2, -1), [-Math.SQRT2]);
    assert.deepEqual(findZeros(f('(x+1.7)^2+(sqrt(2*x+3)>=0)'), -2, -1), [-1.7]);
    assert.deepEqual(findZeros(f('(x+sqrt(2))^2+(sqrt(x)!=1)'), -2, -1), []);
    let nestedMin = 'abs(x)';
    for (let depth = 0; depth < 24; depth++) nestedMin = `min(${nestedMin},abs(x))`;
    assert.deepEqual(findZeros(f(nestedMin), -1, 1), [0]);
  });
});

describe('findExtrema', () => {
  it('classifies minima and maxima by the derivative sweep direction', () => {
    const min = findExtrema(f('x^2'), -2, 2);
    assert.equal(min.length, 1);
    assert.equal(min[0].kind, 'min');
    assert.ok(Math.abs(min[0].x) < 1e-5);
    const wave = findExtrema(f('sin(x)'), -3.2, 3.2);
    assert.equal(wave.length, 2);
    assert.equal(wave.find((e) => e.x > 0)?.kind, 'max');
    assert.equal(wave.find((e) => e.x < 0)?.kind, 'min');
    assert.ok(Math.abs(wave[0].y) < 1.000001 && Math.abs(Math.abs(wave[0].y) - 1) < 1e-4);
  });

  it('rejects poles disguised as extrema', () => {
    /* 1/x^2 flips its derivative sign at the asymptote but has no extremum. */
    assert.deepEqual(findExtrema(f('1/x^2'), -1, 1), []);
  });

  it('reports nothing for monotone and constant functions', () => {
    assert.deepEqual(findExtrema(f('x+1'), -2, 2), []);
    assert.deepEqual(findExtrema(f('exp(x)'), -2, 2), []);
  });

  it('locates extrema of piecewise-smooth curves', () => {
    const tent = findExtrema(f('1 - abs(x)'), -2, 2);
    assert.equal(tent.length, 1);
    assert.equal(tent[0].kind, 'max');
    assert.ok(Math.abs(tent[0].y - 1) < 1e-6);
  });
});

describe('findIntersections', () => {
  it('finds both crossings of x and x^2', () => {
    const points = findIntersections(f('x'), f('x^2'), -1, 2);
    assert.equal(points.length, 2);
    assert.ok(Math.abs(points[0].x) < 1e-8);
    assert.ok(Math.abs(points[1].x - 1) < 1e-8);
    assert.ok(Math.abs(points[1].y - 1) < 1e-6);
  });

  it('uses the expression certificate to reject positive gaps at cusps', () => {
    assert.deepEqual(findIntersections(f('sqrt(abs(x))+1e-13'), f('0'), -1, 1), []);
    assert.deepEqual(findIntersections(f('abs(sin(pi*x))^0.0625+1e-13'), f('0'), 0.5, 1), []);
  });
});

describe('integrate', () => {
  it('is exact for low-degree polynomials (Simpson)', () => {
    assert.ok(Math.abs((integrate(f('x^2'), 0, 1) as number) - 1 / 3) < 1e-10);
    assert.ok(Math.abs((integrate(f('x^3'), 0, 2) as number) - 4) < 1e-10);
  });

  it('converges for transcendental integrands', () => {
    assert.ok(Math.abs((integrate(f('sin(x)'), 0, Math.PI) as number) - 2) < 1e-8);
  });

  it('converges for finite integrals with an endpoint singular slope', () => {
    const value = integrate(f('x^0.1'), 0, 1) as number;
    assert.ok(Math.abs(value - 10 / 11) < 2e-5, String(value));
  });

  it('returns null for improper integrals across poles', () => {
    assert.equal(integrate(f('1/x'), -1, 1), null);
    /* The pole is deliberately just off both Simpson grids: reporting the
       huge aligned sample as finite area is worse than no number. */
    assert.equal(integrate(f('1/(x-0.1)^2'), 0, 1), null);
  });
});

describe('derivative', () => {
  it('matches analytic slopes', () => {
    assert.ok(Math.abs((derivative(f('x^2'), 1) as number) - 2) < 1e-6);
    assert.ok(Math.abs((derivative(f('sin(x)'), 0) as number) - 1) < 1e-8);
    assert.ok(
      Math.abs((derivative(f('sin(1000*x)'), 0.37) as number) - 1000 * Math.cos(370)) < 1e-2,
    );
  });

  it('does not mistake floating-point cancellation on a line for a corner', () => {
    const slope = derivative(f('3*x+2'), 1) as number;
    assert.ok(Math.abs(slope - 3) < 1e-8, String(slope));
  });

  it('rejects corners instead of averaging opposite one-sided slopes', () => {
    assert.equal(derivative(f('abs(x)'), 0), null);
    assert.equal(derivative(f('abs(x)+x'), 0), null);
  });
});
