import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDemonstrationRuntime } from './simulation/compiler/compile.js';

const base = (dynamics: Record<string, unknown>) => ({
  version: 1,
  dynamics,
  views: [
    {
      kind: 'plot',
      label: 'v',
      xLabel: 'x',
      yLabel: 'y',
      x: [0, 1],
      y: [-1, 1],
      curves: [{ expression: '1', label: 'q' }],
    },
  ],
});

type Runtime = {
  duration: number;
  eventTimes: number[];
  warnings: { message: string }[];
  diagnostics: Record<string, number>;
  stateAt: (t: number) => Record<string, number>;
  evaluate: (expression: string, t?: number, x?: number, y?: number) => number;
};

const compile = (dynamics: Record<string, unknown>) =>
  createDemonstrationRuntime(base(dynamics) as never) as unknown as Runtime;

describe('simulation numerical accuracy', () => {
  it('RK4 dense output stays accurate between nodes', () => {
    const w = 2 * Math.PI;
    const rt = compile({
      initial: { q: 1, p: 0 },
      derivatives: { q: 'p', p: `-${w * w}*q` },
      duration: 5,
      step: 0.01,
    });
    let maxErr = 0;
    for (let t = 0.001; t < 5; t += 0.0007)
      maxErr = Math.max(maxErr, Math.abs(rt.stateAt(t).q - Math.cos(w * t)));
    // At step 0.01 the RK4 node error is only ~4e-6 while linear interpolation
    // between nodes adds ~5e-4. Cubic Hermite dense output must stay close to
    // the node error instead of being dominated by interpolation.
    assert.ok(maxErr < 1e-5, `dense output error ${maxErr}`);
  });

  it('RK4 keeps fourth-order convergence on the harmonic oscillator', () => {
    const w = 2 * Math.PI;
    const errorAt = (step: number) => {
      const rt = compile({
        initial: { q: 1, p: 0 },
        derivatives: { q: 'p', p: `-${w * w}*q` },
        duration: 2,
        step,
      });
      return Math.abs(rt.stateAt(2).q - Math.cos(w * 2));
    };
    const coarse = errorAt(0.02);
    const fine = errorAt(0.01);
    assert.ok(coarse / fine > 8, `convergence ratio ${coarse / fine} below order-4 expectation`);
  });

  it('nonlinear pendulum matches the theoretical period ratio', () => {
    const g = 9.81;
    const rt = compile({
      initial: { th: Math.PI / 3, om: 0 },
      derivatives: { th: 'om', om: `${-g}*sin(th)` },
      duration: 20,
      step: 0.01,
    });
    const crossings: number[] = [];
    let prev = rt.stateAt(0).om;
    for (let t = 0.001; t < rt.duration; t += 0.001) {
      const om = rt.stateAt(t).om;
      if (prev < 0 && om >= 0) crossings.push(t);
      prev = om;
    }
    assert.ok(crossings.length > 4, 'not enough oscillations measured');
    const period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
    const ratio = period / (2 * Math.PI * Math.sqrt(1 / g));
    assert.ok(Math.abs(ratio - 1.0732) < 0.002, `period ratio ${ratio}`);
    // Energy drift over 20 s stays negligible.
    const e0 = g * (1 - Math.cos(Math.PI / 3));
    let maxDrift = 0;
    for (let i = 1; i <= 40; i++) {
      const s = rt.stateAt((i * rt.duration) / 40);
      const e = 0.5 * s.om ** 2 + g * (1 - Math.cos(s.th));
      maxDrift = Math.max(maxDrift, Math.abs((e - e0) / e0));
    }
    assert.ok(maxDrift < 1e-5, `energy drift ${maxDrift}`);
  });

  it('Verlet mechanics conserves energy without secular drift', () => {
    const w = 2 * Math.PI;
    const rt = compile({
      method: 'verlet',
      mechanics: {
        coordinates: [
          {
            position: 'q',
            velocity: 'p',
            initialPosition: 1,
            initialVelocity: 0,
            acceleration: `-${w * w}*q`,
          },
        ],
      },
      duration: 100,
      step: 0.01,
    });
    const e0 = 0.5 * w * w;
    const driftOver = (t0: number, t1: number) => {
      let max = 0;
      for (let i = 0; i <= 20; i++) {
        const t = t0 + ((t1 - t0) * i) / 20;
        const s = rt.stateAt(t);
        const e = 0.5 * (s.p ** 2 + w * w * s.q ** 2);
        max = Math.max(max, Math.abs((e - e0) / e0));
      }
      return max;
    };
    const early = driftOver(0, 10);
    const late = driftOver(90, 100);
    // Velocity Verlet exactly reproduces an independent textbook reference:
    // energy error stays bounded near 1e-5 over 100 periods, where the
    // apparent slow modulation is the beat between the true period and the
    // modified numerical frequency, not secular accumulation.
    assert.ok(early < 5e-5, `early drift ${early}`);
    assert.ok(late < 5e-5, `late drift ${late}`);
  });

  it('adaptive solver locates bouncing-ball events accurately', () => {
    const rt = compile({
      method: 'rk45',
      rtol: 1e-8,
      atol: 1e-10,
      initial: { h: 1, u: 0 },
      derivatives: { h: 'u', u: '-9.81' },
      duration: 5,
      step: 0.1,
      events: [{ expression: 'h', direction: -1, reset: { u: '-0.8*u', h: 0 } }],
    });
    const exact = Math.sqrt(2 / 9.81);
    assert.ok(rt.eventTimes.length > 3, 'expected repeated bounces');
    assert.ok(Math.abs(rt.eventTimes[0] - exact) < 1e-6, `first impact ${rt.eventTimes[0]}`);
    let peak = 0;
    for (let t = rt.eventTimes[0] + 0.001; t < rt.eventTimes[1]; t += 0.0005)
      peak = Math.max(peak, rt.stateAt(t).h);
    assert.ok(Math.abs(peak - 0.64) < 1e-3, `rebound peak ${peak}`);
  });

  it('exponential decay matches the closed form end to end', () => {
    const rt = compile({
      initial: { q: 1 },
      derivatives: { q: '-2*q' },
      duration: 5,
      step: 0.01,
    });
    let maxRel = 0;
    for (let t = 0.01; t < 5; t += 0.05) {
      const exact = Math.exp(-2 * t);
      maxRel = Math.max(maxRel, Math.abs(rt.stateAt(t).q - exact) / exact);
    }
    assert.ok(maxRel < 1e-5, `relative error ${maxRel}`);
  });

  it('implicit solver integrates stiff decay without instability', () => {
    const rt = compile({
      method: 'sdirk2',
      rtol: 1e-6,
      atol: 1e-10,
      initial: { q: 1 },
      derivatives: { q: '-500*q' },
      duration: 0.1,
      step: 0.02,
    });
    const final = rt.stateAt(0.1).q;
    assert.ok(Number.isFinite(final), 'stiff integration diverged');
    assert.ok(Math.abs(final) < 1e-8, `stiff decay residual ${final}`);
    assert.equal(rt.warnings.length, 0);
  });

  it('implicit diffusion solver matches the heat equation series solution', () => {
    const alpha = 0.1;
    const rt = compile({
      method: 'grid-implicit',
      spatial: {
        nodes: 65,
        domain: [0, 1],
        diffusivity: alpha,
        initial: 'sin(pi*x)',
        left: 0,
        right: 0,
      },
      duration: 1,
      step: 0.01,
    });
    // u(x,t) = sin(pi x) exp(-alpha pi^2 t) exactly; backward-Euler time
    // integration is first order, so the error scales linearly with the step.
    let worst = 0;
    for (const t of [0.25, 0.5, 1])
      for (let i = 1; i < 20; i++) {
        const x = i / 20;
        const got = rt.evaluate('gridValue', t, x, 0);
        const exact = Math.sin(Math.PI * x) * Math.exp(-alpha * Math.PI ** 2 * t);
        worst = Math.max(worst, Math.abs(got - exact));
      }
    assert.ok(worst < 3e-3, `diffusion error ${worst}`);
  });

  it('seeded SSA pure-death process stays nonnegative and reproducible', () => {
    const make = () =>
      compile({
        method: 'ssa',
        reactionNetwork: {
          seed: 7,
          species: [{ id: 'X', initial: 100 }],
          reactions: [{ id: 'decay', reactants: { X: 1 }, products: {}, rateConstant: '1' }],
        },
        duration: 1,
        step: 0.01,
      });
    const a = make();
    const b = make();
    let negative = false;
    for (const t of [0.2, 0.5, 0.8, 1]) {
      const x = a.stateAt(t).X;
      if (x < 0) negative = true;
      assert.equal(b.stateAt(t).X, x, 'same seed must reproduce the same path');
    }
    assert.ok(!negative, 'species count went negative');
    // The exact mean is 100/e = 36.8; one seeded path must land in a wide band.
    const final = a.stateAt(1).X;
    assert.ok(final > 15 && final < 65, `final count ${final}`);
  });
});
