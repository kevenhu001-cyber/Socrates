import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';
import { TURN, openActivity, toolRow } from './_turn-ui.mjs';

const nodes = [
  { id: 'panel', type: 'panel', title: 'Estimate', state: { count: 2 } },
  { id: 'count', type: 'metric', parent: 'panel', label: 'Count', value: { state: 'count' } },
  {
    id: 'add',
    type: 'button',
    parent: 'panel',
    label: 'Add one',
    action: { type: 'increment', key: 'count', amount: 1 },
  },
  {
    id: 'tabs',
    type: 'tabs',
    parent: 'panel',
    tabs: [
      { id: 'first', label: 'First' },
      { id: 'second', label: 'Second' },
    ],
  },
  { id: 'first-text', type: 'text', parent: 'tabs', tab: 'first', text: 'First view' },
  { id: 'second-text', type: 'text', parent: 'tabs', tab: 'second', text: 'Second view' },
];
const message = {
  clientId: 'unified-ui',
  role: 'assistant',
  rawText: 'The answer stays the primary content.',
  summary: 'An observation that should not duplicate the answer.',
  toolCalls: [
    {
      id: 'ui',
      name: 'render_intelligent_ui',
      status: 'completed',
      textOffset: 0,
      input: { version: 1, nodes },
    },
  ],
  turnRuntime: {
    version: 1,
    turnId: 'unified-ui',
    seq: 1,
    lifecycle: 'done',
    generation: 'done',
    uiSurfaces: [],
    activities: [
      {
        id: 'public',
        kind: 'reasoning_summary',
        text: 'Checked the assumptions.',
        phase: 'done',
        startedAt: 100,
        endedAt: 12100,
      },
    ],
  },
};

test('public summaries and tool logs share one in-turn disclosure; results stay visible', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { messages: [message] });
  const activity = page.locator(TURN.surface);
  const toggle = activity.locator(TURN.toggle);
  await expect(activity).toHaveCount(1);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.intui')).toBeVisible();
  await expect(toolRow(page, 'ui')).toBeHidden();
  const widths = await page
    .locator('.intui')
    .evaluate((node) => ({ ui: node.clientWidth, host: node.parentElement.clientWidth }));
  expect(widths.ui).toBeGreaterThan(widths.host * 0.9);
  await expect(page.locator('.tool-run-prose')).toContainText(message.rawText);
  await expect(page.locator('.msg-body')).not.toContainText(message.summary);
  await toggle.click();
  const panel = page.locator(TURN.thoughtsPanel);
  await expect(panel.getByText('Checked the assumptions.')).toBeVisible();
  await expect(toolRow(page, 'ui')).toBeVisible();
  /* Tool activity uses a quieter type step than prose inside Thoughts. */
  const proseSize = await page
    .locator('.tool-run-prose p')
    .first()
    .evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const type = await toolRow(page, 'ui')
    .locator(TURN.stepTitle)
    .evaluate((node) => ({
      size: parseFloat(getComputedStyle(node).fontSize),
      line: parseFloat(getComputedStyle(node).lineHeight),
    }));
  expect(type.size).toBeLessThanOrEqual(proseSize);
  expect(type.line).toBeGreaterThanOrEqual(type.size);
  await toggle.click();
  await expect(page.locator('.intui')).toBeVisible();
  await expect(page.locator(TURN.thoughtsPanel)).toBeHidden();
  await page.screenshot({ path: 'test-results/unified-turn-desktop.png' });
});

for (const mobile of [false, true]) {
  test(`${mobile ? 'mobile' : 'desktop'} toolbar keeps secondary actions in a keyboard accessible overflow`, async ({
    page,
  }) => {
    await prepareChatWorkbench(page, {
      messages: [message],
      viewport: mobile ? WORKBENCH_VIEWPORTS.mobile : WORKBENCH_VIEWPORTS.desktop,
    });
    const toolbar = page.locator('.msg-toolbar[data-role="assistant"]');
    for (const name of ['Copy', 'Read aloud', 'Helpful', 'Not helpful', 'Regenerate response']) {
      await expect(toolbar.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await expect(toolbar.getByRole('button', { name: 'Share conversation' })).toHaveCount(0);
    const more = toolbar.getByRole('button', { name: 'More actions', exact: true });
    await more.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Share conversation',
      'Branch from here',
      'Re-explain from a different angle',
    ]);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
    await more.click();
    // The overflow menu opens toward the free space, and on a bottom-anchored
    // transcript that is over the tail of the message it belongs to. Dismiss
    // with a press outside the menu: the composer editor.
    const editor = page.locator('#composerRoot .rich-composer-editor');
    await editor.click();
    await expect(menu).toBeHidden();
    await expect(editor).toBeFocused();
    if (mobile) await page.screenshot({ path: 'test-results/unified-turn-mobile.png' });
  });
}

