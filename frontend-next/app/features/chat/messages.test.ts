import { describe, expect, it } from 'vitest';
import { buildProviderHistory, canRegenerateReply, toThreadMessage } from './messages';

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
  it('emits only the public summary as one thinking block before the answer', () => {
    const message = toThreadMessage({
      id: 'replay',
      role: 'assistant',
      rawText: 'Answer.',
      reasoningContent: 'RAW-SCRATCH-SENTINEL',
      toolCalls: [{ id: 'calc', name: 'code_interpreter', output: '42' }],
      turnRuntime: {
        activities: [
          { kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 1200, text: 'RAW-ACTIVITY-SENTINEL' },
          { kind: 'reasoning_summary', phase: 'done', text: 'Checked both cases.' },
          { kind: 'tool', toolCallId: 'calc' },
        ],
      },
    });
    expect(message.content).toMatchObject([
      {
        type: 'data',
        name: 'turn-activity',
        data: {
          kind: 'thinking',
          phase: 'done',
          durationMs: 1200,
          text: 'Checked both cases.',
        },
      },
      { type: 'tool-call' },
      { type: 'text' },
    ]);
    expect(JSON.stringify(message)).not.toContain('RAW-SCRATCH-SENTINEL');
    expect(JSON.stringify(message)).not.toContain('RAW-ACTIVITY-SENTINEL');
  });

  it('reports a live thinking phase while the turn is still working', () => {
    const message = toThreadMessage({
      id: 'assistant-live',
      role: 'assistant',
      rawText: '',
      reasoningContent: 'Comparing the two approaches.',
      reasoningActive: true,
      state: 'working',
    });

    expect(message.content).toEqual([
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:thinking',
        data: {
          kind: 'thinking',
          phase: 'running',
        },
      },
    ]);
  });

  it('settles the thinking phase once prose or tools are visible', () => {
    const message = toThreadMessage({
      id: 'assistant-streaming',
      role: 'assistant',
      rawText: 'Partial answer…',
      reasoningContent: 'Compared the two approaches.',
      reasoningActive: true,
      state: 'working',
    });

    expect(message.content[0]).toMatchObject({
      type: 'data',
      data: { kind: 'thinking', phase: 'done' },
    });
  });

  it('settles legacy reasoning when a tool starts before prose arrives', () => {
    const message = toThreadMessage({
      id: 'assistant-tool',
      role: 'assistant',
      rawText: '',
      reasoningContent: 'Checking units.',
      reasoningActive: false,
      state: 'working',
      toolCalls: [{ id: 'calc', name: 'code_interpreter', input: { code: 'print(180 / 12)' } }],
    });
    expect(message.content[0]).toMatchObject({
      type: 'data',
      data: { kind: 'thinking', phase: 'done' },
    });
    expect(message.content[1]).toMatchObject({ type: 'tool-call', toolCallId: 'calc' });
  });

  it('signals live reasoning from an open interval even before text lands', () => {
    const message = toThreadMessage({
      id: 'assistant-pending',
      role: 'assistant',
      rawText: '',
      state: 'working',
      turnRuntime: {
        activities: [{ kind: 'reasoning', phase: 'running', startedAt: 0 }],
      },
    });

    expect(message.content).toEqual([
      {
        type: 'data',
        name: 'turn-activity',
        id: 'activity:thinking',
        data: { kind: 'thinking', phase: 'running' },
      },
    ]);
  });

  it('uses the union of real reasoning intervals without showing raw text', () => {
    const message = toThreadMessage({
      id: 'assistant-thinking',
      role: 'assistant',
      rawText: 'Done.',
      reasoningContent: 'Thought.',
      turnRuntime: {
        activities: [
          { kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 2000 },
          { kind: 'reasoning', phase: 'done', startedAt: 1500, endedAt: 3500 },
        ],
      },
    });

    expect(message.content[0]).toMatchObject({
      type: 'data',
      data: { kind: 'thinking', phase: 'done', durationMs: 3500 },
    });
    expect(JSON.stringify(message.content)).not.toContain('Thought.');
  });

  it('shows a user-visible summary even when no raw reasoning was supplied', () => {
    const message = toThreadMessage({
      id: 'assistant-answered',
      role: 'assistant',
      rawText: '答案。',
      summary: 'Ran 1 tool action',
      toolCalls: [{ id: 'lookup', name: 'web_search', textOffset: 0 }],
      turnRuntime: {
        activities: [
          { kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 4000 },
          { kind: 'reasoning_summary', phase: 'done', text: 'Checked the release notes.' },
        ],
      },
    });

    expect(message.content[0]).toMatchObject({
      type: 'data',
      data: { kind: 'thinking', phase: 'done', durationMs: 4000, text: 'Checked the release notes.' },
    });
  });

  it('does not mistake ordinary answer-derived outlines for observed reasoning', () => {
    const message = toThreadMessage({
      id: 'plain-answer', role: 'assistant', rawText: 'Answer.',
      summary: 'Brief answer',
      turnRuntime: { activities: [
        { kind: 'reasoning_summary', phase: 'done', text: 'Brief answer', summarySource: 'answer' },
      ] },
    });
    expect(message.content).toEqual([{ type: 'text', text: 'Answer.' }]);
  });

  it('preserves the source of an explicitly published answer outline', () => {
    const message = toThreadMessage({
      id: 'outlined-answer', role: 'assistant', rawText: 'Answer.',
      turnRuntime: { activities: [
        { kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 500 },
        { kind: 'reasoning_summary', phase: 'done', text: 'Brief answer', summarySource: 'answer' },
      ] },
    });
    expect(message.content[0]).toMatchObject({
      type: 'data',
      data: { kind: 'thinking', phase: 'done', durationMs: 500, text: 'Brief answer', summarySource: 'answer' },
    });
  });

  it('labels the explicit legacy summary without showing scratch work or inventing a duration', () => {
    const message = toThreadMessage({
      id: 'legacy-summary', role: 'assistant', rawText: 'Answer.',
      reasoningContent: 'RAW-SCRATCH-SENTINEL',
      summary: 'Published summary',
    });
    expect(message.content[0]).toMatchObject({
      type: 'data', data: { kind: 'thinking', phase: 'done', text: 'Published summary', summarySource: 'legacy' },
    });
    expect(message.content[0]).not.toHaveProperty('data.durationMs');
    expect(JSON.stringify(message.content)).not.toContain('RAW-SCRATCH-SENTINEL');
  });

  it('shows a timing-only status for a real completed reasoning interval', () => {
    const message = toThreadMessage({
      id: 'timing-only', role: 'assistant', rawText: 'Answer.',
      turnRuntime: { activities: [{ kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 4000 }] },
    });
    expect(message.content[0]).toMatchObject({
      type: 'data', data: { kind: 'thinking', phase: 'done', durationMs: 4000 },
    });
    expect(message.content[0]).not.toHaveProperty('data.text');
  });

  it('marks interrupted or failed reasoning on the thinking block', () => {
    const base = {
      id: 'assistant-cut',
      role: 'assistant',
      rawText: '',
      reasoningContent: 'Half-formed thought.',
      turnRuntime: {
        activities: [{ kind: 'reasoning', phase: 'failed', startedAt: 0, endedAt: 500 }],
      },
    };
    for (const [state, phase] of [
      ['cancelled', 'stopped'],
      ['failed', 'failed'],
    ] as const) {
      const message = toThreadMessage({ ...base, state });
      expect(message.content[0]).toMatchObject({
        type: 'data',
        data: { kind: 'thinking', phase, durationMs: 500 },
      });
    }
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

it('does not publish citation metadata for an unmatched quote', () => {
  const reply = toThreadMessage({
    id: 'citation-answer', role: 'assistant', rawText: 'A supported sentence. The rest is context.',
    turnRuntime: {
      sources: [{ id: 's', url: 'https://example.org/', title: 'Example', snippet: '' }],
      citations: [{ id: 'c', sourceId: 's' }],
      claims: [
        { id: 'matched', start: 0, end: 21, quote: 'A supported sentence.', citationIds: ['c'] },
        { id: 'stale', start: 22, end: 25, quote: 'Bad', citationIds: ['c'] },
      ],
    },
  });
  expect(reply.metadata?.custom?.citationParts).toMatchObject([
    { ranges: [{ quote: 'A supported sentence.' }] },
  ]);
});

it('keeps an explicitly empty search distinct from failure and legacy results', () => {
  const message = { id: 'answer', role: 'assistant', rawText: '' };
  const search = { id: 'search', name: 'web_search', output: 'No search results found.' };
  expect(toThreadMessage({
    ...message, toolCalls: [{ ...search, status: 'completed', results: [] }],
  }).content).toMatchObject([{ result: [], isError: false }]);
  expect(toThreadMessage({
    ...message, toolCalls: [{ ...search, status: 'failed', results: [], userMessage: 'Try later.' }],
  }).content).toMatchObject([{ result: 'Try later.', isError: true }]);
  expect(toThreadMessage({
    ...message, toolCalls: [{ ...search, status: 'completed' }],
  }).content).toMatchObject([{ result: search.output, isError: false }]);
});

it('blocks regenerating a settled reply if an uncertain tool action could have side effects', () => {
  const reply = { id: 'answer', role: 'assistant', rawText: 'A partial result.' };
  const read = { id: 'search', name: 'web_search', status: 'failed' };
  const write = { id: 'write', name: 'save_memory', status: 'completed' };
  expect(canRegenerateReply({ ...reply, toolCalls: [read] })).toBe(true);
  for (const toolCalls of [[read, write], [{ ...write, status: 'failed' }], [{ ...write, status: 'running' }]]) {
    const message = { ...reply, toolCalls };
    expect(canRegenerateReply(message)).toBe(false);
    expect(toThreadMessage(message).metadata?.custom?.retryUnsafe).toBe(true);
  }
  expect(canRegenerateReply({ ...reply, toolCalls: [write] })).toBe(true);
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

  it('anchors the first widget at zero and preserves later UTF-16 citation ranges', () => {
    const quote = '第二段有依据。';
    const first = fence.replaceAll('\n', '\r\n');
    const middle = '🌙 观察曲线。\n';
    const start = first.length + middle.length;
    const rawText = first + middle + fence + quote;
    const message = toThreadMessage({
      id: 'inline-twice',
      role: 'assistant',
      rawText,
      turnRuntime: {
        uiSurfaces: [
          surface('committed', { textOffset: 0 }),
          surface('committed', { id: 'inline-2', toolCallId: 'inline-2', textOffset: start }),
        ],
        sources: [{ id: 'source', url: 'https://example.org/', title: 'Example', snippet: '' }],
        citations: [{ id: 'citation', sourceId: 'source' }],
        claims: [
          {
            id: 'claim',
            start: rawText.indexOf(quote),
            end: rawText.length,
            quote,
            citationIds: ['citation'],
          },
        ],
      },
    });
    expect(message.content).toMatchObject([
      { type: 'tool-call', toolCallId: 'inline-1' },
      { type: 'text', text: middle },
      { type: 'tool-call', toolCallId: 'inline-2' },
      { type: 'text', text: quote },
    ]);
    expect(message.metadata?.custom?.citationParts).toMatchObject([
      { text: quote, ranges: [{ start: 0, end: quote.length, quote }] },
    ]);
  });

  it('deduplicates a completed inline share and keeps failed or unrelated source visible', () => {
    const call = {
      id: 'inline-1',
      name: 'render_intelligent_ui',
      textOffset: 0,
      status: 'completed',
      input: { nodes: [{ type: 'text', id: 'label', text: 'hi' }] },
    };
    const replay = (tool: typeof call) =>
      toThreadMessage({
        id: 'shared',
        role: 'assistant',
        rawText: fence + 'End',
        toolCalls: [tool],
      }).content;
    expect(replay(call)).toMatchObject([{ type: 'tool-call' }, { type: 'text', text: 'End' }]);
    for (const tool of [
      { ...call, status: 'failed' },
      { ...call, id: 'call-regular' },
    ]) {
      expect(replay(tool)).toContainEqual({ type: 'text', text: fence + 'End' });
    }
  });
});
