import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { preloadKatexPlugins } from '../lib/mathHint';
import { RichText } from './RichText';

describe('shared rich text', () => {
  it('renders block Markdown structure', () => {
    const html = renderToString(h(RichText, { text: '## Result\n\n- **bold** item' }));
    expect(html).toContain('<h2');
    expect(html).toContain('<ul>');
    expect(html).toContain('<strong>bold</strong>');
  });

  it('typesets complete inline math inside compact labels', async () => {
    await preloadKatexPlugins();
    const html = renderToString(
      h(RichText, { inline: true, text: 'Ratio $\\frac{V}{I}$ and vector $\\vec{v}$' }),
    );
    expect(html).toContain('katex');
    expect(html).toContain('mfrac');
    expect(html).toContain('mover');
    expect(html).not.toMatch(/<p[\s>]/);
  });

  it('typesets compact textbook notation without rewriting identifiers', async () => {
    await preloadKatexPlugins();
    const html = renderToString(h(RichText, { inline: true, text: 'Voltage U_AB' }));
    expect(html).toContain('msub');
    expect(renderToString(h(RichText, { inline: true, text: 'request_id' }))).not.toContain('msub');
  });

  it('keeps anchors only when inline links are allowed', () => {
    const text = 'See [the reference](https://example.org/ref) for details';
    const stripped = renderToString(h(RichText, { inline: true, text }));
    expect(stripped).not.toContain('<a');
    expect(stripped).toContain('the reference');
    const linked = renderToString(h(RichText, { inline: true, links: true, text }));
    expect(linked).toContain('<a href="https://example.org/ref"');
  });

  it('keeps markup escaped rather than executable', () => {
    const html = renderToString(
      h(RichText, { inline: true, text: '**safe** <img src=x onerror=alert(1)>' }),
    );
    expect(html).toContain('<strong>safe</strong>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
