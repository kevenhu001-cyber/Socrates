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

describe('semantic figure layouts', () => {
  it('draws a desktop timeline as alternating markers on one axis', () => {
    const html = render('timeline', [
      { label: 'Start', value: '2020' },
      { label: 'Growth', value: '2022' },
      { label: 'Peak', value: '2024' },
    ]);
    expect(html).toContain('viewBox="0 0 760 210"');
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
    expect(html).toContain('viewBox="0 0 760 136"');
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
    expect(html).toContain('viewBox="0 0 760 204"');
    expect(html.match(/<circle/g)).toHaveLength(5);
    expect(html.indexOf('Zero')).toBeLessThan(html.indexOf('Ten'));
    expect(html).not.toMatch(/NaN|undefined/);
  });
});
