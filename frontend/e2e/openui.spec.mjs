import { readFileSync } from 'node:fs';
import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';

const PROGRAM = `root = Col([Card([Title("Study planner", "lg"), Caption("Adjust your daily practice and see the weekly total."), hours, result, reset]), chart, flash, form])
$hours = 2
hours = Slider($hours, 1, 8, 1, "Hours per day")
result = Title("Weekly hours: " + ($hours * 7), "2xl")
reset = Button("Reset hours", @Reset($hours), "outline")
chart = Chart("bar", [{day:"Mon",hours:2},{day:"Tue",hours:3},{day:"Wed",hours:4}], "day", ["hours"])
flash = Flashcard("What is active recall?", "Retrieving an answer from memory.", "Study card")
$subject = "Geometry"
form = Form([Input($subject, "Subject"), Button("Make a plan", @ToAssistant("Create a study plan"))])`;

function message(source, id = 'openui-history') {
  return {
    clientId: id,
    role: 'assistant',
    type: 'assistant',
    rawText: `Here is your interactive planner.\n\n\`\`\`openui\n${source}\n\`\`\`\nContinue with the practice.`,
    html: '<p>Here is your interactive planner.</p>',
  };
}

test('OpenUI exploration controls update a comparison locally and retain inputs through disclosure', async ({
  page,
}) => {
  const program = `root = Col([Title("Study pace"), comparison, balance, precision, details])
$actual = 2.5
$adjustment = 0
comparison = ComparisonBars([{label:"Actual",value:$actual},{label:"Target",value:6}],"h",8)
balance = Meter("Difference", $actual - 6, 6, -6, "h")
precision = Slider($adjustment, 0, 0.01, 0.001, "Fine adjustment", " s")
details = Disclosure("Edit exact hours", [NumberField($actual, "Study hours", 0, 8, 0.25), Text("With adjustment: " + ($actual + $adjustment))])`;
  await prepareChatWorkbench(page, {
    messages: [message(program)],
    viewport: WORKBENCH_VIEWPORTS.mobile,
  });
  const ui = page.locator('.intui-openui');
  const toggle = ui.getByRole('button', { name: 'Edit exact hours' });
  const input = ui.getByRole('spinbutton', { name: 'Study hours' });
  const actual = ui.getByRole('meter', { name: 'Actual' });
  const target = ui.getByRole('meter', { name: 'Target' });
  const balance = ui.getByRole('meter', { name: 'Difference' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toHaveCount(0);
  await expect(actual).toHaveAttribute('aria-valuemax', '8');
  await expect(target).toHaveAttribute('aria-valuemax', '8');
  await expect(balance).toHaveAttribute('aria-valuemin', '-6');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await input.fill('4.25');
  await expect(actual).toHaveAttribute('aria-valuetext', '4.25 h');
  await expect(balance).toHaveAttribute('aria-valuetext', '-1.75 h (-6–6 h)');
  await input.fill('9');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(actual).toHaveAttribute('aria-valuenow', '4.25');
  await input.press('Tab');
  await expect(input).toHaveValue('4.25');
  const slider = ui.getByRole('slider', { name: 'Fine adjustment' });
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '0.001 s');
  await toggle.click();
  await expect(input).toBeHidden();
  await toggle.click();
  await expect(input).toHaveValue('4.25');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await ui.screenshot({ path: 'test-results/openui-exploration.png' });
});

test('OpenUI playback drives local values and switched views preserve their state', async ({
  page,
}) => {
  const program = `root = Col([player, live, views])
$step = 0
player = StepPlayer($step, ["Initial amount", "Double the amount", "Double again"], "Doubling", 450)
live = Metric("Amount", [2,4,8][$step])
views = ViewSwitcher("Results", [{id:"notes",label:"Explanation",children:[note]},{id:"table",label:"Measurements",children:[data]}])
note = Flashcard("How does the amount grow?", "It doubles at each step.", "Review")
data = Table([{key:"name",label:"Stage"},{key:"result",label:"Result"}], [{name:"First",result:12},{name:"Second",result:2},{name:"Unmeasured"}], "Observed values", true)`;
  await prepareChatWorkbench(page, {
    messages: [message(program)],
    viewport: WORKBENCH_VIEWPORTS.mobile,
  });
  const ui = page.locator('.intui-openui');
  const player = ui.getByRole('region', { name: 'Doubling' });
  const position = player.getByRole('slider', { name: 'Step position' });
  await expect(player.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await position.press('ArrowRight');
  await expect(position).toHaveAttribute('aria-valuetext', '2 / 3 · Double the amount');
  await expect(ui.locator('[data-iui-result]').getByText('4', { exact: true })).toBeVisible();
  await player.getByRole('button', { name: 'Play' }).click();
  const replay = player.getByRole('button', { name: 'Replay' });
  await expect(replay).toBeVisible();
  await expect(ui.locator('[data-iui-result]').getByText('8', { exact: true })).toBeVisible();
  await replay.click();
  await expect(position).toHaveValue('0');
  await position.press('End');
  await expect(player.getByRole('button', { name: 'Next' })).toBeDisabled();
  await expect(replay).toBeVisible();

  const tablist = ui.getByRole('tablist', { name: 'Results' });
  const explanation = tablist.getByRole('tab', { name: 'Explanation' });
  const measurements = tablist.getByRole('tab', { name: 'Measurements' });
  await expect(explanation).toHaveAttribute('aria-selected', 'true');
  await expect(ui.getByRole('tabpanel', { name: 'Explanation' })).toBeVisible();
  const flash = ui.getByRole('button', { name: 'Review' });
  await flash.click();
  await expect(flash).toHaveAccessibleDescription('It doubles at each step.');
  await expect(ui.getByRole('table')).toHaveCount(0);
  await explanation.press('ArrowRight');
  await expect(measurements).toBeFocused();
  await expect(explanation).toHaveAttribute('aria-selected', 'true');
  await measurements.press('Enter');
  await expect(measurements).toHaveAttribute('aria-selected', 'true');
  await expect(ui.getByRole('tabpanel', { name: 'Measurements' })).toBeVisible();
  const table = ui.getByRole('table', { name: 'Observed values' });
  const sort = table.getByRole('button', { name: 'Result' });
  const cells = table.locator('tbody tr td:first-child');
  await sort.click();
  await expect(cells).toHaveText(['Second', 'First', 'Unmeasured']);
  await expect(table.getByRole('columnheader', { name: 'Result' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await sort.click();
  await expect(cells).toHaveText(['First', 'Second', 'Unmeasured']);
  await explanation.click();
  await expect(flash).toHaveAttribute('aria-pressed', 'true');
  await measurements.click();
  await expect(table.getByRole('columnheader', { name: 'Result' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  const spaceBelowTabs = await table.evaluate((element) => {
    const tabList = element.closest('.iui-view-switcher').querySelector('[role="tablist"]');
    return element.getBoundingClientRect().top - tabList.getBoundingClientRect().bottom;
  });
  expect(spaceBelowTabs).toBeGreaterThanOrEqual(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await ui.screenshot({ path: 'test-results/openui-step-playback.png' });
});

for (const mode of ['light', 'dark', 'mobile']) {
  test(`OpenUI history renders working controls, charts and flashcards (${mode})`, async ({
    page,
  }) => {
    const theme = mode === 'dark' ? 'dark' : 'light';
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((theme) => localStorage.setItem('socrates-theme', theme), theme);
    await prepareChatWorkbench(page, {
      messages: [message(PROGRAM)],
      viewport: mode === 'mobile' ? WORKBENCH_VIEWPORTS.mobile : WORKBENCH_VIEWPORTS.desktop,
    });
    await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
    const ui = page.locator('.intui-openui');
    await expect(ui).toBeVisible();
    await expect(ui.getByRole('heading', { name: 'Weekly hours: 14' })).toBeVisible();
    const slider = ui.getByRole('slider', { name: 'Hours per day' });
    await slider.focus();
    await slider.press('ArrowRight');
    await expect(ui.getByRole('heading', { name: 'Weekly hours: 21' })).toBeVisible();
    await ui.getByRole('button', { name: 'Reset hours' }).click();
    await expect(ui.getByRole('heading', { name: 'Weekly hours: 14' })).toBeVisible();
    await expect(ui.getByRole('img', { name: 'bar chart of hours by day' })).toBeVisible();
    await ui.getByRole('button', { name: 'Study card' }).click();
    await expect(ui).toContainText('Retrieving an answer from memory.');
    await expect(page.locator('#msgList')).toContainText('Continue with the practice.');
    await expect(ui.locator('p[role="status"]')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `test-results/openui-${encodeURIComponent(mode)}.png`,
      fullPage: true,
    });
    await page.evaluate(() => {
      window.__openuiRequests = [];
      document.addEventListener('tool-retry', (event) =>
        window.__openuiRequests.push(event.detail),
      );
    });
    await ui.getByRole('textbox', { name: 'Subject' }).fill('Algebra');
    await ui.getByRole('button', { name: 'Make a plan' }).click();
    await expect.poll(() => page.evaluate(() => window.__openuiRequests.length)).toBe(1);
    const request = await page.evaluate(() => window.__openuiRequests[0].prompt);
    expect(request).toContain('Create a study plan');
    expect(request).toContain('Algebra');
  });
}

test('OpenUI streams incrementally and preserves local state through the final fence', async ({
  page,
}) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    window.__openuiTurn = await window.addStreamingMessage({
      userPrompt: 'Build an interactive study planner.',
    });
    window.__openuiTurn.append(
      'Your planner:\n\n```openui\nroot = Col([hours, result, note])\n$hours = 2\nhours = Slider($hours, 1, 8, 1, "Hours per day")\nresult = Text("Weekly hours: " + ($hours * 7))\n',
    );
  });
  const ui = page.locator('.intui-openui');
  await expect(ui).toContainText('Weekly hours: 14');
  const slider = ui.getByRole('slider', { name: 'Hours per day' });
  await slider.focus();
  await slider.press('ArrowRight');
  await expect(ui).toContainText('Weekly hours: 21');
  await page.evaluate(() => {
    window.__openuiTurn.append(
      'note = Caption("A little practice every day.")\n```\nThe planner is ready.',
    );
    window.__openuiTurn.finish();
  });
  await expect(ui).toHaveAttribute('data-openui-streaming', 'false');
  await expect(ui).toContainText('A little practice every day.');
  await expect(ui).toContainText('Weekly hours: 21');
  await expect(page.locator('#msgList .msg.assistant').last()).toContainText(
    'The planner is ready.',
  );
});

test('the native UI tool renders OpenUI, applies source patches and restores from persisted tool arguments', async ({
  page,
}) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async (program) => {
    const ctl = await window.addStreamingMessage({ userPrompt: 'Build my planner.' });
    window.__nativeOpenUi = ctl;
    let seq = 0;
    window.__nativeUiEvent = (payload) =>
      ctl.recordTurnEvent({
        version: 1,
        turnId: 'openui-native',
        seq: ++seq,
        at: Date.now(),
        ...payload,
      });
    const node = { id: 'planner', type: 'openui', source: program };
    window.__nativeUiEvent({
      type: 'ui.begin',
      surfaceId: 'openui-tool',
      toolCallId: 'openui-tool',
      textOffset: 0,
    });
    window.__nativeUiEvent({ type: 'ui.commit', surfaceId: 'openui-tool', nodes: [node] });
    ctl.recordToolUse({
      id: 'openui-tool',
      name: 'render_intelligent_ui',
      input: { version: 1, nodes: [node] },
    });
    ctl.recordToolResult({
      id: 'openui-tool',
      name: 'render_intelligent_ui',
      ok: true,
      status: 'completed',
      output: 'Rendered 1 UI nodes',
    });
    ctl.append('Your planner is ready.');
  }, PROGRAM);
  const ui = page.locator('.intui-openui');
  await expect(ui).toContainText('Weekly hours: 14');
  await ui.getByRole('slider', { name: 'Hours per day' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(ui).toContainText('Weekly hours: 21');
  await page.evaluate((source) => {
    window.__nativeUiEvent({
      type: 'ui.edit',
      surfaceId: 'openui-tool',
      baseRevision: 0,
      operations: [
        {
          op: 'patch',
          nodeId: 'planner',
          props: { source: source.replace('Study planner', 'Updated planner') },
        },
      ],
    });
    window.__nativeOpenUi.finish();
  }, PROGRAM);
  await expect(ui).toContainText('Updated planner');
  await expect(ui).toContainText('Weekly hours: 21');
  const saved = await page.evaluate(() =>
    JSON.parse(JSON.stringify(window.__socratesTestState.session().messages)),
  );
  await prepareChatWorkbench(page, { messages: saved });
  await expect(page.locator('.intui-openui')).toContainText('Weekly hours: 14');
  await expect(
    page.locator('.tool-inline-attachments[data-tool-anchor="openui-tool"] .intui-openui'),
  ).toHaveCount(1);
});

test('unsafe media, unknown components and malformed programs stay isolated from prose', async ({
  page,
}) => {
  await prepareChatWorkbench(page, {
    messages: [
      message(
        'root = Col([Text("Safe text"), Image("javascript:alert(1)", "Unsafe image"), Link("Unsafe link", "javascript:alert(1)"), HtmlView("<script>bad()</script>")])',
      ),
      message('this is not a program', 'invalid-openui'),
    ],
  });
  await expect(page.locator('.intui-openui')).toHaveCount(2);
  await expect(page.locator('.intui-openui').last().locator('p[role="status"]')).toContainText(
    'could not be displayed',
  );
  await expect(page.locator('.intui-openui').first()).toContainText('Safe text');
  await expect(page.locator('.intui-openui img')).toHaveCount(0);
  await expect(page.locator('.intui-openui a')).toHaveCount(0);
  await expect(page.locator('.intui-openui iframe')).toHaveCount(0);
  await expect(page.locator('#msgList')).toContainText('Continue with the practice.');
});

test('the production bundle keeps OpenUI and its library out of the eager graph', () => {
  const report = JSON.parse(
    readFileSync(new URL('../dist/.vite/entry-graph.json', import.meta.url), 'utf8'),
  );
  const eager = new Set(report.chunks.filter((chunk) => chunk.eager).map((chunk) => chunk.file));
  const modules = report.modules.filter(
    (module) => module.id.includes('@openuidev/') || module.id.includes('/openui/'),
  );
  expect(modules.length).toBeGreaterThan(10);
  for (const module of modules) expect(eager.has(module.chunk), module.id).toBe(false);
});

for (const viewport of ['desktop', 'mobile']) {
  test(`calculator performs local arithmetic without sending chat (${viewport})`, async ({
    page,
  }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await prepareChatWorkbench(page, {
      messages: [message('root = Col([Calculator("计算器")])')],
      viewport: WORKBENCH_VIEWPORTS[viewport],
    });
    await expect(page).toHaveTitle(/Socrates/i);
    const calculator = page.getByRole('group', { name: '计算器', exact: true });
    await expect(calculator).toBeVisible();
    await page.evaluate(() => {
      window.__localUiRequests = [];
      document.addEventListener('tool-retry', (event) =>
        window.__localUiRequests.push(event.detail),
      );
    });
    for (const [keys, result] of [
      [['2', '+', '3', '='], '5'],
      [['9', '−', '4', '='], '5'],
      [['6', '×', '7', '='], '42'],
      [['8', '÷', '2', '='], '4'],
      [['0', '.', '1', '+', '0', '.', '2', '='], '0.3'],
      [['8', '÷', '0', '='], 'Error'],
    ]) {
      await calculator.getByRole('button', { name: 'C', exact: true }).click();
      for (const key of keys)
        await calculator.getByRole('button', { name: key, exact: true }).click();
      await expect(calculator.locator('output')).toHaveText(result);
    }
    await calculator.focus();
    await page.keyboard.press('Escape');
    await page.keyboard.type('12+3');
    await page.keyboard.press('Enter');
    await expect(calculator.locator('output')).toHaveText('15');
    expect(await page.evaluate(() => window.__localUiRequests)).toEqual([]);
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `test-results/openui-calculator-${encodeURIComponent(viewport)}.png`,
      fullPage: true,
    });
  });
}

test('OpenUI inputs update the native visualization in place', async ({ page }) => {
  const source =
    'root = Col([Slider($n, 1, 8, 1, "Amount"), Text("Amount: " + $n), Visualization("bar", "Linked visual", {categories:["A"],series:[{name:"Amount",data:[$n]}]}, "Amount controlled by the slider")])\n$n = 2';
  await prepareChatWorkbench(page, { messages: [message(source)] });
  const ui = page.locator('.intui-openui');
  const card = ui.locator('.visualization-card');
  await expect(card).toHaveAttribute('data-visualization-renderer', 'echarts');
  await expect(card.locator('.visualization-data')).toContainText('2');
  await card.evaluate((element) => {
    element.dataset.mountIdentity = 'original';
  });
  const slider = ui.getByRole('slider', { name: 'Amount' });
  await slider.focus();
  await slider.press('ArrowRight');
  await expect(ui).toContainText('Amount: 3');
  await expect(card.locator('.visualization-data')).toContainText('3');
  await expect(card).toHaveAttribute('data-mount-identity', 'original');
  await expect
    .poll(() =>
      card
        .locator('.visualization-stage')
        .evaluate((stage) => window.echarts.getInstanceByDom(stage).getOption().series[0].data[0]),
    )
    .toBe(3);
  await expect(ui.locator('p[role="status"]')).toHaveCount(0);
  await expect
    .poll(() =>
      card
        .locator('.visualization-stage')
        .evaluate((stage) => window.echarts.getInstanceByDom(stage).getZr().animation.isFinished()),
    )
    .toBe(true);
  await page.screenshot({ path: 'test-results/openui-linked-visual.png', fullPage: true });
});

test('the SDK rail keeps the OpenUI thumb on the active value', async ({ page }) => {
  await prepareChatWorkbench(page, {
    messages: [
      message('root = Col([Slider($n, 1, 8, 1, "Amount"), Text("Amount: " + $n)])\n$n = 2'),
    ],
  });
  const ui = page.locator('.intui-openui');
  const track = ui.locator('[data-iui-slider-track]');
  const knob = ui.getByRole('slider', { name: 'Amount' });
  await expect(knob).toHaveAttribute('aria-valuenow', '2');
  const rail = await track.boundingBox();
  const offset = async () => {
    const box = await knob.boundingBox();
    return (box.x - rail.x) / (rail.width - box.width);
  };
  expect(await offset()).toBeCloseTo(1 / 7, 2);

  await page.mouse.click(rail.x + rail.width * 0.75, rail.y + rail.height / 2);
  await expect(ui.getByText('Amount: 6', { exact: true })).toBeVisible();
  await expect.poll(offset).toBeCloseTo(5 / 7, 2);
  await expect(ui.locator('.iui-slider').getByRole('textbox')).toHaveCount(0);
  await knob.press('ArrowRight');
  await expect(knob).toHaveAttribute('aria-valuenow', '7');
  await expect(knob).toBeFocused();
  await expect(knob).not.toHaveCSS('box-shadow', 'none');
});

test('the SDK rail keeps signed values and scientific step precision', async ({ page }) => {
  const source =
    'root = Col([Slider($i,-0.00000002,0.00000002,0.00000001,"Current"," A"), Text("Current: " + $i)])\n$i = -0.00000001';
  await prepareChatWorkbench(page, { messages: [message(source)] });
  const slider = page.locator('.intui-openui').getByRole('slider', { name: 'Current' });
  await expect(slider).toHaveAttribute('aria-valuetext', '-0.00000001 A');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '0 A');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', '-0.00000001 A');
});

test.describe('OpenUI SDK date picker', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('localizes the calendar and keeps an ISO day selected on mobile', async ({ page }) => {
    const source =
      'root = Col([DatePicker($day,"练习日期","2026-12-10","2027-01-20"), Text("日期: " + $day)])\n$day = "2026-12-12"';
    await prepareChatWorkbench(page, {
      lang: 'zh',
      messages: [message(source)],
      viewport: WORKBENCH_VIEWPORTS.mobile,
    });
    const ui = page.locator('.intui-openui');
    const trigger = ui.getByRole('button', { name: '练习日期', exact: true });
    await expect(trigger).toContainText('2026-12-12');
    await trigger.press('Space');

    const calendar = page.getByRole('dialog', { name: '选择日期' });
    await expect(calendar.getByRole('button', { name: '上一月' })).toBeDisabled();
    await expect(calendar.getByRole('button', { name: '2026年12月12日' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(calendar.getByText('三', { exact: true })).toBeVisible();
    await calendar.getByRole('button', { name: '下一月' }).press('Enter');
    const end = calendar.getByRole('button', { name: '2027年1月20日' });
    await expect(end).toBeEnabled();
    await expect(calendar.getByRole('button', { name: '2027年1月21日' })).toBeDisabled();
    await end.press('Enter');

    await expect(ui.getByText('日期: 2027-01-20', { exact: true })).toBeVisible();
    await expect(trigger).toBeFocused();
    await trigger.press('Space');
    await expect(calendar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(calendar).not.toBeVisible();
    await expect(trigger).toBeFocused();
  });

  test('accepts one-day bounds and exposes an English clear action', async ({ page }) => {
    const source =
      'root = Col([DatePicker($day,"Practice day","2026-12-12","2026-12-12"), Text("Date: " + $day)])\n$day = "2026-12-12"';
    await prepareChatWorkbench(page, { messages: [message(source)] });
    const ui = page.locator('.intui-openui');
    const trigger = ui.getByRole('button', { name: 'Practice day', exact: true });
    await trigger.click();
    const calendar = page.getByRole('dialog', { name: 'Choose date' });
    await expect(calendar.getByRole('button', { name: 'December 12, 2026' })).toBeEnabled();
    await expect(calendar.getByRole('button', { name: 'December 13, 2026' })).toBeDisabled();
    await calendar.getByRole('button', { name: 'December 12, 2026' }).click();
    await expect(trigger).toBeFocused();
    await ui.getByRole('button', { name: 'Clear date' }).click();
    await expect(trigger).toContainText('Choose a date');
    await expect(trigger).toBeFocused();
  });
});

test('buttons without actions cannot accidentally send chat and offer explicit repair', async ({
  page,
}) => {
  await prepareChatWorkbench(page, {
    messages: [message('root = Col([Title("Incomplete calculator"), Button("=")])')],
  });
  const ui = page.locator('.intui-openui');
  await expect(ui.getByRole('button', { name: '=', exact: true })).toBeDisabled();
  await expect(ui.locator('p[role="status"]')).toBeVisible();
  await page.evaluate(() => {
    window.__repairRequests = [];
    document.addEventListener('tool-retry', (event) => window.__repairRequests.push(event.detail));
  });
  await ui.getByRole('button', { name: 'Fix with AI' }).click();
  await expect.poll(() => page.evaluate(() => window.__repairRequests.length)).toBe(1);
  expect(await page.evaluate(() => window.__repairRequests[0].prompt)).toContain(
    'Button requires an explicit action',
  );
});

for (const viewport of ['desktop', 'mobile']) {
  test(`OpenUI card titles retain readable width without nested card frames (${viewport})`, async ({
    page,
  }) => {
    const source =
      'root = Col([Grid([Card([Title("学习计划","lg"),Text("每日练习")]),Card([Title("复习安排","lg"),Text("温故知新")]),Card([Title("学习成果","lg"),Text("记录进步")])],3),Row([Title("课程说明","lg"),Text("通过每日练习和及时复习逐步掌握知识，调整学习节奏并记录自己的进步。")])])';
    await prepareChatWorkbench(page, {
      messages: [message(source)],
      viewport: WORKBENCH_VIEWPORTS[viewport],
    });
    const ui = page.locator('.intui-openui');
    await expect(ui.locator('.iui-card')).toHaveCount(3);
    for (const title of await ui.getByRole('heading').all()) {
      const geometry = await title.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          height: el.getBoundingClientRect().height,
          lineHeight: parseFloat(style.lineHeight),
          paddingRight: parseFloat(style.paddingRight),
        };
      });
      expect(geometry.height).toBeLessThanOrEqual(geometry.lineHeight + 1);
      expect(geometry.paddingRight).toBe(0);
    }
    await expect(ui.locator('.iui-card').first()).toHaveCSS('border-top-width', '0px');
    // A prose-fenced program has no supplied surface title. The shell
    // intentionally omits its header instead of reserving an empty one.
    await expect(page.locator('.intui-surface-header')).toHaveCount(0);
    const document = await ui.locator('.iui-card').first().locator('..').boundingBox();
    const firstCard = await ui.locator('.iui-card').first().boundingBox();
    expect(firstCard.y).toBeGreaterThanOrEqual(document.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `test-results/openui-card-layout-${encodeURIComponent(viewport)}.png`,
      fullPage: true,
    });
  });
}

test('correcting an initially invalid input clears diagnostics and never displays a fabricated result', async ({
  page,
}) => {
  const source = 'root = Col([Input($n,"N","number"),Text("Result: " + (10 / $n))])\n$n = 0';
  await prepareChatWorkbench(page, { messages: [message(source)] });
  const ui = page.locator('.intui-openui');
  await expect(ui.locator('.iui-program')).toHaveAttribute('data-invalid-result', 'true');
  await expect(ui.getByText('Result: 0', { exact: true })).toBeHidden();
  await expect(ui.locator('p[role="status"]')).toBeVisible();
  await ui.getByRole('textbox', { name: 'N', exact: true }).fill('2');
  await expect(ui.getByText('Result: 5', { exact: true })).toBeVisible();
  await expect(ui.locator('p[role="status"]')).toHaveCount(0);
  await expect(ui.getByRole('button', { name: 'Fix with AI' })).toHaveCount(0);
  await ui.getByRole('textbox', { name: 'N', exact: true }).fill('0');
  await expect(ui.locator('.iui-program')).toHaveAttribute('data-invalid-result', 'true');
  await expect(ui.locator('.iui-text')).toBeHidden();
});

const AVERAGES =
  'Visualization("bar", "Midterm averages", {"categories":["Class A","Class B","Class C"],"series":[{"name":"Average","data":[82,76,88]}]}, "Average score by class")';

for (const viewport of ['desktop', 'mobile']) {
  test(`a streamed chart keeps its card footprint from the first token to the drawn card (${viewport})`, async ({
    page,
  }) => {
    await prepareChatWorkbench(page, { viewport: WORKBENCH_VIEWPORTS[viewport] });
    await page.evaluate(async (chart) => {
      window.__openuiTurn = await window.addStreamingMessage({ userPrompt: 'Chart the averages.' });
      window.__openuiTurn.append(
        `Scores:\n\n\`\`\`openui\nroot = Col([title, chart])\ntitle = Title("Midterm review", "lg")\nchart = ${chart}\n`,
      );
    }, AVERAGES);
    const viz = page.locator('.intui-openui [data-openui-visualization]').last();
    await expect(viz.locator('.viz-state-skeleton')).toBeVisible();
    const box = () =>
      viz.evaluate((el) => {
        const shown = [...el.querySelectorAll('h3')].find((h) => h.getClientRects().length);
        const rect = el.getBoundingClientRect();
        return {
          height: Math.round(rect.height),
          titleLeft: Math.round(shown.getBoundingClientRect().left - rect.left),
        };
      });
    const streaming = await box();
    /* Sample every frame across the end of the stream and the renderer load:
       the block must never collapse while the engine card replaces the skeleton. */
    await page.evaluate(() => {
      const el = document.querySelectorAll('.intui-openui [data-openui-visualization]');
      const target = el[el.length - 1];
      window.__vizHeights = [];
      const tick = () => {
        window.__vizHeights.push(Math.round(target.getBoundingClientRect().height));
        window.__vizRaf = requestAnimationFrame(tick);
      };
      tick();
      window.__openuiTurn.append('```\nDone.');
      window.__openuiTurn.finish();
    });
    await expect(viz).toHaveAttribute('data-viz-phase', 'ready');
    await expect(viz.locator('.visualization-card')).toBeVisible();
    await expect(viz.locator('.viz-state-skeleton')).toHaveCount(0);
    const drawn = await box();
    const heights = await page.evaluate(() => {
      cancelAnimationFrame(window.__vizRaf);
      return window.__vizHeights;
    });
    expect(drawn.height).toBe(streaming.height);
    expect(Math.min(...heights)).toBe(streaming.height);
    /* The chart title shares the answer's left edge in both states. */
    expect(streaming.titleLeft).toBe(0);
    expect(drawn.titleLeft).toBe(0);
  });
}

test('a small heatmap is drawn as SVG, not as a canvas bitmap', async ({ page }) => {
  const heat =
    'Visualization("heatmap", "Practice by slot", {"xCategories":["Mon","Tue","Wed"],"yCategories":["AM","PM"],"values":[[1,3,2],[4,2,5]]}, "Practice sessions per slot")';
  await prepareChatWorkbench(page, {
    messages: [message(`root = Col([heat])\nheat = ${heat}`, 'openui-heatmap')],
  });
  const card = page.locator('.intui-openui .visualization-card').first();
  await expect(card).toHaveAttribute('data-visualization-renderer', 'echarts');
  await expect(card.locator('.visualization-stage svg').first()).toBeVisible();
  await expect(card.locator('canvas')).toHaveCount(0);
});

test('an OpenUI chart waits for complete rows before drawing, inside a stable frame', async ({
  page,
}) => {
  await prepareChatWorkbench(page);
  await page.evaluate(async () => {
    window.__openuiTurn = await window.addStreamingMessage({ userPrompt: 'Plot practice hours.' });
    window.__openuiTurn.append(
      'Hours:\n\n```openui\nroot = Col([chart])\nchart = Chart("bar", [{day:"Mon",hours:2},{day:"Tue",hours:3}',
    );
  });
  const figure = page.locator('.intui-openui .iui-chart').last();
  await expect(figure.locator('.iui-chart-pending')).toBeVisible();
  await expect(figure.locator('svg')).toHaveCount(0);
  const pending = await figure.evaluate((el) => Math.round(el.getBoundingClientRect().height));
  await page.evaluate(() => {
    window.__openuiTurn.append(',{day:"Wed",hours:4}], "day", ["hours"])\n```\nDone.');
    window.__openuiTurn.finish();
  });
  await expect(figure.getByRole('img', { name: 'bar chart of hours by day' })).toBeVisible();
  const drawn = await figure.evaluate((el) => Math.round(el.getBoundingClientRect().height));
  expect(drawn).toBe(pending);
});

test('OpenUI checkbox keeps its math, full label target and local form state', async ({ page }) => {
  const source =
    'root = Form([Checkbox($done,"Review $x^2$",true), Text("Done: " + $done), Button("Share", @ToAssistant("Report progress"))])\n$done = false';
  await prepareChatWorkbench(page, {
    messages: [message(source)],
    viewport: WORKBENCH_VIEWPORTS.mobile,
  });
  const sent = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/chat\/stream(?:\?|$)/.test(request.url())) {
      sent.push(request.url());
    }
  });
  const ui = page.locator('.intui-openui');
  const check = ui.getByRole('checkbox', { name: /Review/ });
  const label = ui.locator('.iui-check > label');
  const copy = label.locator(':scope > span');
  await expect(check).toBeVisible();
  const bar = await label.boundingBox();
  expect(bar?.height).toBeGreaterThanOrEqual(44);
  await expect(label.locator('.katex')).toBeVisible();
  await expect(check).not.toBeChecked();
  await expect(ui.getByText('Done: false', { exact: true })).toBeVisible();

  await label.click({ position: { x: bar.width - 6, y: Math.floor(bar.height / 2) } });
  await expect(check).toBeChecked();
  await expect(check).toBeFocused();
  await expect(ui.getByText('Done: true', { exact: true })).toBeVisible();
  await expect(copy).toHaveCSS('text-decoration-line', 'line-through');

  await check.press('Space');
  await expect(check).not.toBeChecked();
  await expect(ui.getByText('Done: false', { exact: true })).toBeVisible();
  await expect(copy).toHaveCSS('text-decoration-line', 'none');
  expect(sent).toEqual([]);
});

