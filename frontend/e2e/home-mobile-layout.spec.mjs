import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

test('phone web home uses the two-line composer without a second navigation bar', async ({
  page,
}) => {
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
  await expect(primary).toBeHidden();

  const [heroBox, box, inputBox, toolsBox, effortBox, micBox] = await Promise.all([
    greeting.boundingBox(),
    frame.boundingBox(),
    editor.boundingBox(),
    tools.boundingBox(),
    effort.boundingBox(),
    mic.boundingBox(),
  ]);
  expect(heroBox.y + heroBox.height / 2).toBeGreaterThan(360);
  expect(heroBox.y + heroBox.height / 2).toBeLessThan(460);
  expect(box.x).toBeCloseTo(16, 0);
  expect(844 - box.y - box.height).toBeLessThanOrEqual(32);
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
  await expect(primary).toBeHidden();

  await tools.click();
  const menu = page.locator('#composerToolsMenu');
  await menu.locator('.composer-tools-more').click();
  await expect(menu.getByRole('menuitemcheckbox', { name: '无痕对话' })).toBeVisible();
  await menu.getByRole('menuitem', { name: /模型/ }).click();
  await expect(page.locator('.chat-config-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.screenshot({
    path: 'test-results/mobile-home-reference-dark.png',
    animations: 'disabled',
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
  await expect(page.locator('#topModelSwitcher')).toBeVisible();
  await expect(page.locator('#topModeSwitch')).toBeVisible();
});
