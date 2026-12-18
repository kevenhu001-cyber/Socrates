import test from 'node:test';
import assert from 'node:assert/strict';
import { validateIntelligentUi } from '../src/services/intelligentUi.js';
import { intelligentUiFeedback } from '../src/services/intelligentUiFeedback.js';

const panel = { id: 'root', type: 'panel', title: 'Simulation' };
const demo = (dynamics) => ({
  version: 1,
  nodes: [
    panel,
    {
      id: 'sim',
      type: 'demonstration',
      parent: 'root',
      title: 'Sim',
      program: {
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
      },
    },
  ],
});

test('runtime probe rejects a divergent wrong-sign oscillator', () => {
  const result = validateIntelligentUi(
    demo({
      initial: { q: 1, p: 0 },
      derivatives: { q: 'p', p: '+40*q' },
      duration: 10,
      step: 0.01,
    }),
  );
  assert.equal(result.ok, false);
  assert.equal(result.failure.stage, 'demonstration');
  assert.match(result.error, /diverged|Dynamics/);
  const feedback = intelligentUiFeedback(result.error, result.failure);
  assert.match(feedback.correction, /negative restoring\/damping signs/);
  assert.match(feedback.userMessage, /发散/);
});

test('runtime probe rejects nonfinite initial states before delivery', () => {
  const result = validateIntelligentUi(
    demo({ initial: { q: 'sqrt(-1)' }, derivatives: { q: '-q' }, duration: 1, step: 0.01 }),
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /initial/i);
});

test('runtime probe rejects a singular mass matrix', () => {
  const result = validateIntelligentUi(
    demo({
      method: 'rk45',
      massMatrix: [
        [1, 2],
        [2, 4],
      ],
      initial: { q: 1, p: 0 },
      derivatives: { q: 'p', p: '-q' },
      duration: 1,
      step: 0.1,
    }),
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /[Mm]ass matrix/);
});

test('runtime probe rejects oscillations sampled too coarsely', () => {
  const result = validateIntelligentUi(
    demo({
      initial: { q: 1, p: 0 },
      derivatives: { q: 'p', p: '-2500*q' },
      duration: 5,
      step: 0.05,
    }),
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /samples per period/);
  const feedback = intelligentUiFeedback(result.error, result.failure);
  assert.match(feedback.userMessage, /采样/);
});

test('runtime probe accepts healthy, growing and chaotic dynamics', () => {
  for (const dynamics of [
    { initial: { q: 1, p: 0 }, derivatives: { q: 'p', p: '-4*q' }, duration: 5, step: 0.01 },
    { initial: { q: 1 }, derivatives: { q: '0.5*q' }, duration: 10, step: 0.01 },
    {
      initial: { q: 1, r: 1, s: 1 },
      derivatives: { q: '10*(r-q)', r: 'q*(28-s)-r', s: 'q*r-8/3*s' },
      duration: 10,
      step: 0.005,
    },
    { initial: { q: 1, p: 0 }, derivatives: { q: 'p', p: '-2500*q' }, duration: 5, step: 0.002 },
  ])
    assert.equal(validateIntelligentUi(demo(dynamics)).ok, true, JSON.stringify(dynamics));
});

test('programs without dynamics pass the probe unchanged', () => {
  const document = {
    version: 1,
    nodes: [
      panel,
      {
        id: 'sim',
        type: 'demonstration',
        parent: 'root',
        title: 'Static',
        program: {
          version: 1,
          definitions: { f: 'x^2' },
          views: [
            {
              kind: 'plot',
              label: 'v',
              xLabel: 'x',
              yLabel: 'y',
              x: [0, 1],
              y: [0, 1],
              curves: [{ expression: 'f', label: 'f' }],
            },
          ],
        },
      },
    ],
  };
  assert.equal(validateIntelligentUi(document).ok, true);
});
