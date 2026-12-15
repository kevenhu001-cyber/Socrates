import { describe, expect, it } from 'vitest';
import { buildProviderHistory, toThreadMessage } from './messages';

it('filters historical DSML from assistant prose and follow-ups, preserving user examples', () => {
  const markup =
    '<｜｜DSML｜｜calls><｜｜DSML｜｜invoke name="get_ui_contract"></｜｜DSML｜｜invoke></｜｜DSML｜｜calls>';
  const reply = {
    id: 'reply',
    role: 'assistant' as const,
    rawText: markup,
    html: '<div>old markup</div>',
  };
  const user = { id: 'question', role: 'user' as const, rawText: markup };
  expect(toThreadMessage(reply).metadata?.custom).toEqual({ filteredToolMarkup: true });
  expect(toThreadMessage({ ...reply, rawText: '前' + markup + '后' }).content).toEqual([
    { type: 'text', text: '前后' },
  ]);
  expect(buildProviderHistory([user, reply]).map((item) => item.content)).toEqual([markup]);
});

describe('toThreadMessage reasoning', () => {
  it('signals live reasoning without passing private text to the UI', () => {
    const message = toThreadMessage({
      id: 'assistant-live',
      role: 'assistant',
      rawText: '',
      reasoningContent: 'Comparing the two approaches.',
      state: 'working',
    });

    expect(message.content).toEqual([
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:reasoning',
        data: { kind: 'reasoning', phase: 'running' },
      },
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
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:reasoning',
        data: { kind: 'reasoning', phase: 'done', summary: 'Compared the two approaches.' },
      },
      { type: 'text', text: 'Done.' },
    ]);
  });
});

describe('toThreadMessage formatted-HTML answers', () => {
  const htmlOf = (message: ReturnType<typeof toThreadMessage>) =>
    (message.metadata?.custom as Record<string, unknown> | undefined)?.html;

  it('does not promote sanitized plain text to a viz card', () => {
    const message = toThreadMessage({
      id: 'm1',
      role: 'assistant',
      rawText: '你好，**世界**。',
      html: '你好，**世界**。',
    });
    expect(htmlOf(message)).toBeUndefined();
  });

  it('ignores markup that only appears inside code fences', () => {
    const rawText =
      '保存成 index.html 即可：\n\n```html\n<div class="card"><p>Hi</p></div>\n```\n\n完毕。';
    const message = toThreadMessage({ id: 'm2', role: 'assistant', rawText, html: rawText });
    expect(htmlOf(message)).toBeUndefined();
  });

  it('skips a <p> wrapper whose text duplicates the markdown part', () => {
    const message = toThreadMessage({
      id: 'm3',
      role: 'assistant',
      rawText: 'Hi. How can I help you?',
      html: '<p>Hi. How can I help you?</p>\n',
    });
    expect(htmlOf(message)).toBeUndefined();
  });

  it('keeps a rendered HTML document that differs from the markdown source', () => {
    const html =
      '<h2>最小作用量原理</h2>\n<p>物理系统在两点之间实际走过的路径，<span class="katex">S</span> 取驻值。</p>';
    const message = toThreadMessage({
      id: 'm4',
      role: 'assistant',
      rawText: '## 最小作用量原理\n\n物理系统在两点之间实际走过的路径，$S$ 取驻值。',
      html,
    });
    expect(htmlOf(message)).toBe(html);
  });
});

it('keeps a search after the progress sentence without splitting Markdown code', () => {
  const parts = (prefix: string, suffix: string) =>
    toThreadMessage({
      id: 'answer',
      role: 'assistant',
      rawText: prefix + suffix,
      toolCalls: [{ id: 'lookup', name: 'web_search', textOffset: prefix.length }],
    }).content;
  expect(parts('我先查一下。', '实际结果如下。')).toMatchObject([
    { text: '我先查一下。' },
    { toolCallId: 'lookup' },
    { text: '实际结果如下。' },
  ]);
  expect(parts('```txt\nCheck.', ' More.\n```')).toMatchObject([
    { type: 'text' },
    { toolCallId: 'lookup' },
  ]);
});
