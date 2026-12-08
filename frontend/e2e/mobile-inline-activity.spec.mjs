import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, expectNoGlobalError } from './_chat-workbench.mjs';

test('one archived search reveals real sources with one disclosure', async ({ page }) => {
  await prepareChatWorkbench(page, {
    viewport: { width: 390, height: 844 },
    messages: [
      {
        clientId: 'single-search-answer',
        role: 'assistant',
        rawText: 'The answer remains in the transcript.',
        _activity: { type: 'public_reasoning_summary', text: 'Checked the public findings.' },
        toolCalls: [
          {
            id: 'single-search',
            name: 'web_search',
            input: { query: 'a long query that need not be repeated in the finished answer' },
            status: 'completed',
            textOffset: 0,
            output: 'INTERNAL_DIAGNOSTIC_DO_NOT_RENDER',
            results: [
              {
                title: 'First finding',
                url: 'https://example.com/one',
                snippet: 'A useful summary.',
              },
              { title: 'Second finding', url: 'https://example.net/two' },
              { title: 'Duplicate domain', url: 'https://example.com/duplicate' },
              { title: 'Invalid source', url: 'javascript:void(0)' },
            ],
          },
        ],
      },
    ],
  });
  await page.route('**/api/v2/favicons?*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="7" fill="#176171"/></svg>',
    }),
  );
  const answer = page.locator('[data-client-id="single-search-answer"]');
  const trigger = answer.getByTestId('turn-activity-toggle');
  const details = answer.getByTestId('turn-activity-body');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAccessibleName('Searched 2 sites');
  const marks = trigger.getByTestId('tool-site-mark');
  await expect(marks).toHaveCount(2);
  await expect(marks.nth(0)).toHaveAttribute('title', 'example.com');
  await expect(marks.nth(1)).toHaveAttribute('title', 'example.net');
  await expect(details.getByTestId('tool-source').first()).toBeHidden();
  await trigger.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(details.getByTestId('tool-row-single-search')).toHaveCount(0);
  await expect(details.getByRole('link', { name: /First finding.*example.com/ })).toHaveAttribute(
    'href',
    'https://example.com/one',
  );
  await expect(details.getByRole('link', { name: /Second finding.*example.net/ })).toBeVisible();
  await expect(details.getByTestId('tool-source')).toHaveCount(2);
  await expect(details.getByText('A useful summary.')).toBeVisible();
  const firstSource = details.getByRole('link', { name: 'First finding example.com', exact: true });
  await expect(firstSource).toHaveAccessibleDescription('A useful summary.');
  await expect(details.getByText('Checked the public findings.')).toBeVisible();
  await expect(details.getByTestId('tool-source').first().locator('img')).toBeVisible();
  await expect(answer).not.toContainText('INTERNAL_DIAGNOSTIC_DO_NOT_RENDER');
  await details.getByRole('link').first().focus();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(answer.getByText('The answer remains in the transcript.')).toBeVisible();
  await expectNoGlobalError(page);
});

