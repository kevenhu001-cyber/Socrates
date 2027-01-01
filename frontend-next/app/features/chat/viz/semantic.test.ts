import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SemanticFigure } from './semantic';
import type { VizSpec } from './spec';

function spec(template: string, items: unknown[]): VizSpec {
  return {
    version: 1,
    template,
    title: `${template} fixture`,
    payload: { items },
    caption: '',
    accessibilitySummary: '',
  } as unknown as VizSpec;
}

function render(template: string, items: unknown[]): string {
  return renderToStaticMarkup(createElement(SemanticFigure, { spec: spec(template, items) }));
}

function renderPayload(template: string, payload: Record<string, unknown>): string {
  const base = spec(template, []);
  return renderToStaticMarkup(
    createElement(SemanticFigure, { spec: { ...base, payload } }),
  );
}

describe('semantic figure layouts', () => {
  it('draws a desktop timeline as alternating markers on one axis', () => {
    const html = render('timeline', [
      { label: 'Start', value: '2020' },
      { label: 'Growth', value: '2022' },
      { label: 'Peak', value: '2024' },
    ]);
    expect(html).toContain('viewBox="0 0 760 188"');
    expect(html.match(/<circle/g)).toHaveLength(3);
    expect(html).toContain('Start');
    expect(html).not.toContain('NaN');
  });

  it('wraps process steps into a serpentine grid with arrows', () => {
    const html = render('process', [
      { label: 'Collect', detail: 'Gather inputs' },
      { label: 'Model', detail: 'Fit parameters' },
      { label: 'Review', detail: 'Check residuals' },
      { label: 'Ship', detail: 'Publish report' },
      { label: 'Measure', detail: 'Track outcome' },
    ]);
    expect(html).toContain('<marker');
    expect(html.match(/<rect/g)).toHaveLength(5);
    expect(html.match(/marker-end=/g)).toHaveLength(4);
    expect(html).not.toContain('NaN');
  });

  it('lays comparison cards out in responsive columns', () => {
    const html = render('comparison', [
      { label: 'Alpha', value: '12 ms', detail: 'Lower latency' },
      { label: 'Beta', value: '31 ms', detail: 'Higher cost' },
    ]);
    expect(html).toContain('viewBox="0 0 760 120"');
    expect(html.match(/<rect/g)).toHaveLength(2);
    expect(html).toContain('12 ms');
  });

  it('sorts number-line marks and keeps their coordinates finite', () => {
    const html = render('number_line', [
      { label: 'Zero', value: 0 },
      { label: 'Ten', value: 10 },
      { label: 'Five', value: 5 },
      { label: 'Nine', value: 9 },
      { label: 'One', value: 1 },
    ]);
    expect(html).toContain('viewBox="0 0 760 196"');
    expect(html.match(/<circle/g)).toHaveLength(5);
    expect(html.indexOf('Zero')).toBeLessThan(html.indexOf('Ten'));
    expect(html).not.toMatch(/NaN|undefined/);
  });

  it('draws a knowledge graph with connected nodes', () => {
    const html = renderPayload('knowledge_graph', {
      nodes: [
        { id: 'root', label: 'Derivative', role: 'root', detail: 'Rate of change' },
        { id: 'slope', label: 'Slope' },
        { id: 'limit', label: 'Limit' },
      ],
      edges: [
        { from: 'root', to: 'slope', label: 'measured by' },
        { from: 'root', to: 'limit', label: 'defined with' },
      ],
    });
    expect(html).toContain('viewBox="0 0 760 280"');
    expect(html.match(/<line/g)).toHaveLength(2);
    expect(html).toContain('Derivative');
    expect(html).toContain('measured by');
    expect(html).not.toContain('NaN');
  });

  it('renders an exercise set with answer disclosure', () => {
    const html = render('exercises', [
      { label: 'Differentiate x squared.', detail: 'The derivative is 2x.' },
      { label: 'Find the slope at 3.', detail: '6' },
    ]);
    expect(html).toContain('<details');
    expect(html).toContain('Answer');
    expect(html).toContain('Differentiate');
    expect(html).toContain('2x');
  });

  it('arranges typography blocks with lead, quote and note roles', () => {
    const html = render('typography', [
      { label: 'Derivative', detail: 'A measure of change.', role: 'lead' },
      { label: 'Geometric meaning', detail: 'The tangent slope.' },
      { label: 'Cauchy', detail: 'The limit defines it.', role: 'quote' },
      { label: 'Keep in mind', detail: 'Not the function value.', role: 'note' },
    ]);
    expect(html).toContain('A measure of change.');
    expect(html).toContain('<figure');
    expect(html).toContain('Cauchy');
    expect(html).toContain('Geometric meaning');
    expect(html).toContain('Keep in mind');
  });
});
