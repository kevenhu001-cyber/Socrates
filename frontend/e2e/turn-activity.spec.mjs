import { test, expect } from './_state-fixture.mjs';
import {
  completeFrame,
  namedFrame,
  prepareChatWorkbench,
  reasoningFrame,
  textFrame,
  WORKBENCH_VIEWPORTS,
} from './_chat-workbench.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle, publishChatRuntime } from './_lib.mjs';

async function controller(page) {
  await page.evaluate(async () => {
    window.__activityController = await window.addStreamingMessage({
      userPrompt: '为什么 React 页面掉帧，先检查状态管理再看动画？',
    });
    window.__activityController.recordTurnActivity({ type: 'thinking' });
    window.__activityController.appendThinking('PRIVATE SCRATCH WORK: 第一阶段检查组件树。');
  });
}

test('activity hands the same message body to the first answer token', async ({ page }) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    window.__thinkingController = await window.addStreamingMessage({
      userPrompt: '先分析问题，再给出答案。',
    });
    window.__thinkingController.recordTurnActivity({ type: 'thinking' });
  });

  const message = page.locator('#msgList .msg.assistant').last();
  const surface = message.locator('.msg-body.turn-surface');
  await expect(surface).toHaveCount(1);
  await expect(surface).toHaveAttribute('data-ui-surface', 'assistant-turn');
  await expect(surface).toHaveAttribute('data-turn-state', 'live');
  const status = message.locator('.rn-turn-activity.is-live');
  await expect(status).toHaveCount(1);
  // One current-action line, with no duplicate status row below it.
  await expect(status.getByTestId('turn-activity-label')).toHaveText('Waiting for the response.');
  await expect(status.getByTestId('turn-activity-duration')).toContainText(/\d/);
  await expect(status.getByTestId('thinking-step-spinner')).toHaveCount(0);
  await expect(status.getByTestId('turn-activity-indicator')).toHaveCount(1);
  await expect(status.getByTestId('turn-activity-label')).toHaveAttribute('role', 'status');
  const before = await status.boundingBox();

  await page.evaluate(() => window.__thinkingController.append('回答从同一个消息正文位置开始。'));
  await expect(message.locator('.rn-turn-activity.is-live')).toHaveCount(1);
  await expect(message.locator('.rn-turn-activity')).toHaveAttribute('data-answer-started', 'true');
  const answer = message.locator('.tool-run-prose p').first();
  await expect(answer).toContainText('回答从同一个消息正文位置开始。');
  await expect(surface).toHaveAttribute('data-turn-state', 'live');
  const after = await answer.boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(Math.abs((after?.x || 0) - (before?.x || 0))).toBeLessThanOrEqual(8);
});

test('waiting time is separate from observed model reasoning', async ({ page }) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    // Advance only the turn's wall clock; avoid sleeping five seconds per test.
    const realNow = Date.now;
    let offset = 0;
    Date.now = () => realNow() + offset;
    window.__advanceReasoningClock = () => {
      offset = 5000;
    };
    window.__waitingController = await window.addStreamingMessage({});
    window.__waitingController.recordTurnActivity({ type: 'thinking' });
  });
  const message = page.locator('#msgList .msg.assistant').last();
  const status = message.locator('.rn-turn-activity.is-live');
  await expect(status).toHaveAttribute('data-phase', 'waiting');
  await expect(status.getByTestId('turn-activity-label')).toHaveText('Waiting for the response.');
  await expect(status.getByTestId('turn-activity-indicator')).toHaveCount(1);
  await expect(status.getByTestId('turn-activity-label')).toHaveAttribute('role', 'status');
  await expect(status.getByTestId('thinking-step-spinner')).toHaveCount(0);
  await page.evaluate(() => window.__advanceReasoningClock());
  await expect(status.getByTestId('turn-activity-duration')).toContainText(/[5-9]\s?(s|秒)/);
  await page.screenshot({ path: 'test-results/waiting-response.png' });
  await page.evaluate(() => window.__waitingController.appendThinking('PRIVATE REASONING'));
  await expect(status).toHaveAttribute('data-phase', 'thinking');
  await expect(status.getByTestId('turn-activity-label')).toHaveText('Thinking…');
  await expect(status.getByTestId('turn-activity-indicator')).toHaveCount(1);
  await expect(status.getByTestId('turn-activity-label')).toHaveAttribute('role', 'status');
  const duration = await page.evaluate(
    () => window.__socratesTestState.session().messages.at(-1).reasoningDurationSec,
  );
  expect(duration).toBe(0);
  await page.screenshot({ path: 'test-results/observed-reasoning.png' });
  await expect(message).not.toContainText('PRIVATE REASONING');
  await page.evaluate(() => window.__waitingController.append('这才是正文。'));
  await expect(status).toHaveCount(1);
  await expect(message.locator('.rn-turn-activity')).toHaveAttribute('data-answer-started', 'true');
  await page.evaluate(() => window.__waitingController.finish());
});

