import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveTurnPresentationState,
  normalizePublicTurnActivity,
} from '../src/chat/toolPresentation/turnActivityModel.ts';

const live = { type: 'streaming', role: 'assistant', reasoningContent: 'private scratch work' };
test('private reasoning and legacy task previews never become public copy', () => {
  const view = deriveTurnPresentationState({ ...live, _taskSummary: 'Regex guessed topic' });
  assert.equal(view.publicSummary, '');
  assert.equal(view.status, undefined);
});
test('running tools own activity even if reasoning arrives or a summary exists', () => {
  const view = deriveTurnPresentationState(
    {
      ...live,
      summary: 'Analysis complete',
      _activity: { type: 'thinking' },
      _liveStatus: { phase: 'thinking', label: 'Thinking' },
    },
    { hasRunningRow: true },
  );
  assert.equal(view.status, undefined);
  assert.equal(view.publicSummary, '');
  assert.equal(view.showCursor, false);
});
test('deferred tools keep a single visible action until their row mounts', () => {
  const message = {
    ...live,
    _activity: { type: 'tool', toolCallId: 'search', toolName: 'web_search' },
    _liveStatus: { phase: 'tool-running', label: 'Searching', toolName: 'web_search' },
  };
  assert.equal(deriveTurnPresentationState(message).status.phase, 'tool-running');
  assert.equal(deriveTurnPresentationState(message, { hasRunningRow: true }).status, undefined);
});
test('done activity waits for playback settlement before enabling actions', () => {
  const message = { ...live, _activity: { type: 'done', durationMs: 1200 } };
  assert.equal(deriveTurnPresentationState(message).showToolbar, false);
  assert.equal(deriveTurnPresentationState({ ...message, _streamSettled: true }).showToolbar, true);
});
test('retry and terminal failures remain visible over running tool rows', () => {
  for (const phase of ['retrying', 'error', 'stopped']) {
    assert.equal(
      deriveTurnPresentationState(
        { ...live, _liveStatus: { phase, label: phase } },
        { hasRunningRow: true },
      ).status.phase,
      phase,
    );
  }
});
test('only explicit public summary events may provide reasoning summary copy', () => {
  assert.equal(normalizePublicTurnActivity({ type: 'reasoning', text: 'private' }), null);
  const view = deriveTurnPresentationState({
    ...live,
    _activity: { type: 'public_reasoning_summary', text: ' Checked sources. ' },
  });
  assert.equal(view.publicSummary, 'Checked sources.');
  assert.equal(view.status.phase, 'thinking');
  assert.notEqual(view.status.label, view.publicSummary);
});

test('synthesizing is observable before prose and retires when prose begins', () => {
  const message = { ...live, _activity: { type: 'synthesizing' } };
  assert.equal(deriveTurnPresentationState(message).status.phase, 'synthesizing');
  assert.equal(deriveTurnPresentationState({ ...message, rawText: 'Answer.' }).status, undefined);
});

test('an earlier completed tool cannot hide the next deferred tool activity', () => {
  const message = {
    ...live,
    toolCalls: [{ id: 'old', name: 'Read', status: 'completed', output: 'Read file.' }],
    _activity: { type: 'tool', toolCallId: 'new', toolName: 'web_search' },
  };
  assert.equal(
    deriveTurnPresentationState(message, { hasSettledTool: true }).status.phase,
    'tool-running',
  );
  assert.equal(
    deriveTurnPresentationState(
      {
        ...message,
        toolCalls: [
          ...message.toolCalls,
          { id: 'new', name: 'web_search', status: 'completed', output: '' },
        ],
      },
      { hasSettledTool: true },
    ).status,
    undefined,
  );
});

test('startup thinking activity remains waiting until provider reasoning is observed', () => {
  const waiting = {
    type: 'streaming',
    _activity: { type: 'thinking' },
    _liveStatus: { phase: 'waiting', label: 'Waiting', elapsedSec: 5 },
  };
  const status = deriveTurnPresentationState(waiting).status;
  assert.equal(status.phase, 'waiting');
  assert.equal(status.elapsedSec, 5);
  assert.match(status.label, /Waiting/);
  const thinking = deriveTurnPresentationState({
    ...waiting,
    reasoningContent: 'private',
    _liveStatus: { phase: 'thinking', label: 'Thinking', elapsedSec: 1 },
  }).status;
  assert.equal(thinking.phase, 'thinking');
  assert.equal(thinking.elapsedSec, 1);
  assert.match(thinking.label, /Thinking/);
  assert.equal(
    deriveTurnPresentationState({ ...waiting, rawText: 'Answer.', _streamSettled: true }).status,
    undefined,
  );
});

