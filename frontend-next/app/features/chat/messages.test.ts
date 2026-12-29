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
  it('prefers typed summaries over generic retrospectives and separates them from tool output', () => {
    const message = toThreadMessage({
      id: 'replay',
      role: 'assistant',
      rawText: 'Answer.',
      summary: 'Ran 1 tool action',
      toolCalls: [{ id: 'calc', name: 'code_interpreter', output: '42' }],
      turnRuntime: {
        activities: [
          { kind: 'tool', toolCallId: 'calc' },
          { kind: 'reasoning_summary', text: 'Checked both cases.', summarySource: 'answer' },
        ],
      },
    });
    expect(message.content).toMatchObject([
      { type: 'data', data: { summary: 'Checked both cases.', summarySource: 'answer' } },
      { type: 'tool-call' },
      { type: 'text' },
    ]);
  });

  it('recovers a missing summary from published prose only after successful completion', () => {
    const base = {
      id: 'legacy',
      role: 'assistant',
      rawText: '结果是 20。根据半径计算面积。',
      reasoningContent: 'private reasoning',
      summary: '已完成分析',
    };
    const message = toThreadMessage(base);
    expect(JSON.stringify(message.content)).not.toContain('private reasoning');
    expect(message.content).toContainEqual(
      expect.objectContaining({
        data: expect.objectContaining({ summary: '根据半径计算面积。', summarySource: 'answer' }),
      }),
    );
    for (const state of ['cancelled', 'working', 'failed'] as const) {
      const partial = toThreadMessage({ ...base, summary: null, state });
      expect(JSON.stringify(partial.content)).not.toContain('summarySource');
    }
  });

  const parts = (message: ReturnType<typeof toThreadMessage>) =>
    Array.isArray(message.content) ? (message.content as readonly { type: string }[]) : [];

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

  it('keeps the completion summary when reasoning intervals exist', () => {
    const message = toThreadMessage({
      id: 'assistant-timed-summary',
      role: 'assistant',
      rawText: 'Done.',
      summary: 'Analysis complete',
      turnRuntime: {
        activities: [{ kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 2000 }],
      },
    });

    expect(message.content).toContainEqual({
      type: 'data',
      name: 'turn-activity',
      id: 'activity:reasoning',
      data: { kind: 'reasoning', phase: 'done', summary: 'Analysis complete' },
    });
  });

  it('merges consecutive thought intervals into one row', () => {
    const message = toThreadMessage({
      id: 'assistant-thinking',
      role: 'assistant',
      rawText: '',
      state: 'working',
      turnRuntime: {
        activities: [
          { kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 2000 },
          { kind: 'reasoning', phase: 'done', startedAt: 2000, endedAt: 3500 },
        ],
      },
    });

    expect(message.content).toEqual([
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:0',
        data: { kind: 'reasoning', phase: 'done', durationMs: 3500 },
      },
    ]);
  });

  it('drops thought intervals that trail a finished answer', () => {
    const message = toThreadMessage({
      id: 'assistant-answered',
      role: 'assistant',
      rawText: '答案。',
      toolCalls: [{ id: 'lookup', name: 'web_search', textOffset: 0 }],
      turnRuntime: {
        activities: [{ kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 4000 }],
      },
    });

    expect(parts(message).some((part) => part.type === 'data')).toBe(false);
  });

  it('keeps a public summary and an unresolved outcome that trail the answer', () => {
    const message = toThreadMessage({
      id: 'assistant-summary',
      role: 'assistant',
      rawText: '答案。',
      toolCalls: [{ id: 'lookup', name: 'web_search', textOffset: 0 }],
      turnRuntime: {
        activities: [
          { kind: 'reasoning_summary', phase: 'done', text: 'Checked the release notes.' },
          { kind: 'reasoning', phase: 'failed', startedAt: 0, endedAt: 4000 },
        ],
      },
    });

    expect(parts(message).filter((part) => part.type === 'data')).toEqual([
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:0',
        data: { kind: 'reasoning', phase: 'done', summary: 'Checked the release notes.' },
      },
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:1',
        data: { kind: 'reasoning', phase: 'failed', durationMs: 4000 },
      },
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
  const progress = '我先查一下。';
  const body = '\n\n## 结果\n\n$$x^2$$';
  expect(parts(progress, body)).toMatchObject([
    { text: progress },
    { toolCallId: 'lookup' },
    { text: body },
  ]);
  const references = body + '\n\n[文献]: https://physics.test/notes';
  expect(parts(progress, references)).toMatchObject([
    { toolCallId: 'lookup' },
    { text: progress + references },
  ]);
  expect(parts('```txt\nCheck.', ' More.\n```')).toMatchObject([
    { type: 'text' },
    { toolCallId: 'lookup' },
  ]);
});

