import { describe, expect, it } from 'vitest';
import { toThreadMessage } from './messages';

describe('toThreadMessage reasoning', () => {
  it('shows live reasoning while a turn is running', () => {
    const message = toThreadMessage({
      id: 'assistant-live',
      role: 'assistant',
      rawText: '',
      reasoningContent: 'Comparing the two approaches.',
      state: 'working',
    });

    expect(message.content).toEqual([
      { type: 'reasoning', text: 'Comparing the two approaches.' },
    ]);
  });

  it('prefers the public turn summary once it is available', () => {
    const message = toThreadMessage({
      id: 'assistant-complete',
      role: 'assistant',
      rawText: 'Done.',
      reasoningContent: 'Private chain-of-thought text.',
      summary: 'Compared the two approaches.',
    });

    expect(message.content).toEqual([
      { type: 'reasoning', text: 'Compared the two approaches.' },
      { type: 'text', text: 'Done.' },
    ]);
  });
});
