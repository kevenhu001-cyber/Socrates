import { describe, expect, it } from 'vitest';
import { composerPromptInsertion } from './composerPrompt';

describe('composerPromptInsertion', () => {
  it('uses the widget prompt when the composer is empty', () => {
    expect(composerPromptInsertion('', 'Explain this chart')).toBe('Explain this chart');
    expect(composerPromptInsertion('  \n', 'Explain this chart')).toBe('Explain this chart');
  });

  it('preserves an in-progress draft instead of replacing it', () => {
    expect(composerPromptInsertion('My own question', 'Explain this chart')).toBe(
      'My own question\n\nExplain this chart',
    );
  });

  it('drops trailing blank space before appending the widget block', () => {
    expect(composerPromptInsertion('Draft \n\n', 'Explain this chart')).toBe(
      'Draft\n\nExplain this chart',
    );
  });

  it('does not duplicate the same widget prompt', () => {
    expect(composerPromptInsertion('Explain this chart', 'Explain this chart')).toBe(
      'Explain this chart',
    );
    expect(
      composerPromptInsertion('Draft\n\nExplain this chart', 'Explain this chart'),
    ).toBe('Draft\n\nExplain this chart');
  });
});