test('intent, public reasoning, status and completed observations stay separate', () => {
  const message = {
    type: 'streaming',
    _taskSummary: 'Compare two methods.',
    summary: 'Used one tool.',
  };
  const view = deriveTurnPresentationState(message);
  assert.equal(view.intentSummary, message._taskSummary);
  assert.equal(view.outcomeSummary, '');
  assert.equal(view.publicSummary, '');
  assert.equal(view.showReasoningSummary, false);
  const done = deriveTurnPresentationState({ ...message, _streamSettled: true });
  assert.equal(done.intentSummary, '');
  assert.equal(done.outcomeSummary, message.summary);
  assert.equal(done.publicSummary, '');
});

test('tool and private reasoning observations never create a thought summary', () => {
  for (const kind of ['tool', 'reasoning', 'waiting', 'synthesis']) {
    const view = deriveTurnPresentationState({
      type: 'assistant',
      turnRuntime: {
        activities: [{ id: 'observed', kind, phase: 'done', startedAt: 100, endedAt: 1200 }],
      },
    });
    assert.equal(view.showReasoningSummary, false);
    assert.equal(view.publicSummary, '');
  }
});

test('thought duration counts only observed reasoning intervals without overlap', () => {
  const entry = { phase: 'done', startedAt: 100, endedAt: 2100 };
  const view = deriveTurnPresentationState({
    type: 'assistant',
    turnRuntime: {
      durationMs: 50000,
      activities: [
        { ...entry, id: 'reasoning', kind: 'reasoning' },
        {
          ...entry,
          id: 'summary',
          kind: 'reasoning_summary',
          startedAt: 1100,
          endedAt: 3100,
          text: 'Compared the methods.',
        },
        { ...entry, id: 'tool', kind: 'tool', endedAt: 50100 },
      ],
    },
  });
  assert.equal(view.reasoningDurationSec, 3);
});

test('the unified activity header selects the running tool without duplicating its summary', () => {
  const tool = { id: 'search', name: 'web_search', input: { query: 'official specifications' } };
  const view = deriveTurnPresentationState(
    { ...live, toolCalls: [tool] },
    { live: true, hasRunningRow: true, activeTool: tool },
  );
  assert.equal(view.status, undefined, 'inline compatibility status yields to the running tool');
  assert.equal(view.activityLive, true);
  assert.equal(view.activityStatus.phase, 'tool-running');
  assert.equal(view.activityLabel, 'Searching "official specifications"…');
});

test('intent can label waiting, and terminal state retires the activity cue', () => {
  const message = {
    ...live,
    _taskSummary: 'Compare specifications',
    _liveStatus: { phase: 'waiting', label: 'Waiting' },
  };
  assert.equal(deriveTurnPresentationState(message).activityLabel, 'Compare specifications');
  assert.equal(
    deriveTurnPresentationState({ ...message, _liveStatus: { phase: 'error', label: 'Failed' } })
      .activityLive,
    false,
  );
});

test('an awaiting tool and answer playback have distinct activity phases', () => {
  const message = { ...live, rawText: 'The answer has started.', _activity: { type: 'done' } };
  const activeTool = { name: 'code_interpreter', status: 'awaiting_approval' };
  assert.equal(
    deriveTurnPresentationState(message, { activeTool }).activityStatus.phase,
    'tool-awaiting',
  );
  const writing = deriveTurnPresentationState(message);
  assert.equal(writing.activityStatus.phase, 'answering');
  assert.equal(writing.showToolbar, false);
  assert.equal(
    deriveTurnPresentationState({ ...message, _streamSettled: true }).activityStatus,
    undefined,
  );
});

test('waiting and deferred tools own the cue until public prose can take over', () => {
  const message = { role: 'assistant', type: 'streaming' };
  const waiting = deriveTurnPresentationState(message);
  assert.equal(waiting.activityStatus.phase, 'waiting');
  assert.equal(waiting.showCursor, false);
  const prose = { ...message, rawText: 'Answer.' };
  assert.equal(deriveTurnPresentationState(prose).showCursor, true);
  const working = deriveTurnPresentationState(prose, {
    activeTool: { id: 'deferred', name: 'web_search', status: 'running' },
  });
  assert.equal(working.activityStatus.phase, 'tool-running');
  assert.equal(working.showCursor, false);
});

