import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, expectNoGlobalError } from './_chat-workbench.mjs';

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
