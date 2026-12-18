import { describe, expect, it } from 'vitest';
import { publishWidgetContext, unpublishWidgetContext, widgetContextInstruction } from './widgetContext';

describe('widgetContextInstruction', () => {
  it('summarizes changed live widgets for the next provider turn', () => {
    publishWidgetContext('test-widget', 'RLC comparison', 'Quality factor Q: 10 → 7.5');
    const instruction = widgetContextInstruction();
    expect(instruction).toContain('[Live interactive UI state]');
    expect(instruction).toContain('RLC comparison');
    expect(instruction).toContain('Quality factor Q: 10 → 7.5');
    unpublishWidgetContext('test-widget');
  });

  it('empty details unpublish a widget', () => {
    publishWidgetContext('empty-widget', 'Chart', 'scale: 2');
    publishWidgetContext('empty-widget', 'Chart', '');
    expect(widgetContextInstruction()).not.toContain('scale: 2');
  });

  it('keeps only the four most recently updated widgets', () => {
    for (const index of [1, 2, 3, 4, 5]) {
      publishWidgetContext(`ordered-${index}`, `Widget ${index}`, `value ${index}`);
    }
    const instruction = widgetContextInstruction();
    expect(instruction).not.toContain('Widget 1');
    for (const index of [2, 3, 4, 5]) {
      expect(instruction).toContain(`Widget ${index}`);
      unpublishWidgetContext(`ordered-${index}`);
    }
    unpublishWidgetContext('ordered-1');
  });
});
