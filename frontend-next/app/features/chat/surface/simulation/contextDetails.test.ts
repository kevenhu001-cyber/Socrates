import { describe, expect, it } from 'vitest';
import { simulationContextDetails } from './contextDetails';
import type { SimulationFrame } from './protocol';

const frame: SimulationFrame = {
  duration: 12,
  time: 2.5,
  comparisons: [],
  eventTimes: [2.5, 8],
  warnings: [],
  presets: [],
  views: [
    {
      kind: 'metrics',
      items: [
        { label: 'Measured value', value: 6, unit: 'm/s' },
        { label: 'Unbounded estimate', value: Number.POSITIVE_INFINITY },
        { value: 99 },
      ],
    },
  ],
};

describe('simulationContextDetails', () => {
  it('puts playback and live metric readouts into model context', () => {
    const details = simulationContextDetails({
      frame,
      values: { gain: 2 },
      defaults: { gain: 1 },
      parameters: [{ id: 'gain', label: 'Gain', min: 1, max: 3, step: 1, value: 1 }],
      time: 2.5,
      playing: true,
      pipPinned: false,
    });
    expect(details).toContain('playback: playing at 2.5/12 s (event 1 of 2)');
    expect(details).toContain('Measured value: 6 m/s');
    expect(details).toContain('Unbounded estimate: —');
    expect(details).toContain('Gain: 2');
    expect(details).not.toContain('99');
  });

  it('describes PiP compaction without inventing parameter changes', () => {
    const details = simulationContextDetails({
      frame,
      values: { gain: 1 },
      defaults: { gain: 1 },
      parameters: [{ id: 'gain', label: 'Gain', min: 1, max: 3, step: 1, value: 1 }],
      time: 0,
      playing: false,
      pipPinned: true,
    });
    expect(details).toContain('display: floating PiP');
    expect(details).not.toContain('Gain:');
  });

  it('includes the experiment baseline in follow-up context', () => {
    const details = simulationContextDetails({
      frame: {
        ...frame,
        comparisons: [
          {
            id: 1,
            time: 2.5,
            warnings: [],
            views: [{ kind: 'metrics', items: [{ value: 4, unit: 'm/s' }] }],
          },
        ],
      },
      values: { gain: 1 },
      defaults: { gain: 1 },
      baseline: { gain: 2 },
      parameters: [{ id: 'gain', label: 'Gain', min: 1, max: 3, step: 1, value: 1 }],
      time: 2.5,
      playing: false,
      pipPinned: false,
    });
    expect(details).toContain('Measured value: 6 m/s (baseline 4 m/s)');
    expect(details).toContain('Gain: 1 (baseline 2)');
  });
});
