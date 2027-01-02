import { describe, expect, it } from 'vitest';
import { mermaidText } from './mermaidText';
import type { VizSpec } from './spec';

function spec(template: string, payload: VizSpec['payload']): VizSpec {
  return {
    version: 1,
    template,
    title: 'fixture',
    payload,
    caption: '',
    accessibilitySummary: '',
  } as VizSpec;
}

describe('mermaidText', () => {
  it('prefers a native mindmap for a single-root tree', () => {
    const code = mermaidText(
      spec('mindmap', {
        nodes: [
          { id: 'root', label: 'System' },
          { id: 'api', label: 'API' },
          { id: 'db', label: 'Database' },
        ],
        edges: [
          { from: 'root', to: 'api' },
          { from: 'root', to: 'db' },
        ],
      }),
    );
    expect(code).toMatch(/^mindmap\n {2}root\(\(System\)\)\n {4}API\n {4}Database$/);
  });

  it('falls back to a flowchart when the graph has multiple roots', () => {
    const code = mermaidText(
      spec('mindmap', {
        nodes: [
          { id: 'a', label: 'Alpha' },
          { id: 'b', label: 'Beta' },
        ],
        edges: [],
      }),
    );
    expect(code).toMatch(/^flowchart TB/);
  });

  it('tags a single entry point in a larger flowchart', () => {
    const code = mermaidText(
      spec('flowchart', {
        nodes: [
          { id: 'start', label: 'Start' },
          { id: 'step', label: 'Step' },
          { id: 'end', label: 'End' },
        ],
        edges: [
          { from: 'start', to: 'step' },
          { from: 'step', to: 'end' },
        ],
      }),
    );
    expect(code).toContain('class n_start scRoot');
  });
});