test('an inspected phone activity retains the disclosure and its rows through prose and completion', async () => {
  const { JSDOM } = await import('jsdom');
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://local.test/' });
  Object.defineProperty(dom.window, 'innerWidth', { value: 390 });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    Element: dom.window.Element,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  const root = createRoot(document.getElementById('root'));
  let resetBridgeCache;
  try {
    const gateway = await import('../src/react/legacy/gateway.ts');
    resetBridgeCache = gateway.resetBridgeCache;
    gateway.setLegacyActions({
      render: {
        renderAssistantHTML: (text) => '<p>' + text + '</p>',
        renderAssistantProgressive: (text) => '<p>' + text + '</p>',
      },
      postRender: {},
    });
    const { AssistantTurn } = await import('../src/react/tool-run/AssistantTurn.tsx');
    const calls = Array.from({ length: 4 }, (_, index) => ({
      id: 'search-' + index,
      name: 'web_search',
      status: 'running',
      input: { query: 'Source ' + index },
      textOffset: 0,
    }));
    const render = (rawText, toolCalls, live) =>
      act(() =>
        root.render(
          React.createElement(AssistantTurn, {
            live,
            message: { role: 'assistant', clientId: 'activity-test', rawText, toolCalls },
          }),
        ),
      );
    const header = () => document.querySelector('[data-testid="turn-activity-toggle"]');
    const region = () => document.querySelector('[data-testid="turn-activity-body"]');
    await render('', calls, true);
    const toggle = header();
    const body = region();
    assert.ok(toggle && body);
    assert.ok(body.hasAttribute('inert'));
    await act(() => toggle.click());
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    const first = body.querySelector('[data-tcid="search-0"]');
    assert.ok(first);
    toggle.focus();
    const completed = calls.map((call) => ({ ...call, status: 'completed' }));
    await render('Public answer.', completed, true);
    assert.equal(header(), toggle);
    assert.equal(region(), body);
    assert.equal(body.querySelector('[data-tcid="search-0"]'), first);
    assert.equal(body.querySelectorAll('.rn-tool-row').length, 4);
    assert.equal(document.querySelectorAll('.inline-live-tool').length, 0);
    await render('Public answer.', completed, false);
    assert.equal(header(), toggle);
    assert.equal(document.activeElement, toggle);
    assert.equal(body.querySelector('[data-tcid="search-0"]'), first);
    assert.equal(body.querySelectorAll('.tool-run-group').length, 0);
    await act(() => toggle.click());
    assert.ok(body.hasAttribute('inert'));
    assert.ok(body.classList.contains('collapsed'));
    assert.equal(body.querySelector('[data-tcid="search-0"]'), first);
    await act(() => toggle.click());
    assert.equal(body.querySelector('[data-tcid="search-0"]'), first, 'reopen reverses in place');
    await act(() => toggle.click());
    await act(() => {
      const end = new window.Event('transitionend', { bubbles: true });
      Object.defineProperty(end, 'propertyName', { value: 'grid-template-rows' });
      body.dispatchEvent(end);
    });
    assert.equal(body.querySelector('.rn-tool-row'), null);
    assert.equal(region(), body);
  } finally {
    await act(() => root.unmount());
    resetBridgeCache?.();
    dom.window.close();
    Object.assign(globalThis, previous);
  }
});

test('live public summaries use a known next tool anchor, otherwise stay at the tail', async () => {
  const { publicInlineSummaryPlacements } =
    await import('../src/react/tool-run/publicInlineSummaryPlacements.ts');
  const call = (id) => ({ kind: 'tool', call: { id, name: 'web_search' } });
  const activities = [
    { id: 'private', kind: 'reasoning', startedAt: 1, text: 'PRIVATE' },
    { id: 'before', kind: 'reasoning_summary', startedAt: 2, text: 'Planning search.' },
    { id: 't1', kind: 'tool', toolCallId: 'first', startedAt: 3 },
    { id: 'after', kind: 'reasoning_summary', startedAt: 4, text: 'Comparing sources.' },
    { id: 't2', kind: 'tool', toolCallId: 'second', startedAt: 5 },
    { id: 'tail', kind: 'reasoning_summary', startedAt: 6, text: 'Checking conclusions.' },
  ];
  const placement = publicInlineSummaryPlacements(activities, 'ignored fallback', [
    call('first'),
    call('second'),
    call('unknown'),
  ]);
  assert.deepEqual(
    [...placement.beforeTool].map(([id, steps]) => [id, steps.map((s) => s.id)]),
    [
      ['first', ['before']],
      ['second', ['after']],
    ],
  );
  assert.deepEqual(
    placement.tail.map((s) => s.id),
    ['tail'],
  );
  const deferred = publicInlineSummaryPlacements(activities, undefined, [call('first')]);
  assert.deepEqual(
    deferred.tail.map((s) => s.id),
    ['after', 'tail'],
  );
});
