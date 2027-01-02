import { describe, expect, it } from 'vitest';
import { closeMarkdownTail } from './streamMarkdown';

describe('streaming Markdown preview', () => {
  it('temporarily closes formatting without changing the settled source', () => {
    expect(closeMarkdownTail('**重点')).toBe('**重点**');
    expect(closeMarkdownTail('**重点*')).toBe('**重点**');
    expect(closeMarkdownTail('This is _important')).toBe('This is _important_');
    expect(closeMarkdownTail('Hello *world ')).toBe('Hello *world* ');
    expect(closeMarkdownTail('Use `npm run')).toBe('Use `npm run`');
    expect(closeMarkdownTail('~~old')).toBe('~~old~~');
    expect(closeMarkdownTail('[说明](https://exa')).toBe('说明');
    expect(closeMarkdownTail('**重点**在这里')).toBe('**重点**在这里');
  });

  it('leaves math, code examples, URLs and incomplete widget fences alone', () => {
    for (const source of [
      '2 * 3',
      'x*y',
      'user_id',
      '\\*literal',
      '`**literal`',
      '$a*b$',
      '[a](https://a.test)',
      '```js\n**literal',
      '> ~~~html\n**literal',
      '```viz\n**literal',
      '    **indented',
      'a **done**.',
      '* list',
    ])
      expect(closeMarkdownTail(source)).toBe(source);
    expect(closeMarkdownTail('```\n**example\n```\n**after')).toBe(
      '```\n**example\n```\n**after**',
    );
  });
});