test('reasoning bursts share a frame and retain the final chunk when stopped', async ({ page }) => {
  await prepareChatWorkbench(page);
  const evidence = await page.evaluate(async () => {
    const turn = await window.addStreamingMessage({ clientId: 'reasoning-burst' });
    const readReasoning = () =>
      window.__socratesTestState.session().messages.at(-1).reasoningContent;
    let publications = 0;
    const countUpdate = (event) => {
      if (event.detail.type === 'stream-delta' && event.detail.messageId === 'reasoning-burst') {
        publications += 1;
      }
    };
    window.addEventListener('socrates:chat-runtime-changed', countUpdate);
    const chunks = Array.from({ length: 100 }, (_, i) => `思考 ${i}。 `);
    try {
      for (const chunk of chunks) turn.appendThinking(chunk);
      const first = { publications, text: readReasoning() };
      await new Promise(requestAnimationFrame);
      const frame = { publications, text: readReasoning() };

      // Stop in the same task, before the next reasoning frame can paint.
      turn.appendThinking('最后一段。');
      turn.append('Partial answer.');
      turn.abort();
      await new Promise(requestAnimationFrame);
      return { first, frame, stopped: readReasoning(), publications };
    } finally {
      window.removeEventListener('socrates:chat-runtime-changed', countUpdate);
    }
  });
  const combined = Array.from({ length: 100 }, (_, i) => `思考 ${i}。 `).join('');
  expect(evidence.first).toEqual({ publications: 1, text: '思考 0。 ' });
  expect(evidence.frame).toEqual({ publications: 2, text: combined });
  expect(evidence.stopped).toBe(combined + '最后一段。');
  expect(evidence.publications).toBe(2);
  const message = page.locator('[data-client-id="reasoning-burst"]');
  await expect(message).toContainText('Partial answer.');
});

test('settled assistant history keeps the same surface when only legacy HTML exists', async ({
  page,
}) => {
  await prepareChatWorkbench(page, {
    messages: [
      { clientId: 'history-user', role: 'user', rawText: '历史问题', html: '<p>历史问题</p>' },
      {
        clientId: 'history-assistant',
        role: 'assistant',
        rawText: '',
        html: '<p>历史答案仍在同一个回答 surface 中。</p>',
      },
    ],
  });

  const message = page.locator('#msgList .msg.assistant').last();
  const surface = message.locator('.msg-body.turn-surface');
  await expect(surface).toHaveAttribute('data-ui-surface', 'assistant-turn');
  await expect(surface).toHaveAttribute('data-turn-state', 'settled');
  await expect(surface.locator('.tool-run-prose')).toContainText(
    '历史答案仍在同一个回答 surface 中。',
  );
});

