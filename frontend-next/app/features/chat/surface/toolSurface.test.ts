import { describe, expect, it } from 'vitest';
import { stepKey, type StoredMessage } from '../messages';
import { toolSurfaceIndex } from './toolSurface';

const panelNode = { id: 'panel', type: 'panel', title: 'Recovered panel' };

function assistant(overrides: Partial<StoredMessage>): StoredMessage {
  return { id: 'reply', role: 'assistant', rawText: '', ...overrides };
}

describe('toolSurfaceIndex', () => {
  it('recovers persisted render calls when a runtime surface was aborted or empty', () => {
    const message = assistant({
      toolCalls: [
        {
          id: 'ui-call',
          name: 'render_intelligent_ui',
          status: 'completed',
          input: { version: 1, nodes: [panelNode] },
        },
      ],
      turnRuntime: {
        lifecycle: 'done',
        uiSurfaces: [
          {
            id: 'ui-call',
            toolCallId: 'ui-call',
            textOffset: 0,
            phase: 'aborted',
            nodes: [],
          },
        ],
      },
    });
    const index = toolSurfaceIndex([message]);
    expect(index.get(stepKey('reply', 'ui-call'))).toEqual([panelNode]);
  });

  it('prefers a committed runtime surface over rebuilding from tool calls', () => {
    const committed = { id: 'edited', type: 'panel', title: 'Committed' };
    const message = assistant({
      toolCalls: [
        {
          id: 'ui-call',
          name: 'render_intelligent_ui',
          status: 'completed',
          input: { version: 1, nodes: [panelNode] },
        },
      ],
      turnRuntime: {
        lifecycle: 'done',
        uiSurfaces: [
          {
            id: 'ui-call',
            toolCallId: 'ui-call',
            textOffset: 0,
            phase: 'committed',
            nodes: [committed],
          },
        ],
      },
    });
    const index = toolSurfaceIndex([message]);
    expect(index.get(stepKey('reply', 'ui-call'))).toEqual([committed]);
  });
});
