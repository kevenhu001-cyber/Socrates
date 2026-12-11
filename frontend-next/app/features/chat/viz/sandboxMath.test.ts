import { describe, expect, it } from 'vitest';
import { sandboxMathScript } from './sandboxMath.ts';

describe('sandboxMathScript', () => {
  it('emits a self-contained handshake script for the opaque frame', () => {
    const script = sandboxMathScript();
    expect(script.startsWith('<script>')).toBe(true);
    expect(script.endsWith('</script>')).toBe(true);
    expect(script).toContain('socrates-viz-math-result');
    expect(script).toContain('socrates-viz-math');
    expect(script).toContain('foreignObject');
    expect(script).toContain('data-viz-math');
  });

  it('carries the shared math trigger rather than a drifting copy', () => {
    const script = sandboxMathScript();
    expect(script).toContain('frac');
    expect(script).toContain('leftrightarrow');
  });
});