test('chart labels and multiple-choice options typeset LaTeX without remounting controls', async ({
  page,
}) => {
  const source =
    'root = Col([Title("$f(x)=x^2$"), Chart("line", [{x:"$x=0$", "$f(x)$":0, "$g(x)$":1},{x:"$x=1$", "$f(x)$":1, "$g(x)$":2}], "x", ["$f(x)$", "$g(x)$"]), RadioGroup($answer, [{value:"a",label:"$x^2$"},{value:"b",label:"$x^3$"}], "$f(x)$"), Text("Selected: " + $answer)])\n$answer = "a"';
  await prepareChatWorkbench(page, { messages: [message(source)] });
  const ui = page.locator('.intui-openui');
  await expect(ui.locator('.iui-chart-legend .katex')).toHaveCount(2);
  await expect(ui.locator('.iui-radio-group .katex')).toHaveCount(3);
  await expect(ui.locator('foreignObject .katex').first()).toBeVisible();
  await expect(ui.locator('.iui-notice')).toHaveCount(0);
  expect(
    await ui
      .locator('.iui-chart-legend .katex-html')
      .first()
      .evaluate((el) => getComputedStyle(el).display),
  ).not.toBe('flex');
  const secondOption = ui.locator('.iui-radio-group').getByRole('radio').nth(1);
  await expect(secondOption).toBeVisible();
  await secondOption.check();
  await expect(secondOption).toBeChecked();
  await expect(ui.getByText('Selected: b', { exact: true })).toBeVisible();
  expect(
    await ui
      .locator('.iui-radio-group .is-selected')
      .evaluate(
        (el) =>
          getComputedStyle(el.querySelector('.katex .mord')).color === getComputedStyle(el).color,
      ),
  ).toBe(true);
  await expect(ui.locator('.iui-notice')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/latex-chart-choices.png' });
});

test('native function graph typesets legend and axes after lazy renderer load', async ({
  page,
}) => {
  const source =
    'root = Visualization("function", "$f(x)=x^2$", {functions:[{expression:"x^2",label:"$f(x)=x^2$",domain:[-2,2]},{expression:"x",label:"$g(x)=x$",domain:[-2,2]}],xLabel:"$x$",yLabel:"$y$"}, "Two curves")';
  await prepareChatWorkbench(page, { messages: [message(source)] });
  const card = page.locator('.visualization-card');
  await expect(card.locator('svg foreignObject .katex').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/latex-native-function.png' });
});

test('wide display equations scroll inside the answer on a phone', async ({ page }) => {
  const formula = Array.from({ length: 35 }, (_, index) => 'x_{' + index + '}').join('+');
  await prepareChatWorkbench(page, {
    viewport: WORKBENCH_VIEWPORTS.mobile,
    messages: [
      {
        clientId: 'wide-equation',
        role: 'assistant',
        type: 'assistant',
        rawText: 'A long equation:\n\n$$' + formula + '$$',
        html: '<p>A long equation:</p>',
      },
    ],
  });
  const equation = page.locator('#msgList .katex-display').first();
  await expect(equation.locator('.katex-html')).toBeVisible();
  await expect
    .poll(() => equation.evaluate((node) => node.scrollWidth > node.clientWidth))
    .toBe(true);
  const geometry = await equation.evaluate((node) => {
    node.scrollLeft = 0;
    const start = node.querySelector('.katex-html').getBoundingClientRect().left;
    const left = node.getBoundingClientRect().left;
    node.scrollLeft = node.scrollWidth;
    return { start, left, scroll: node.scrollLeft };
  });
  expect(geometry.start).toBeGreaterThanOrEqual(geometry.left - 1);
  expect(geometry.scroll).toBeGreaterThan(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'test-results/wide-equation-phone.png' });
});
