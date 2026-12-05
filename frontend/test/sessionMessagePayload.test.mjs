import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSessionPostMessages } from '../src/session/sessionMessagePayload.ts';

describe('canonical session message payload', () => {
  it('skips streaming placeholders and caps attachments/toolCalls', () => {
    const msgs = [
      { type: 'streaming', role: 'assistant', rawText: 'partial' },
      {
        clientId: 'c1',
        role: 'user',
        rawText: 'hi',
        attachments: new Array(25).fill({ id: 1 }),
        toolCalls: new Array(30).fill({ name: 'x' }),
      },
    ];
    const out = buildSessionPostMessages(msgs);
    assert.equal(out.length, 1);
    assert.equal(out[0].attachments.length, 20);
    assert.equal(out[0].toolCalls.length, 20);
  });

  it('preserves reasoningContent from snake_case fallback', () => {
    const out = buildSessionPostMessages([
      { role: 'assistant', rawText: 'a', reasoning_content: 'think' },
    ]);
    assert.equal(out[0].reasoningContent, 'think');
  });

  it('keeps full persisted message fields including the completed turn runtime', () => {
    const runtime = { version: 1, surfaces: [] };
    const [row] = buildSessionPostMessages([
      {
        clientId: 'a1',
        role: 'assistant',
        type: 'assistant',
        rawText: 'answer',
        html: '<p>answer</p>',
        reasoningDurationSec: 0,
        summary: 'complete',
        turnRuntime: runtime,
      },
    ]);
    assert.equal(row.html, '<p>answer</p>');
    assert.equal(row.reasoningDurationSec, 0);
    assert.equal(row.summary, 'complete');
    assert.equal(row.turnRuntime, runtime);
  });
});