test('inline results preserve node identity, edited values and tabs', async ({ page }) => {
  await prepareChatWorkbench(page, { messages: [message] });
  const shell = page.locator('.intui-surface-shell');
  const count = page.locator('[data-intui-id="count"]');
  await page.getByRole('button', { name: 'Add one', exact: true }).click();
  await expect(count).toContainText('3');
  await expect(shell).toHaveAttribute('data-display-mode', 'inline');
  /* Views are switchable where the result sits: no separate expanded state. */
  const secondTab = page.getByRole('tab', { name: 'Second', exact: true });
  await expect(secondTab).toHaveCount(1);
  await expect(page.getByText('First view', { exact: true })).toBeVisible();
  await count.evaluate((node) => {
    window.__originalMetricNode = node;
  });
  await secondTab.click();
  await expect(secondTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Second view', { exact: true })).toBeVisible();
  await expect(page.getByText('First view', { exact: true })).toHaveCount(0);
  expect(await count.evaluate((node) => node === window.__originalMetricNode)).toBe(true);
  await expect(count).toContainText('3');
  await page.screenshot({ path: 'test-results/intelligent-ui-inline-tabs.png' });
});

test('a live tool names its action and spins once beside the public summary', async ({ page }) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    const ctl = await window.addStreamingMessage({ userPrompt: 'Check assumptions.' });
    window.__unifiedController = ctl;
    ctl.recordTurnActivity({
      type: 'public_reasoning_summary',
      text: 'Compared the official specifications.',
    });
    ctl.recordToolUse({
      id: 'search',
      name: 'web_search',
      input: { query: 'official specifications' },
    });
  });
  const activity = page.locator(TURN.surface);
  await expect(activity).toHaveCount(1);
  await expect(activity.locator('.turn-activity-dot')).toHaveCount(0);
  await expect(activity.locator(TURN.indicator)).toHaveCount(1);
  const panel = await openActivity(page);
  const row = toolRow(page, 'search');
  const label = row.locator(TURN.stepTitle);
  await expect(label).toContainText('official specifications');
  const spinner = row.locator(TURN.spinner);
  await expect(spinner).toHaveCount(1);
  const markBox = await spinner.boundingBox();
  const labelBox = await label.boundingBox();
  expect(markBox.x + markBox.width).toBeLessThanOrEqual(labelBox.x);
  await expect(panel.getByText('Compared the official specifications.').first()).toBeVisible();
  const pose = () =>
    spinner.evaluate((node) => {
      const computed = getComputedStyle(node).transform;
      return computed && computed !== 'none' ? computed : node.style.transform;
    });
  const firstPose = await pose();
  await expect.poll(pose, { timeout: 5_000 }).not.toBe(firstPose);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  /* Reduced motion freezes the arc in place instead of stopping mid-turn. */
  await page.waitForTimeout(300);
  const stillPose = await pose();
  await page.waitForTimeout(400);
  expect(await pose()).toBe(stillPose);
  expect(await label.evaluate((node) => getComputedStyle(node).animationName)).toBe('none');
  await page.evaluate(() => {
    const ctl = window.__unifiedController;
    ctl.recordToolResult({
      id: 'search',
      name: 'web_search',
      ok: true,
      status: 'completed',
      output: 'Checked.',
    });
    ctl.append('The answer.');
    ctl.finish();
  });
  await expect(row.locator(TURN.spinner)).toHaveCount(0);
  await expect(activity.locator(TURN.toggle)).toHaveAttribute('aria-expanded', 'true');
});

