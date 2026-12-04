import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

test('phone home uses the reference composition without losing real entry points', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const home = page.locator('#topicSetup');
  const dock = page.getByRole('navigation', { name: '首页导航' });
  const greeting = home.getByRole('heading', { name: /早上好|下午好|晚上好/ });
  const frame = home.locator('[data-composer-frame]');
  await expect(greeting).toBeVisible();
  await expect(home.getByText('我能为你提供什么帮助？')).toBeVisible();
  await expect(page.locator('#sidebarOpenBtn')).toBeVisible();
  const voice = page.locator('.mobile-home-voice');
  await expect(voice).toBeVisible();
  const drawer = page.locator('#sidebarOpenBtn');
  const voiceBackground = await voice.evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(voiceBackground).not.toBe('rgba(0, 0, 0, 0)');
  await expect(drawer).toHaveCSS('background-color', voiceBackground);
  await expect(drawer).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await expect(dock).toBeVisible();
  await expect(frame).toHaveAttribute('data-quiet-mobile-home', 'true');
  await expect(home.locator('#effortTrigger')).toBeHidden();
  const [heroBox, frameBox, dockBox] = await Promise.all([
    greeting.boundingBox(), frame.boundingBox(), dock.boundingBox(),
  ]);
  expect(heroBox.y).toBeGreaterThan(422 - 75);
  expect(heroBox.y).toBeLessThan(422);
  expect(frameBox.height).toBeLessThanOrEqual(58);
  expect(frameBox.y).toBeLessThan(dockBox.y);
  expect(dockBox.y + dockBox.height).toBeLessThanOrEqual(844);
  await page.screenshot({ path: 'test-results/mobile-home-reference-dark.png', animations: 'disabled' });
  await page.evaluate(() => {
    document.documentElement.dataset.keyboardPhase = 'open';
  });
  await expect(dock).toBeHidden();
  await expect(frame).toBeVisible();
  await page.evaluate(() => {
    delete document.documentElement.dataset.keyboardPhase;
  });
  await expect(dock).toBeVisible();

  await dock.getByRole('button', { name: '辅导' }).click();
  await expect(dock.getByRole('button', { name: '辅导' })).toHaveAttribute('aria-pressed', 'true');
  await dock.getByRole('button', { name: '聊天' }).click();
  await expect(dock.getByRole('button', { name: '聊天' })).toHaveAttribute('aria-pressed', 'true');

  await home.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu.getByRole('menuitemcheckbox', { name: '无痕对话' })).toBeVisible();
  await menu.getByRole('menuitem', { name: /模型/ }).click();
  await expect(page.locator('.chat-config-pop')).toBeVisible();
  await page.keyboard.press('Escape');

  await dock.getByRole('button', { name: /插件/ }).click();
  await expect(page.locator('#pluginsPanel')).toBeVisible();
  await expect(home).toBeHidden();
});

test('narrow mobile fits the dock and desktop retains the normal header', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const dock = page.getByRole('navigation', { name: 'Home navigation' });
  await expect(dock).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.setViewportSize({ width: 1200, height: 850 });
  await expect(dock).toBeHidden();
  await expect(page.locator('#topModelSwitcher')).toBeVisible();
  await expect(page.locator('.top-mode-switch')).toBeVisible();
  await expect(page.locator('.mobile-home-voice')).toBeHidden();
});
