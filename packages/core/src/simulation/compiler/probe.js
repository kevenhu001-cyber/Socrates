import { createDemonstrationRuntime } from './compile.js';

/**
 * Runtime smoke validation for demonstration programs. Static validation
 * accepts programs that only fail when the equations are actually evaluated:
 * nonfinite initial states, singular mass matrices, divergent dynamics and
 * fixed-step oscillations sampled too coarsely to represent. The browser
 * compiles the exact same runtime, so probing here rejects what would break
 * on the client, while the model can still correct it.
 *
 * Fixed-step methods (rk4, verlet) integrate with a constant step, so a
 * sustained oscillation needs enough samples per period; adaptive methods
 * control their own error and are exempt. Below roughly one period per
 * eight samples the numerical result is meaningless aliasing.
 */
const MIN_SAMPLES_PER_PERIOD = 8;

const oscillationIssue = (runtime, dynamics, stateNames) => {
  const method = dynamics?.method ?? 'rk4';
  if (method !== 'rk4' && method !== 'verlet') return null;
  const step = dynamics.step;
  if (!(step > 0)) return null;
  const duration = runtime.duration;
  if (!(duration > step * 4)) return null;
  const probes = Math.min(2000, Math.max(64, Math.ceil(duration / (step / 6))));
  const dtProbe = duration / probes;
  for (const name of stateNames) {
    const values = [];
    let min = Infinity,
      max = -Infinity;
    for (let i = 0; i <= probes; i++) {
      const value = runtime.stateAt(dtProbe * i)[name];
      if (!Number.isFinite(value)) return null;
      values.push(value);
      if (value < min) min = value;
      if (value > max) max = value;
    }
    const range = max - min;
    if (!(range > 0)) continue;
    /* Locate extrema with amplitude hysteresis: a reversal only counts after
       the signal moves against the running trend by at least a small fraction
       of its total range. This is offset-independent, so oscillations centred
       away from zero are detected just like centred ones, and it ignores
       numerical noise in flat regions as well as the tail of a decaying
       oscillation. The median extremum spacing is half the period. */
    const hysteresis = range * 0.02;
    const extrema = [];
    let trend = 0,
      extreme = values[0],
      sinceReversal = 0;
    for (let i = 1; i < values.length; i++) {
      const value = values[i];
      if (trend >= 0) {
        if (value >= extreme) {
          sinceReversal = value - extreme;
          extreme = value;
        } else if (extreme - value > hysteresis && sinceReversal >= 0) {
          extrema.push(i);
          trend = -1;
          extreme = value;
        }
      }
      if (trend <= 0) {
        if (value <= extreme) {
          sinceReversal = extreme - value;
          extreme = value;
        } else if (value - extreme > hysteresis) {
          extrema.push(i);
          trend = 1;
          extreme = value;
        }
      }
    }
    if (extrema.length < 3) continue;
    const spacings = [];
    for (let i = 1; i < extrema.length; i++) spacings.push(extrema[i] - extrema[i - 1]);
    spacings.sort((a, b) => a - b);
    const medianSpacing = spacings[Math.floor(spacings.length / 2)];
    const period = 2 * medianSpacing * dtProbe;
    if (period / step < MIN_SAMPLES_PER_PERIOD)
      return {
        path: 'dynamics.step',
        message: `State ${name} oscillates with a period of about ${Number(period.toPrecision(2))} but the fixed step ${step} gives only ${Number((period / step).toFixed(1))} samples per period; reduce the step below ${Number((period / 20).toPrecision(2))} or use an adaptive solver`,
      };
  }
  return null;
};

export function probeDemonstrationRuntime(program) {
  let runtime;
  try {
    runtime = createDemonstrationRuntime(program);
  } catch (error) {
    return {
      ok: false,
      path: error instanceof Error && error.path ? error.path : 'dynamics',
      message: error instanceof Error ? error.message : String(error),
    };
  }
  const warning = (runtime.warnings ?? []).find((entry) => entry && entry.message);
  if (warning)
    return {
      ok: false,
      path: warning.path ?? 'dynamics',
      message: warning.message,
    };
  const dynamics = program?.dynamics;
  if (dynamics && typeof dynamics === 'object') {
    const issue = oscillationIssue(runtime, dynamics, Object.keys(dynamics.initial ?? {}));
    if (issue) return { ok: false, ...issue };
  }
  return { ok: true };
}
