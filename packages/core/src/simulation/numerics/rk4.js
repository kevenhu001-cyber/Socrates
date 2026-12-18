import { finite } from '../foundation.js';

/** Fixed-step classical RK4. The caller supplies a validated RHS. */
export function* integrateRK4(dynamics, names, state, derivative, warnings) {
  const count = Math.ceil(dynamics.duration / dynamics.step),
    step = dynamics.duration / count;
  let duration = dynamics.duration;
  // Every node stores the exact time derivative of its state at no extra
  // cost: each step's first stage k1 is evaluated precisely at the current
  // node. (Unlike FSAL methods, the classical RK4 end stage k4 is evaluated
  // at the Euler-style predictor, not at the accepted state, so it cannot be
  // reused.) The per-node derivatives enable cubic Hermite dense output
  // instead of linear interpolation between nodes.
  const trajectory = [{ t: 0, state, deriv: undefined }];
  const add = (s, k, factor) =>
    Object.fromEntries(names.map((key) => [key, s[key] + factor * k[key]]));
  let current = state;
  try {
    for (let i = 1; i <= count; i++) {
      const t = (i - 1) * step,
        k1 = derivative(current, t),
        k2 = derivative(add(current, k1, step / 2), t + step / 2),
        k3 = derivative(add(current, k2, step / 2), t + step / 2),
        k4 = derivative(add(current, k3, step), t + step);
      trajectory[trajectory.length - 1].deriv = k1;
      const next = Object.fromEntries(
        names.map((key) => [
          key,
          current[key] + (step / 6) * (k1[key] + 2 * k2[key] + 2 * k3[key] + k4[key]),
        ]),
      );
      const bad = names.find((key) => !finite(next[key]) || Math.abs(next[key]) > 1e12);
      if (bad) {
        warnings.push({
          path: `dynamics.derivatives.${bad}`,
          time: t,
          message: `Dynamics diverged at t = ${Number(t.toFixed(3))} s (state ${bad}); reduce the time step or revise the equations`,
        });
        break;
      }
      current = next;
      trajectory.push({ t: i * step, state: current, deriv: undefined });
      if (i % 32 === 0) yield;
    }
    // The final node has no following step to supply its derivative.
    const tail = trajectory[trajectory.length - 1];
    if (tail.deriv === undefined && trajectory.length > 1)
      tail.deriv = derivative(current, (trajectory.length - 1) * step);
  } catch (error) {
    const t = (trajectory.length - 1) * step;
    warnings.push({
      path: error instanceof Error && error.path ? error.path : 'dynamics',
      time: t,
      message: `Dynamics stopped at t = ${Number(t.toFixed(3))} s: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  // Keep the valid part of the history; animations stop where it ends.
  const reached = (trajectory.length - 1) * step;
  if (reached < dynamics.duration) duration = reached;
  const differentialStateAt = (time) => {
    if (!trajectory.length) return {};
    const last = trajectory.length - 1;
    const clamped = Math.max(0, Math.min(last * step, Number.isFinite(time) ? time : 0));
    const i = Math.min(Math.floor(clamped / step), Math.max(0, last - 1)),
      a = trajectory[i],
      b = trajectory[Math.min(i + 1, last)];
    if (i >= last)
      return Object.fromEntries(Object.keys(a.state).map((key) => [key, a.state[key]]));
    if (!a.deriv || !b.deriv) {
      const f = step > 0 ? clamped / step - i : 0;
      return Object.fromEntries(
        Object.keys(a.state).map((key) => [key, a.state[key] + (b.state[key] - a.state[key]) * f]),
      );
    }
    const h = b.t - a.t,
      u = h > 0 ? (clamped - a.t) / h : 0,
      u2 = u * u,
      u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1,
      h10 = u3 - 2 * u2 + u,
      h01 = -2 * u3 + 3 * u2,
      h11 = u3 - u2;
    return Object.fromEntries(
      Object.keys(a.state).map((key) => [
        key,
        h00 * a.state[key] + h10 * h * a.deriv[key] + h01 * b.state[key] + h11 * h * b.deriv[key],
      ]),
    );
  };

  return {
    duration,
    stateAt: differentialStateAt,
    eventTimes: [],
    diagnostics: {
      acceptedSteps: Math.max(0, trajectory.length - 1),
      rejectedSteps: 0,
      events: 0,
      minStep: step,
      maxStep: step,
    },
  };
}
