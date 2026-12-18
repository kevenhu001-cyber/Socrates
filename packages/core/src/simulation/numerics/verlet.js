import { finite } from '../foundation.js';

function* integrateVerlet(d, s, state, derivative, warnings) {
  const count = Math.ceil(d.duration / d.step),
    h = d.duration / count,
    coords = s.coordinates,
    names = Object.keys(state),
    n = names.length;
  const frames = new Float64Array((count + 1) * n),
    derivs = new Float64Array((count + 1) * n);
  let completed = 0;
  const store = (i, q, dq) => {
    for (let j = 0; j < n; j++) {
      frames[i * n + j] = q[names[j]];
      if (dq) derivs[i * n + j] = dq[names[j]];
    }
  };
  // Velocity Verlet evaluates the acceleration at the accepted state, so the
  // per-node time derivatives are exact. Keeping them enables cubic Hermite
  // dense output instead of linear interpolation at no extra cost.
  store(0, state, null);
  const valid = (v) => Object.values(v).every((q) => finite(q) && Math.abs(q) <= 1e12);
  let current = state;
  try {
    let a = derivative(current, 0);
    store(0, state, a);
    for (let i = 1; i <= count; i++) {
      const next = { ...current };
      for (const q of coords) {
        next[q.velocity] = current[q.velocity] + (h * a[q.velocity]) / 2;
        next[q.position] = current[q.position] + h * next[q.velocity];
      }
      if (!valid(next)) throw new Error('Nonfinite Verlet predictor');
      const b = derivative(next, i * h);
      for (const q of coords) next[q.velocity] += (h * b[q.velocity]) / 2;
      if (!valid(next)) throw new Error('Nonfinite Verlet step');
      store(i, next, b);
      completed = i;
      current = next;
      a = b;
      if (i % 32 === 0) yield;
    }
  } catch (error) {
    warnings.push({ path: 'dynamics.mechanics', time: completed * h, message: String(error) });
  }
  const duration = completed === count ? d.duration : completed * h;
  return {
    duration,
    eventTimes: [],
    diagnostics: {
      acceptedSteps: completed,
      rejectedSteps: 0,
      events: 0,
      minStep: h,
      maxStep: h,
      storedValues: frames.length,
    },
    stateAt(t) {
      const u = Math.max(0, Math.min(completed, (finite(t) ? t : 0) / h)),
        i = Math.min(Math.floor(u), Math.max(0, completed - 1)),
        ai = i * n,
        bi = Math.min(i + 1, completed) * n;
      if (i >= completed || completed === 0)
        return Object.fromEntries(names.map((k, j) => [k, frames[ai + j]]));
      const uh = u - i,
        u2 = uh * uh,
        u3 = u2 * uh;
      const h00 = 2 * u3 - 3 * u2 + 1,
        h10 = u3 - 2 * u2 + uh,
        h01 = -2 * u3 + 3 * u2,
        h11 = u3 - u2;
      return Object.fromEntries(
        names.map((k, j) => [
          k,
          h00 * frames[ai + j] +
            h10 * h * derivs[ai + j] +
            h01 * frames[bi + j] +
            h11 * h * derivs[bi + j],
        ]),
      );
    },
  };
}

export { integrateVerlet };
