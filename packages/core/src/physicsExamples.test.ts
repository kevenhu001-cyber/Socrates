import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PHYSICS_EXAMPLES } from './physicsExamples.js';
import { validateDemonstration } from './simulation/compiler/validate.js';
import { probeDemonstrationRuntime } from './simulation/compiler/probe.js';

/* The demonstration guide presents these as validated editable starting
   points. Pin that claim: every example must pass static validation AND the
   runtime probe that executes the program exactly like the browser does, so
   the model never copies a broken template. */
describe('physics example programs', () => {
  for (const [id, program] of Object.entries(PHYSICS_EXAMPLES)) {
    it(`${id} passes static validation and the runtime probe`, () => {
      const staticResult = validateDemonstration(program);
      assert.equal(
        staticResult.ok,
        true,
        `${id} static validation: ${staticResult.ok ? '' : (staticResult as { error?: string }).error}`,
      );
      const probe = probeDemonstrationRuntime(program);
      assert.equal(
        probe.ok,
        true,
        `${id} runtime probe: ${probe.ok ? '' : (probe as { message?: string }).message}`,
      );
    });
  }

  it('covers the standard teaching experiments the guide advertises', () => {
    const ids = Object.keys(PHYSICS_EXAMPLES);
    // These are the canonical first-year experiments a model asks for most;
    // removing one silently degrades the guide, so pin their presence.
    for (const expected of ['oscillator', 'pendulum', 'keplerOrbit', 'rcCharging', 'seriesRlc'])
      assert.ok(ids.includes(expected), `missing example ${expected}`);
  });
});
