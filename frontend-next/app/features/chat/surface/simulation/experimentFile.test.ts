import { describe, expect, it } from 'vitest';
import {
  EXPERIMENT_ARTIFACT_TYPE,
  EXPERIMENT_FILE_VERSION,
  experimentFitsModel,
  extractExperimentShareToken,
  parseExperimentText,
  sameSource,
  type ExperimentFile,
} from './experimentFile';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import type { ScanMetric, SolverControls } from './protocol';

const source = {
  kind: 'demonstration' as const,
  program: {
    version: 1,
    parameters: [
      { id: 'k', label: 'Stiffness', value: 4, min: 1, max: 8 },
      { id: 'c', label: 'Damping', value: 0.4, min: 0, max: 5 },
    ],
    views: [],
  },
};
const parameters: DemonstrationParameter[] = [
  { id: 'k', label: 'Stiffness', value: 4, min: 1, max: 8 },
  { id: 'c', label: 'Damping', value: 0.4, min: 0, max: 5 },
];
const metrics: ScanMetric[] = [{ view: 2, metric: 0, label: 'Energy', unit: 'J' }];
const solverControls: SolverControls = {
  defaults: { method: 'rk45', step: 0.02, rtol: 1e-6, atol: 1e-9 },
  methods: ['rk4', 'rk45', 'sdirk2'],
  duration: 12,
};

const snapshot: ExperimentFile = {
  version: EXPERIMENT_FILE_VERSION,
  kind: EXPERIMENT_ARTIFACT_TYPE,
  source,
  values: { k: 4, c: 0.4 },
  time: 2,
  density: 2,
  solver: { method: 'rk45', step: 0.02, rtol: 1e-6, atol: 1e-9 },
  comparisons: [{ id: 1, values: { k: 2, c: 0 }, solver: undefined }],
  scan: {
    config: { parameter: 'k', view: 2, metric: 0, min: 1, max: 8, count: 5 },
    values: { k: 4, c: 0.4 },
    time: 2,
  },
  scan2d: {
    config: {
      xParameter: 'k',
      yParameter: 'c',
      view: 2,
      metric: 0,
      xMin: 1,
      xMax: 8,
      xCount: 5,
      yMin: 0,
      yMax: 5,
      yCount: 4,
    },
    values: { k: 4, c: 0.4 },
    solver: { method: 'rk45', step: 0.02, rtol: 1e-6, atol: 1e-9 },
    time: 2,
  },
  scanMode: '2d',
};

describe('experiment files', () => {
  it('round-trips a version 2 experiment with both scan modes', () => {
    const parsed = parseExperimentText(JSON.stringify(snapshot));
    expect(parsed).toEqual(snapshot);
    expect(experimentFitsModel(parsed!, parameters, metrics, solverControls)).toBe(true);
  });

  it('still accepts version 1 files without 2D scan data', () => {
    const legacy = {
      version: 1,
      kind: 'socrates-experiment',
      source,
      values: { k: 4, c: 0.4 },
      time: 1,
      density: 1,
      comparisons: [],
      scan: snapshot.scan,
    };
    const parsed = parseExperimentText(JSON.stringify(legacy));
    expect(parsed?.version).toBe(1);
    expect(parsed?.scan2d).toBeUndefined();
    expect(experimentFitsModel(parsed!, parameters, metrics, solverControls)).toBe(true);
  });

  it('rejects malformed JSON, unknown kinds and oversized payloads', () => {
    expect(parseExperimentText('{')).toBeNull();
    expect(parseExperimentText(JSON.stringify({ ...snapshot, kind: 'other' }))).toBeNull();
    expect(
      parseExperimentText(
        JSON.stringify({
          ...snapshot,
          scan2d: { ...snapshot.scan2d, config: { ...snapshot.scan2d!.config, yCount: 10 } },
        }),
      ),
    ).toBeNull();
    expect(parseExperimentText(' '.repeat(400_001))).toBeNull();
  });

  it('rejects experiments that do not fit the current model', () => {
    expect(
      experimentFitsModel(snapshot, parameters, metrics, {
        ...solverControls,
        methods: ['sdirk2'],
      }),
    ).toBe(false);
    expect(
      experimentFitsModel(snapshot, parameters, [{ view: 0, metric: 0 }], solverControls),
    ).toBe(false);
    expect(
      experimentFitsModel(
        { ...snapshot, values: { k: 100, c: 0.4 } },
        parameters,
        metrics,
        solverControls,
      ),
    ).toBe(false);
    expect(
      experimentFitsModel(
        {
          ...snapshot,
          scan2d: { ...snapshot.scan2d!, config: { ...snapshot.scan2d!.config, yParameter: 'k' } },
        },
        parameters,
        metrics,
        solverControls,
      ),
    ).toBe(false);
    expect(
      experimentFitsModel(
        { ...snapshot, comparisons: [{ id: 1, values: { missing: 1 } }] },
        parameters,
        metrics,
        solverControls,
      ),
    ).toBe(false);
  });
});

describe('experiment source and links', () => {
  it('compares sources independent of object key order', () => {
    expect(
      sameSource(
        { kind: 'demonstration', program: { version: 1, views: [], parameters: [] } },
        { kind: 'demonstration', program: { parameters: [], views: [], version: 1 } },
      ),
    ).toBe(true);
    expect(sameSource(source, { ...source, program: { ...source.program, version: 2 } })).toBe(
      false,
    );
  });

  it('extracts share tokens from relative and absolute links only', () => {
    expect(extractExperimentShareToken('/a/Experiment_token-123456')).toBe(
      'Experiment_token-123456',
    );
    expect(extractExperimentShareToken('https://socrates.example/a/share-token-123456?x=1')).toBe(
      'share-token-123456',
    );
    expect(extractExperimentShareToken('https://socrates.example/chat/abc')).toBeNull();
    expect(extractExperimentShareToken('{"kind":"socrates-experiment"}')).toBeNull();
    expect(extractExperimentShareToken('a/short')).toBeNull();
  });
});