test('mobile live execution follows prose and folds into the same answer on completion', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: { width: 390, height: 844 }, lang: 'zh' });
  await page.evaluate(async () => {
    window.__inlineActivity = await window.addStreamingMessage({ userPrompt: '查阅公开资料。' });
    window.__inlineActivity.append('先查公开资料。\n\n');
    let seq = 0;
    window.__inlineEvent = (activity) =>
      window.__inlineActivity.recordTurnEvent({
        version: 1,
        turnId: 'mobile-inline-activity',
        seq: ++seq,
        at: Date.now(),
        type: 'activity.upsert',
        activity,
      });
  });
  const answer = page.locator('.msg.assistant .msg-body').last();
  const first = answer.getByText('先查公开资料。', { exact: true });
  await expect(first).toBeVisible();
  await page.evaluate(() => {
    const ctl = window.__inlineActivity;
    ctl.recordToolUse({ id: 'first-search', name: 'web_search', input: { query: '公开资料' } });
  });
  const row = answer.getByTestId('tool-row-first-search');
  await expect(row.getByRole('status')).toContainText('正在搜索');
  await page.evaluate(() => {
    const ctl = window.__inlineActivity;
    ctl.recordToolResult({
      id: 'first-search',
      name: 'web_search',
      ok: true,
      status: 'completed',
      output: 'INTERNAL_DIAGNOSTIC_DO_NOT_RENDER',
      results: [
        { url: 'https://help.openai.com/', title: 'Help center' },
        { url: 'https://help.openai.com/en/faq', title: 'FAQ' },
        { url: 'https://developers.openai.com/', title: 'Developer guide' },
      ],
    });
    ctl.append('接着对照实现。\n\n');
  });
  const second = answer.getByText('接着对照实现。', { exact: true });
  await expect(second).toBeVisible();
  await expect(row).toHaveAccessibleName('已搜索 2 个网站');
  await expect(row.locator('.inline-tool-chevron')).toHaveCount(1);
  const [before, activity, after] = await Promise.all([
    first.boundingBox(),
    row.boundingBox(),
    second.boundingBox(),
  ]);
  expect(activity.height).toBeGreaterThanOrEqual(44);
  const [bodySize, activitySize] = await Promise.all(
    [first, row].map((node) =>
      node.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    ),
  );
  expect(activitySize).toBeLessThan(bodySize);
  expect(activity.y).toBeGreaterThanOrEqual(before.y + before.height);
  expect(after.y).toBeGreaterThanOrEqual(activity.y + activity.height);
  const sources = answer.getByTestId('tool-sources');
  await expect(sources).toHaveCount(0);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(sources.getByTestId('tool-source-host')).toHaveText([
    'help.openai.com',
    'developers.openai.com',
  ]);
  await row.press('Enter');
  await expect(sources).toHaveCount(0);
  await expect(answer.getByText('INTERNAL_DIAGNOSTIC_DO_NOT_RENDER')).toHaveCount(0);
  await second.evaluate((node) => {
    window.__retainedActivityProse = node;
  });

  await page.evaluate(() => {
    window.__inlineEvent({
      id: 'prepare',
      kind: 'reasoning_summary',
      phase: 'done',
      startedAt: Date.now(),
      text: '准备第二轮检索。',
    });
  });
  await expect(answer.locator('.inline-public-summary')).toContainText('准备第二轮检索。');
  await page.evaluate(() => {
    const ctl = window.__inlineActivity;
    ctl.recordToolUse({ id: 'next-search', name: 'web_search', input: { query: '实现' } });
    window.__inlineEvent({
      id: 'next-tool',
      kind: 'tool',
      phase: 'running',
      startedAt: Date.now(),
      toolCallId: 'next-search',
      toolName: 'web_search',
    });
  });
  const pending = answer.getByTestId('tool-row-next-search');
  await expect(pending.getByRole('status')).toBeVisible();
  await expect(answer.getByTestId('thinking-step-spinner')).toHaveCount(1);
  await expect(answer.locator('.inline-public-summary')).toHaveCount(1);
  const [publicStep, nextRow] = await Promise.all([
    answer.locator('.inline-public-summary').boundingBox(),
    pending.boundingBox(),
  ]);
  expect(publicStep.y).toBeLessThan(nextRow.y);
  await expect(answer.getByTestId('turn-activity-toggle')).toHaveCount(0);

  await page.evaluate(() => {
    const ctl = window.__inlineActivity;
    ctl.recordToolResult({ id: 'next-search', name: 'web_search', ok: true, status: 'completed' });
    window.__inlineEvent({
      id: 'compare',
      kind: 'reasoning_summary',
      phase: 'done',
      startedAt: Date.now(),
      text: '比较了两轮证据。',
    });
    ctl.append('### 结论\n\n正文保留，过程折叠。');
    ctl.finish();
  });
  await expect(answer.getByRole('heading', { name: '结论' })).toBeVisible();
  const archive = answer.getByTestId('turn-activity-toggle');
  await expect(archive).toHaveAttribute('aria-expanded', 'false');
  await expect(answer.locator('.inline-live-tool')).toHaveCount(0);
  await expect(answer.locator('.inline-public-summary')).toHaveCount(0);
  expect(await second.evaluate((node) => node === window.__retainedActivityProse)).toBe(true);
  await archive.click();
  await expect(answer.getByTestId('turn-activity-body')).toContainText('比较了两轮证据。');
  await expect(answer.getByTestId('turn-activity-body')).toContainText('准备第二轮检索。');
  await expect(row).toBeVisible();
  await expect(row.getByTestId('tool-site-mark')).toHaveCount(2);
  await row.click();
  await expect(sources.getByTestId('tool-source-host')).toHaveText([
    'help.openai.com',
    'developers.openai.com',
  ]);
  await archive.press('Escape');
  await expect(archive).toBeFocused();
  await expect(answer.getByRole('heading', { name: '结论' })).toBeVisible();
  await expectNoGlobalError(page);
});

