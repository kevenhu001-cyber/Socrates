import { describe, expect, it } from 'vitest';
import { mathLabelSource } from '../../../lib/latex.ts';
import { labelMathHtml } from './typesetMath.ts';

describe('visualization label math', () => {
  it('prepares compact textbook notation without rewriting identifiers', () => {
    expect(mathLabelSource('U_AB')).toBe('$U_{AB}$');
    expect(mathLabelSource('Voltage U_AB')).toBe('Voltage $U_{AB}$');
    expect(mathLabelSource('R_1')).toBe('$R_{1}$');
    expect(mathLabelSource('x^2')).toBe('$x^{2}$');
    expect(mathLabelSource('request_id')).toBeNull();
    expect(mathLabelSource('file_name')).toBeNull();
    expect(mathLabelSource('x_max')).toBeNull();
  });

  it('renders inline Markdown and math while escaping model-supplied markup', () => {
    const html = labelMathHtml('**Voltage** $U_{AN}$');
    expect(html).toContain('<strong>Voltage</strong>');
    expect(html).toContain('katex');

    const unsafe = labelMathHtml('<img src=x onerror=alert(1)> $R_1$');
    expect(unsafe).not.toContain('<img');
    expect(unsafe).toContain('&lt;img');
  });

  it('keeps currency and literal code as text', () => {
    expect(labelMathHtml('Costs $5 and $10')).toBeNull();
    expect(labelMathHtml('`$x$`')).toContain('<code>$x$</code>');
  });

  it('can emit native MathML for opaque sandboxed frames', () => {
    const html = labelMathHtml('$R_1$', 'mathml');
    expect(html).toContain('<math');
    expect(html).not.toContain('katex-html');
  });
});