test('streaming actions are absent and running tools own the activity surface', async ({
  page,
}) => {
  await prepareChatWorkbench(page);
  await controller(page);
  const message = page.locator('#msgList .msg.assistant').last();
  await expect(message.locator('.rn-turn-activity.is-live')).toHaveCount(1);
  await expect(message.locator('.msg-toolbar')).toBeHidden();
  await expect(message).not.toContainText('PRIVATE SCRATCH WORK');
  await expect(message).not.toContainText('相关解析与说明');

  await page.evaluate(() => {
    const ctl = window.__activityController;
    ctl.recordTurnActivity({ type: 'tool', toolCallId: 'search', toolName: 'web_search' });
    ctl.recordToolUse({
      id: 'search',
      name: 'web_search',
      input: { query: 'React Context rendering' },
    });
    ctl.appendThinking('More private scratch work while searching.');
  });
  await expect(message.locator('.rn-turn-activity.is-live')).toHaveCount(1);
  await expect(message.locator('.rn-turn-activity')).toHaveCount(1);
  const activityToggle = message.getByTestId('turn-activity-toggle');
  const thoughtsPanel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(activityToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(thoughtsPanel).toBeHidden();
  // The collapsed header shows one current action without pushing transcript layout.
  await expect(message.getByTestId('turn-activity-label')).toContainText('React Context rendering');

  // A later-started parallel call becomes the sole headline; opening Thoughts
  // shows both running calls with only the newest animated.
  await page.waitForTimeout(20);
  await page.evaluate(() => {
    const ctl = window.__activityController;
    ctl.recordTurnActivity({
      type: 'tool',
      toolCallId: 'latest-search',
      toolName: 'web_search',
    });
    ctl.recordToolUse({
      id: 'latest-search',
      name: 'web_search',
      input: { query: 'latest API reference' },
    });
  });
  await expect(message.getByTestId('turn-activity-label')).toContainText('latest API reference');
  await expect(message.getByTestId('turn-activity-duration')).toContainText(/\d/);
  await activityToggle.click();
  await expect(activityToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(thoughtsPanel).toBeVisible();
  await expect(thoughtsPanel.locator('.rn-tool-row[data-state="running"]')).toHaveCount(2);
  await expect(
    thoughtsPanel.locator('.rn-tool-row[data-tcid="search"]').getByTestId('thinking-step-spinner'),
  ).toHaveCount(0);
  await expect(
    thoughtsPanel
      .locator('.rn-tool-row[data-tcid="latest-search"]')
      .getByTestId('thinking-step-spinner'),
  ).toHaveCount(1);
  await expect(thoughtsPanel.locator('.rn-tool-row[data-tcid="latest-search"]')).toBeVisible();
  await expect(message.locator('.msg-toolbar button')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/turn-activity-running.png' });

  await page.evaluate(() => {
    const ctl = window.__activityController;
    ctl.recordToolResult({
      id: 'search',
      name: 'web_search',
      ok: true,
      status: 'completed',
      output: 'Found documentation.',
      results: [],
    });
    ctl.recordToolResult({
      id: 'latest-search',
      name: 'web_search',
      ok: true,
      status: 'completed',
      output: 'Found the latest API reference.',
      results: [],
    });
    ctl.recordTurnActivity({ type: 'synthesizing' });
    ctl.append('The relevant evidence is now in the answer.');
    ctl.recordTurnActivity({ type: 'done', durationMs: 1200 });
  });
  await expect(message.locator('.msg-toolbar')).toBeHidden();
  await page.evaluate(() => window.__activityController.finish());
  await expect(message).toHaveAttribute('data-stream-settled', 'true');
  await expect(message.locator('.msg-body.turn-surface')).toHaveAttribute(
    'data-turn-state',
    'settled',
  );
  await expect(message.locator('.msg-toolbar button').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/turn-activity-settled.png' });
});

for (const [viewportName, viewport] of Object.entries(WORKBENCH_VIEWPORTS)) {
  test(`partial tool failure is disclosed without labelling the answer as failed (${viewportName})`, async ({
    page,
  }) => {
    await prepareChatWorkbench(page, {
      viewport,
      messages: [
        {
          clientId: 'partial-failure-answer',
          role: 'assistant',
          rawText: 'The verified source was enough to answer.',
          toolCalls: [
            {
              id: 'ok',
              name: 'web_search',
              status: 'completed',
              input: { query: 'verified source' },
            },
            {
              id: 'failed',
              name: 'web_search',
              status: 'error',
              input: { query: 'additional source' },
            },
          ],
        },
      ],
    });
    const message = page.locator('#msgList .msg.assistant').last();
    const activity = message.getByTestId('turn-activity-toggle');
    await expect(activity).toHaveText('View activity');
    await expect(activity).toHaveAttribute('aria-expanded', 'false');
    await expect(message).toContainText('The verified source was enough to answer.');
    await activity.click();
    const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
    await expect(panel.locator('[data-tcid="failed"][data-state="error"]')).toContainText(
      'Search failed',
    );
    await expect(panel.locator('[data-tcid="ok"][data-state="done"]')).toBeVisible();
  });
}

test('detail-free rows are static and native UI output is outside disclosure', async ({ page }) => {
  await prepareChatWorkbench(page, {
    messages: [
      {
        clientId: 'native-ui',
        role: 'assistant',
        rawText: 'Adjust the inputs below.',
        type: null,
        toolCalls: [
          {
            id: 'ui',
            name: 'render_intelligent_ui',
            status: 'completed',
            textOffset: 0,
            output: '',
            input: {
              version: 1,
              nodes: [
                { id: 'panel', type: 'panel', title: 'Evidence', state: { count: 2 } },
                {
                  id: 'value',
                  type: 'metric',
                  parent: 'panel',
                  label: 'Count',
                  value: { state: 'count' },
                },
                {
                  id: 'add',
                  type: 'button',
                  parent: 'panel',
                  label: 'Add one',
                  action: { type: 'increment', key: 'count', value: 1 },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  await expect(page.locator('.intui')).toBeVisible();
  const before = await page.locator('.intui').innerText();
  await page.getByRole('button', { name: 'Add one', exact: true }).click();
  await expect.poll(() => page.locator('.intui').innerText()).not.toBe(before);
  await page.getByTestId('turn-activity-toggle').click();
  // The native UI lives in the answer, not a duplicate tool disclosure.
  await expect(page.getByTestId('tool-row-ui')).not.toHaveAttribute('aria-expanded', /.+/);
  await expect(page.getByTestId('tool-detail')).toHaveCount(0);
  await expect(page.locator('.intui')).toBeVisible();

  await page.evaluate(() => {
    window.__socratesTestState.patch({
      session: {
        messages: [
          {
            clientId: 'static-row',
            role: 'assistant',
            rawText: 'Done.',
            type: null,
            toolCalls: [
              { id: 'empty', name: 'unknown_tool', status: 'completed', textOffset: 0, output: '' },
            ],
          },
        ],
      },
    });
  });
  await publishChatRuntime(page, { type: 'state-synced', reason: 'static-row-fixture' });
  await page.locator('#msgList .msg.assistant').last().getByTestId('turn-activity-toggle').click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(panel.locator('.rn-tool-row[data-tcid="empty"]')).toHaveCount(1);
  await expect(panel.locator('[data-testid="tool-row-empty"][role="button"]')).toHaveCount(0);
});

test('native UI survives a tool-only settled turn and recovers raw streamed arguments', async ({
  page,
}) => {
  const document = {
    version: 1,
    nodes: [
      { id: 'panel', type: 'panel', title: 'Recovered UI' },
      { id: 'value', type: 'metric', parent: 'panel', label: 'Score', value: 7 },
    ],
  };
  await prepareChatWorkbench(page, {
    messages: [
      {
        clientId: 'native-ui-tool-only',
        role: 'assistant',
        rawText: '',
        html: '',
        type: null,
        toolCalls: [
          {
            id: 'ui-raw',
            name: 'render_intelligent_ui',
            status: 'completed',
            textOffset: 0,
            output: 'Rendered 2 UI nodes',
            input: { __raw: JSON.stringify(document) },
          },
        ],
      },
    ],
  });

  const message = page.locator('#msgList .msg.assistant[data-client-id="native-ui-tool-only"]');
  await expect(message).toHaveCount(1);
  await expect(message.locator('.intui')).toBeVisible();
  // The root panel's title is hoisted into the surface heading, so the
  // panel element itself only carries its body.
  await expect(message.getByRole('heading', { name: 'Recovered UI', exact: true })).toBeVisible();
  await expect(message.locator('[data-intui-id="value"]')).toContainText('7');
});

test('uncommitted native UI arguments remain hidden until a result arrives', async ({ page }) => {
  const document = {
    version: 1,
    nodes: [
      { id: 'panel', type: 'panel', title: 'Live UI' },
      { id: 'progress', type: 'progress', parent: 'panel', label: 'Ready', value: 40, max: 100 },
    ],
  };
  await prepareChatWorkbench(page, {
    messages: [
      {
        clientId: 'native-ui-arguments',
        role: 'assistant',
        rawText: '',
        html: '',
        type: null,
        toolCalls: [
          {
            id: 'ui-arguments',
            name: 'render_intelligent_ui',
            status: 'running',
            textOffset: 0,
            output: null,
            input: null,
            argumentsText: JSON.stringify(document),
          },
        ],
      },
    ],
  });

  const message = page.locator('#msgList .msg.assistant[data-client-id="native-ui-arguments"]');
  await expect(message).toHaveCount(1);
  await expect(message.locator('.intui')).toHaveCount(0);
});

test('the browser states the effort intent and leaves MiniMax specifics to the server', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('socrates-last-active-id', 'minimax-m3');
    localStorage.setItem('socrates-reasoning-effort', 'low');
  });
  await mockAuthedApp(page, {
    apiKeys: {
      providers: [
        {
          id: 'minimax-m3',
          label: 'MiniMax',
          model: 'MiniMax-M3',
          url: 'https://api.openai.com/v1',
          hasKey: true,
          isActive: true,
        },
      ],
    },
  });
  let sentBody;
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    sentBody = route.request().postDataJSON();
    await route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"M3 answer."}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.submitChatMessage('Say hello.');
  });
  await expect.poll(() => sentBody).toBeTruthy();
  /* The browser states the intent and injects no vendor field: MiniMax's
     reasoning_split and its thinking switch are resolved server-side from
     the real model, which the browser cannot know. */
  expect(sentBody.extra_body).toBeUndefined();
  expect(sentBody.reasoning_effort).toBe('low');
  await expect(page.locator('#msgList .msg.assistant').last()).toContainText('M3 answer.');
});

test('streamed observations and tool results are inspectable without exposing private reasoning', async ({
  page,
}) => {
  const now = Date.now();
  const activity = {
    id: 'reasoning-1',
    kind: 'reasoning',
    phase: 'done',
    startedAt: now - 110,
    endedAt: now,
  };
  await prepareChatWorkbench(page, {
    viewport: WORKBENCH_VIEWPORTS.mobile,
    streamBody: [
      reasoningFrame('PRIVATE PROVIDER REASONING'),
      namedFrame('turn_event', {
        version: 1,
        turnId: 'browser-turn',
        seq: 1,
        at: now,
        type: 'activity.upsert',
        activity,
      }),
      namedFrame('tool_use', [
        { id: 'search-1', name: 'web_search', input: { query: 'official numbers' } },
      ]),
      namedFrame('tool_result', {
        id: 'search-1',
        name: 'web_search',
        ok: true,
        status: 'completed',
        output: 'Found it.',
      }),
      textFrame('The final answer is 42.'),
      completeFrame(),
    ].join(''),
  });
  await page.evaluate(() => window.submitChatMessage('Find the official numbers.'));
  const message = page.locator('#msgList .msg.assistant').last();
  await expect(message).toContainText('The final answer is 42.');
  const toggle = message.getByTestId('turn-activity-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  const thoughtsPanel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(thoughtsPanel.getByText('Reasoning finished')).toBeVisible();
  await expect(thoughtsPanel.locator('[data-tcid="search-1"]')).toBeVisible();
  await expect(message).not.toContainText('PRIVATE PROVIDER REASONING');
  await expect(thoughtsPanel).not.toContainText('PRIVATE PROVIDER REASONING');
  await page.screenshot({ path: 'test-results/streamed-activity-mobile.png' });
});

test('reasoning without an answer leaves a visible retry action', async ({ page }) => {
  await prepareChatWorkbench(page, {
    streamBody: reasoningFrame('PRIVATE PROVIDER REASONING') + completeFrame(),
  });
  await page.evaluate(() => window.submitChatMessage('Explain the result.'));
  const message = page.locator('#msgList .msg.assistant').last();
  await expect(message).toContainText('The model ended without an answer.');
  await expect(message.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(message).not.toContainText('PRIVATE PROVIDER REASONING');
});

test('a watchdog timeout leaves the partial answer and an actionable retry', async ({ page }) => {
  const detail = 'The model stopped making progress and the turn was cancelled.';
  await prepareChatWorkbench(page, {
    streamBody: [
      textFrame('Partial answer before the timeout.'),
      namedFrame('error', {
        code: 'TURN_IDLE_TIMEOUT',
        message: detail,
        status: 504,
        retryable: true,
      }),
      completeFrame(),
    ].join(''),
  });
  await page.evaluate(() => window.submitChatMessage('Explain the result.'));
  const message = page.locator('#msgList .msg.assistant').last();
  await expect(message).toContainText('Partial answer before the timeout.');
  await expect(message).toContainText(detail);
  await expect(message.getByRole('button', { name: 'Retry' })).toBeVisible();
});