it('recovers terminal history without mistaking a completed chart or old reply for a failure', () => {
  const reply = { id: 'restored', role: 'assistant', rawText: '' };
  const read = { name: 'web_search', id: 'read', status: 'completed' };
  const failed = { ...reply, turnRuntime: { lifecycle: 'failed' }, toolCalls: [read] };
  const rendered = toThreadMessage(failed);
  expect(rendered.status).toEqual({ type: 'incomplete', reason: 'error' });
  expect(rendered.metadata?.custom?.retryUnsafe).toBeUndefined();
  expect(rendered.content).toContainEqual(
    expect.objectContaining({ type: 'tool-call', toolName: 'web_search' }),
  );
  for (const name of ['save_memory', 'connector_unknown', undefined]) {
    const withUnknownEffect = toThreadMessage({
      ...failed,
      toolCalls: [...failed.toolCalls, { name, status: 'failed' }],
    });
    expect(withUnknownEffect.metadata?.custom?.retryUnsafe).toBe(true);
  }
  const stopped = toThreadMessage({
    ...reply,
    rawText: 'A partial answer.',
    turnRuntime: { lifecycle: 'stopped' },
  });
  expect(stopped.status).toEqual({ type: 'incomplete', reason: 'cancelled' });
  expect(stopped.content).toContainEqual({ type: 'text', text: 'A partial answer.' });
  expect(
    toThreadMessage({
      ...reply,
      turnRuntime: { lifecycle: 'done' },
      toolCalls: [{ id: 'chart', name: 'render_intelligent_ui', status: 'completed' }],
    }).status,
  ).toEqual({ type: 'complete', reason: 'stop' });
  expect(toThreadMessage({ ...reply, rawText: 'Old reply' }).status).toEqual({
    type: 'complete',
    reason: 'stop',
  });
});

describe('inline intelligent UI fences (ADR 0031)', () => {
  const fence = '```sui\n<panel title="RLC">\n<text>hi</text>\n</panel>\n```\n';
  const prose = 'Before the panel.\n\n' + fence + '\nAfter the panel.';
  const fenceStart = prose.indexOf(fence);
  const surface = (phase: string, extra: Record<string, unknown> = {}) => ({
    id: 'inline-1',
    toolCallId: 'inline-1',
    textOffset: fenceStart,
    origin: 'inline',
    phase,
    nodes: [{ id: 'jsx_0', type: 'panel' }],
    ...extra,
  });

  it('strips the fence source once the server committed a surface for it', () => {
    const message = toThreadMessage({
      id: 'inline-committed',
      role: 'assistant',
      rawText: prose,
      turnRuntime: { uiSurfaces: [surface('committed')] },
    });
    const texts = (Array.isArray(message.content) ? message.content : [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text);
    expect(texts.join('')).not.toContain('<panel');
    expect(texts.join('')).toContain('Before the panel.');
    expect(texts.join('')).toContain('After the panel.');
  });

  it('keeps the fence source as fallback when the surface aborted', () => {
    const message = toThreadMessage({
      id: 'inline-aborted',
      role: 'assistant',
      rawText: prose,
      turnRuntime: { uiSurfaces: [surface('aborted')] },
    });
    const texts = (Array.isArray(message.content) ? message.content : [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text);
    expect(texts.join('')).toContain('<panel');
  });

  it('hides an unclosed streaming fence to the end of the text', () => {
    const partial = 'Intro.\n\n```sui\n<panel title="RLC">\n<tex';
    const message = toThreadMessage({
      id: 'inline-streaming',
      role: 'assistant',
      rawText: partial,
      state: 'working',
      turnRuntime: {
        uiSurfaces: [
          {
            id: 'inline-1',
            toolCallId: 'inline-1',
            textOffset: partial.indexOf('```sui'),
            origin: 'inline',
            phase: 'streaming',
            nodes: [{ id: 'jsx_0', type: 'panel' }],
          },
        ],
      },
    });
    const texts = (Array.isArray(message.content) ? message.content : [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text);
    expect(texts.join('')).not.toContain('<panel');
    expect(texts.join('')).toContain('Intro.');
  });
});