test('latest search previews only returned sources and respects the reader’s choice', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: { width: 390, height: 844 } });
  await page.route('**/api/v2/favicons?*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="7" fill="#176171"/></svg>',
    }),
  );
  await page.evaluate(async () => {
    window.__inlineActivity = await window.addStreamingMessage({ userPrompt: 'Check sources.' });
    window.__inlineActivity.append('First, check a source.\n\n');
  });
  const answer = page.locator('.msg.assistant .msg-body').last();
  await expect(answer.getByText('First, check a source.')).toBeVisible();
  const start = (id) =>
    page.evaluate((toolId) => {
      window.__inlineActivity.recordToolUse({
        id: toolId,
        name: 'web_search',
        input: { query: 'public sources' },
      });
    }, id);
  const settle = (id) =>
    page.evaluate((toolId) => {
      window.__inlineActivity.recordToolResult({
        id: toolId,
        name: 'web_search',
        ok: true,
        status: 'completed',
        results: [{ url: 'https://developer.apple.com/design/', title: 'Apple Design' }],
      });
    }, id);

  await start('preview');
  const first = answer.getByTestId('tool-row-preview');
  await expect(first.getByRole('status')).toBeVisible();
  await expect(answer.getByTestId('tool-sources')).toHaveCount(0);
  await settle('preview');
  const preview = answer.getByRole('link', { name: 'developer.apple.com' });
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(preview).toBeVisible();
  await expect(preview.locator('img')).toHaveAttribute(
    'src',
    '/api/v2/favicons?url=https%3A%2F%2Fdeveloper.apple.com',
  );
  await expect.poll(() => preview.locator('img').evaluate((img) => img.naturalWidth)).toBe(16);
  await page.evaluate(() => window.__inlineActivity.append('Back to the answer.\n\n'));
  await expect(answer.getByText('Back to the answer.')).toBeVisible();
  await expect(first).toHaveAttribute('aria-expanded', 'false');
  await expect(preview).toHaveCount(0);

  await start('keep');
  const second = answer.getByTestId('tool-row-keep');
  await expect(second.getByRole('status')).toBeVisible();
  await settle('keep');
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await preview.focus();
  await page.evaluate(() => window.__inlineActivity.append('More explanation.\n\n'));
  await expect(answer.getByText('More explanation.')).toBeVisible();
  await expect(preview).toBeFocused();
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await second.focus();
  await second.press('Enter');
  await expect(preview).toHaveCount(0);
  await expect(second).toBeFocused();
  await expectNoGlobalError(page);
});

test('finishing does not take a mobile reader off a focused search result', async ({ page }) => {
  await prepareChatWorkbench(page, { viewport: { width: 390, height: 844 } });
  await page.evaluate(async () => {
    const ctl = await window.addStreamingMessage({ userPrompt: 'Check the evidence.' });
    window.__readingSourceTurn = ctl;
    ctl.append('Checking the source.\n\n');
  });
  const answer = page.locator('.msg.assistant .msg-body').last();
  await expect(answer.getByText('Checking the source.')).toBeVisible();
  await page.evaluate(() => {
    const ctl = window.__readingSourceTurn;
    ctl.recordToolUse({ id: 'reading', name: 'web_search', input: { query: 'evidence' } });
    ctl.recordToolResult({
      id: 'reading',
      name: 'web_search',
      ok: true,
      status: 'completed',
      results: [{ title: 'Guide', url: 'https://example.com/guide' }],
    });
  });
  const link = answer.getByRole('link', { name: 'example.com', exact: true });
  await expect(link).toBeVisible();
  await link.focus();
  await page.evaluate(() => {
    const ctl = window.__readingSourceTurn;
    ctl.append('The verified answer.');
    ctl.finish();
  });
  await expect(answer.getByText('The verified answer.')).toBeVisible();
  await expect(link).toBeFocused();
  await expect(answer.getByTestId('turn-activity-toggle')).toHaveCount(0);
  const composer = page.locator('#composerRoot [contenteditable="true"]');
  await composer.focus();
  await expect(composer).toBeFocused();
  await expect(answer.getByTestId('turn-activity-toggle')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(link).toHaveCount(0);
  await expectNoGlobalError(page);
});
