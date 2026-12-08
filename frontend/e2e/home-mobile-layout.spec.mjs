import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

test('phone web home uses the two-line composer without a second navigation bar', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => document.fonts.ready);

  const home = page.locator('#topicSetup');
  const greeting = home.getByRole('heading', { level: 1 });
  const frame = home.locator('[data-composer-frame]');
  const editor = frame.locator('.rich-composer-editor');
  const tools = frame.locator('#composerToolsBtn');
  const effort = frame.locator('#effortTrigger');
  const mic = frame.locator('#composerMicBtn');
  const primary = frame.locator('#composerPrimaryBtn');
  await expect(greeting).toBeVisible();
  await expect(page.locator('#sidebarOpenBtn')).toBeVisible();
  await expect(page.locator('#homeIncognitoBtn')).toBeVisible();
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await expect(page.locator('#mobileHomeNav')).toHaveCount(0);
  await expect(mic).toBeVisible();
  await expect(effort).toBeVisible();
  await expect(primary).toBeDisabled();
  await expect(primary).toBeVisible();

  const [heroBox, box, inputBox, toolsBox, effortBox, micBox] = await Promise.all([
    greeting.boundingBox(),
    frame.boundingBox(),
    editor.boundingBox(),
    tools.boundingBox(),
    effort.boundingBox(),
    mic.boundingBox(),
  ]);
  expect(heroBox.y + heroBox.height / 2).toBeGreaterThan(330);
  expect(heroBox.y + heroBox.height / 2).toBeLessThan(360);
  await expect(greeting).toHaveCSS('font-weight', '400');
  expect(box.x).toBeCloseTo(16, 0);
  expect(844 - box.y - box.height).toBeCloseTo(12, 0);
  expect(box.height).toBeGreaterThan(75);
  expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(toolsBox.y + 1);
  expect(effortBox.x).toBeGreaterThan(toolsBox.x);
  expect(micBox.x).toBeGreaterThan(effortBox.x);
  await editor.focus();
  expect((await frame.boundingBox()).height).toBeCloseTo(box.height, 0);
  await editor.fill('保留这条草稿');
  await expect(primary).toBeEnabled();

  const mode = page.getByRole('tablist', { name: '会话模式' });
  const tutor = mode.getByRole('tab', { name: '辅导' });
  await tutor.click();
  await expect(tutor).toHaveAttribute('aria-selected', 'true');
  await mode.getByRole('tab', { name: '聊天' }).click();
  await expect(editor).toContainText('保留这条草稿');
  await editor.fill('');
  await expect(primary).toBeDisabled();
  await expect(primary).toBeVisible();

  await tools.click();
  const menu = page.locator('#composerToolsMenu');
  await menu.locator('.composer-tools-more').click();
  await expect(menu.getByRole('menuitemcheckbox', { name: '无痕对话' })).toBeVisible();
  await menu.getByRole('menuitem', { name: /模型/ }).click();
  await expect(page.locator('.chat-config-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await testInfo.attach('mobile-home-reference-dark', {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
});

test('narrow home keeps its switches within view and desktop restores the model header', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await expect(page.locator('#topModeSwitch')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#effortTrigger')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.setViewportSize({ width: 1200, height: 850 });
  await expect(page.locator('#effortTrigger')).toBeVisible();
  await expect(page.locator('#topModeSwitch')).toBeVisible();
});

for (const width of [320, 390, 768]) {
  test(`home controls keep their touch targets as a draft appears and clears (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockAuthedApp(page, {
      lang: 'zh',
      apiKeys: {
        providers: [
          {
            id: 'study',
            label: 'Study',
            model: 'study-v1',
            hasKey: true,
            isActive: true,
            url: 'https://api.deepseek.com',
            capabilities: { supportsEffort: true },
          },
        ],
      },
    });
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    await page.evaluate(() => document.fonts.ready);
    const frame = page.locator('#topicSetup [data-composer-frame]');
    const editor = frame.getByRole('textbox');
    const controls = ['#composerToolsBtn', '#effortTrigger', '#composerMicBtn'];
    const boxes = () =>
      Promise.all(controls.map((selector) => frame.locator(selector).boundingBox()));
    const effort = frame.locator('#effortTrigger');
    const send = frame.locator('#composerPrimaryBtn');
    await expect(effort).toHaveText('中');
    await expect(effort).toHaveAccessibleName(/思考强度.*中/);
    await expect(effort.locator('svg')).toHaveCount(0);
    await expect(send).toBeDisabled();
    await expect(send).toBeVisible();
    const before = await boxes();
    await editor.fill('简短草稿');
    await expect(send).toBeVisible();
    await expect(send).toBeEnabled();
    expect(await boxes()).toEqual(before);

    // Test the *actual* 44px pointer bands, not only the painted 36px discs.
    // A 1px inward sample avoids ambiguous fractional CSS pixel boundaries.
    for (const selector of [...controls, '#composerPrimaryBtn']) {
      expect(
        await frame.locator(selector).evaluate((button) => {
          const r = button.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          return [
            [cx, cy - 21],
            [cx, cy + 21],
            [cx - 21, cy],
            [cx + 21, cy],
          ].every(([x, y]) => button.contains(document.elementFromPoint(x, y)));
        }),
        `44px unoccluded pointer target: ${selector}`,
      ).toBe(true);
    }
    await editor.press('ControlOrMeta+a');
    await editor.press('Backspace');
    await expect(send).toBeVisible();
    expect(await boxes()).toEqual(before);
    await effort.focus();
    await page.keyboard.press('Enter');
    const slider = page.getByRole('slider', { name: '思考强度' });
    await expect(slider).toBeVisible();
    await expect(slider).toHaveCSS('height', '44px');
    await expect(slider).toHaveCSS('--chat-config-track-height', '24px');
    await page.keyboard.press('Escape');
    await expect(effort).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('desktop landing aligns the question and composer to the shared reading rail', async ({
  page,
}) => {
  // Same-sized viewport as the public desktop reference (no custom width or typography).
  await page.setViewportSize({ width: 1363, height: 936 });
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => document.fonts.ready);
  const greeting = page.locator('#topicTitle');
  const frame = page.locator('#topicSetup [data-composer-frame]');
  await expect(greeting).toHaveCSS('font-weight', '400');
  await expect(greeting).toHaveCSS('line-height', '28px');
  const headingBox = await greeting.boundingBox();
  const frameBox = await frame.boundingBox();
  expect(frameBox.width).toBeCloseTo(768, 0);
  expect(frameBox.height).toBeCloseTo(52, 0);
  expect(frameBox.y + frameBox.height / 2).toBeGreaterThan(452);
  expect(frameBox.y + frameBox.height / 2).toBeLessThan(478);
  expect(frameBox.y - (headingBox.y + headingBox.height)).toBeCloseTo(32, 0);
  expect(headingBox.x + headingBox.width / 2).toBeCloseTo(frameBox.x + frameBox.width / 2, 0);
});