test('live activity keeps tool rows folded until requested', async ({ page }) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    const ctl = await window.addStreamingMessage({ userPrompt: 'Check sources.' });
    for (const id of ['first', 'second', 'third']) {
      ctl.recordToolUse({ id, name: 'web_search', input: { query: id } });
      if (id !== 'third') {
        ctl.recordToolResult({
          id,
          name: 'web_search',
          ok: true,
          status: 'completed',
          output: 'Checked.',
        });
      }
    }
    window.__unifiedController = ctl;
  });
  const burst = page.locator('[data-testid="turn-activity-toggle"]');
  await expect(burst).toHaveAttribute('aria-expanded', 'false');
  await expect(toolRow(page, 'third')).toBeHidden();
  await burst.click();
  await expect(toolRow(page, 'third')).toBeVisible();
  await expect(toolRow(page, 'third').locator(TURN.spinner)).toHaveCount(1);
  await burst.click();
  await page.evaluate(() => {
    const ctl = window.__unifiedController;
    ctl.recordToolResult({
      id: 'third',
      name: 'web_search',
      ok: true,
      status: 'completed',
      output: 'Checked.',
    });
    ctl.append('The answer.');
    ctl.finish();
  });
  await expect(page.locator('.tool-activity-burst-caption')).toHaveCount(0);
  await expect(page.locator('[data-testid="turn-activity-toggle"]')).toBeVisible();
});

test('collapsed search header stays free of site-mark pills and shows domain chips in detail', async ({
  page,
}) => {
  await prepareChatWorkbench(page, {
    messages: [
      {
        clientId: 'search-favicons',
        role: 'assistant',
        rawText: 'Search complete.',
        toolCalls: [
          {
            id: 'search-favicons-call',
            name: 'web_search',
            textOffset: 0,
            status: 'completed',
            input: { query: 'sources' },
            results: [
              { title: 'A', url: 'https://docs.openai.com/a' },
              { title: 'A again', url: 'https://platform.openai.com/b' },
              { title: 'B', url: 'https://github.com/b' },
              { title: 'C', url: 'https://vercel.com/c' },
            ],
          },
        ],
      },
    ],
  });
  const toggle = page.getByTestId('turn-activity-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle.getByTestId('tool-site-mark')).toHaveCount(0);
  await expect(toolRow(page, 'search-favicons-call')).toBeHidden();
  await toggle.click();
  const row = toolRow(page, 'search-favicons-call');
  await expect(row).toBeVisible();
  await expect(row.locator('.activity-source-row')).toHaveCount(0);
  await expect(row.locator('.tool-run-trigger')).toHaveAttribute('aria-expanded', 'false');
  await row.locator('.tool-run-trigger').click();
  const sources = page.locator(TURN.thoughtsPanel).getByTestId('tool-sources');
  await expect(sources.getByTestId('tool-source-host')).toHaveText([
    'docs.openai.com',
    'platform.openai.com',
    'github.com',
    'vercel.com',
  ]);
  await expect(sources.getByTestId('tool-source-title')).toHaveCount(0);
  await toggle.click();
  await expect(row).toBeHidden();
});

test('phone markdown keeps headings, lists and a wide table inside one reading column', async ({
  page,
}) => {
  const text = [
    '## 波动方程的边界条件',
    '',
    '把位移和斜率分开看。固定端不能动，自由端不受横向力。',
    '',
    '### 两种情况',
    '',
    '1. 固定端：位移为零。',
    '2. 自由端：斜率为零。',
    '',
    '> 先从物理条件判断，再写方程。',
    '',
    '| 参数 | 定义 | 固定端 | 自由端 | 公式 | 条件 | 说明 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| 示例 | 振幅 | 位移 | 斜率 | 很长的参数 VeryLongUnbrokenMetricIdentifier | 小振幅 | 第一阶 |',
  ].join('\n');
  await prepareChatWorkbench(page, {
    viewport: { width: 320, height: 740 },
    messages: [{ role: 'assistant', clientId: 'phone-format', rawText: text, text }],
  });
  const prose = page.locator('.tool-run-prose');
  await expect(prose.locator('h2')).toHaveText('波动方程的边界条件');
  await expect(prose.locator('ol li')).toHaveCount(2);
  await expect(prose.locator('blockquote')).toBeAttached();
  const wrap = prose.locator('.ds-table-wrap');
  await expect(wrap).toHaveCount(1);
  const geometry = await wrap.evaluate((table) => ({
    tableScrolls: table.scrollWidth > table.clientWidth,
    bodyFits: document.documentElement.scrollWidth <= innerWidth,
    scroller: getComputedStyle(table).overflowX,
  }));
  expect(geometry).toEqual({ tableScrolls: true, bodyFits: true, scroller: 'auto' });
});
