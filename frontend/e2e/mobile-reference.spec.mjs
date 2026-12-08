import { test, expect } from './_state-fixture.mjs';
import { rgbChannels } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('reference home keeps its bottom composer and phone configuration usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 769 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await mockAuthedApp(page, { lang: 'zh', user: { displayName: 'Adex Hu', tier: 'diophantus' } });
  await page.goto('/');
  await waitForAppShell(page);
  await page.evaluate(() => document.fonts.ready);
  const composer = page.locator('#composerInputWrap');
  const frame = composer.locator('[data-composer-frame]');
  const composerBackground = await frame.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(rgbChannels(composerBackground)).toEqual([36, 36, 36]);
  const editor = composer.locator('.rich-composer-editor');
  const send = page.locator('#composerPrimaryBtn');
  /* The empty landing keeps the send disc in its slot, disabled and muted. */
  await expect(send).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(page.locator('#composerMicBtn')).toBeVisible();
  await expect(page.locator('#effortTrigger')).toBeVisible();
  const idleRect = await composer.boundingBox();
  expect(idleRect.x).toBe(16);
  expect(idleRect.width).toBe(358);
  expect(idleRect.height).toBeGreaterThan(75);
  expect(769 - idleRect.y - idleRect.height).toBeLessThanOrEqual(32);
  await expect(page.locator('#topModeSwitch')).toBeVisible();
  await editor.fill('测试输入');
  await expect(send).toBeVisible();
  await expect(send).toBeEnabled();
  await editor.fill('');
  await expect(send).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(page.locator('#topicTitle')).toBeInViewport();
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await composer.locator('.rich-composer-editor').focus();
  await expect(page.locator('#effortTrigger')).toBeVisible();
  await page.locator('#effortTrigger').click();
  await expect(page.locator('.chat-config-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 568 });
  const compact = await composer.boundingBox();
  expect(compact.x).toBe(16);
  expect(compact.width).toBe(288);
  expect(compact.y + compact.height).toBeLessThanOrEqual(568);
  await page.locator('#sidebarOpenBtn').click();
  await page.locator('#sidebarFooter .sidebar-account-trigger').click();
  const menu = await page.locator('.sidebar-account-menu').boundingBox();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.y).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(320);
  expect(menu.y + menu.height).toBeLessThanOrEqual(568);
});

test('mobile account menu opens settings and restores keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 768 });
  await mockAuthedApp(page, { lang: 'zh', user: { displayName: 'Adex Hu', tier: 'descartes' } });
  await page.goto('/');
  await waitForAppShell(page);
  await page.locator('#sidebarOpenBtn').click();
  const trigger = page.locator('#sidebarFooter .sidebar-account-trigger');
  await trigger.click();
  const menu = page.locator('.sidebar-account-menu');
  await expect(menu).toBeInViewport();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.screenshot({ path: 'test-results/socrates-reference-account-menu.png' });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await menu.getByRole('menuitem', { name: '个性化', exact: true }).click();
  await expect(page.locator('#settingsPage')).toBeVisible();
  await expect(page.locator('.settings-nav [data-section="personalization"]')).toHaveClass(
    /active/,
  );
});

test('session menu persists rename, pin and project move for the selected row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 768 });
  await mockAuthedApp(page, { lang: 'en' });
  const session = {
    id,
    title: 'Reference chat',
    topic: 'Reference chat',
    mode: 'chat',
    updatedAt: new Date().toISOString(),
    pinned: false,
  };
  const patches = [];
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|\/|$)/, async (route) => {
    if (route.request().method() === 'PATCH') {
      const patch = route.request().postDataJSON();
      patches.push(patch);
      Object.assign(session, patch);
      await route.fulfill({ json: { session } });
    } else await route.fulfill({ json: { sessions: [session] } });
  });
  await page.route(/\/api\/(?:v2\/)?projects(?:\?|$)/, (route) =>
    route.fulfill({ json: { projects: [{ id: 'project-1', name: 'Study' }] } }),
  );
  await page.goto('/');
  await waitForAppShell(page);
  await page.locator('#sidebarOpenBtn').click();
  await page.evaluate(
    (id) => window.__socratesTestState.patch({ session: { currentSessionId: id } }),
    id,
  );
  const row = page.locator('.recent-item').filter({ hasText: 'Reference chat' });
  await row.locator('.recent-item-overflow').click();
  await expect(page.locator('.recent-item-menu')).toBeInViewport();
  await page.screenshot({ path: 'test-results/socrates-reference-session-menu.png' });
  await page.locator('.recent-item-rename').click();
  await page.locator('.recent-item input[name="title"]').fill('Renamed chat');
  await page.locator('.recent-item input[name="title"]').press('Enter');
  await expect(page.locator('.recent-item-text')).toHaveText('Renamed chat');
  expect(patches.at(-1)).toEqual({ title: 'Renamed chat' });
  expect(await page.evaluate(() => window.__socratesTestState.session().sessionTitle)).toBe(
    'Renamed chat',
  );
  await page.locator('.recent-item-overflow').click();
  await page.locator('.recent-item-pin').click();
  await expect.poll(() => patches.at(-1)).toEqual({ pinned: true });
  await expect(page.locator('.recent-item')).toHaveClass(/pinned/);
  await page.locator('.recent-item-overflow').click();
  await page.locator('.recent-item-project').click();
  await page.getByRole('menuitem', { name: 'Study', exact: true }).click();
  await expect.poll(() => patches.at(-1)).toEqual({ projectId: 'project-1' });
  await expect(page.locator('.recent-item-menu')).toHaveCount(0);
});
