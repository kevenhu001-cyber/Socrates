import { describe, expect, it } from 'vitest';
import { createInlineThinkScanner } from './thinkScanner';

function collect() {
  const visible: string[] = [];
  const thinking: string[] = [];
  const scanner = createInlineThinkScanner({
    onVisibleText: (text) => visible.push(text),
    onThinking: (text) => thinking.push(text),
  });
  return { scanner, visible, thinking };
}

describe('createInlineThinkScanner', () => {
  it('passes ordinary prose containing the word "thinking" through as visible text', () => {
    const { scanner, visible, thinking } = collect();
    scanner.push('I was thinking about the problem and kept thinking it through.');
    scanner.finish();
    expect(visible.join('')).toBe(
      'I was thinking about the problem and kept thinking it through.',
    );
    expect(thinking.join('')).toBe('');
    expect(scanner.isOpen).toBe(false);
  });

  it('routes a complete inline think block into thinking and keeps the answer visible', () => {
    const { scanner, visible, thinking } = collect();
    scanner.push('Here is my answer. <think>private reasoning</think> The rest stays visible.');
    scanner.finish();
    expect(visible.join('')).toBe('Here is my answer.  The rest stays visible.');
    expect(thinking.join('')).toBe('private reasoning');
    expect(scanner.isOpen).toBe(false);
  });

  it('handles a think tag split across chunk boundaries', () => {
    const { scanner, visible, thinking } = collect();
    scanner.push('Answer start. <thi');
    scanner.push('nk>hidden');
    scanner.push(' thought</thi');
    scanner.push('nk>Answer end.');
    scanner.finish();
    expect(visible.join('')).toBe('Answer start. Answer end.');
    expect(thinking.join('')).toBe('hidden thought');
  });

  it('does not open think mode on a partial "<think" prefix that never completes', () => {
    const { scanner, visible, thinking } = collect();
    scanner.push('value < 5 and x <think is not a tag here');
    scanner.finish();
    expect(visible.join('')).toBe('value < 5 and x <think is not a tag here');
    expect(thinking.join('')).toBe('');
  });

  it('flushes an unterminated think block as thinking on finish', () => {
    const { scanner, visible, thinking } = collect();
    scanner.push('Visible. <think>reasoning without end');
    expect(scanner.finish()).toBe(true);
    expect(visible.join('')).toBe('Visible. ');
    expect(thinking.join('')).toContain('reasoning without end');
  });
});
