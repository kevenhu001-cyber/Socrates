import { expect, test } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

async function openApp(page, theme = 'light', width = 1440) {
  await page.setViewportSize({ width, height: width < 769 ? 844 : 900 });
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((value) => localStorage.setItem('socrates-theme', value), theme);
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => document.fonts.ready);
}

for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    test(`shared typography and surface hierarchy (${theme}, ${width})`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (entry) => {
        if (entry.type() === 'error') errors.push(entry.text());
      });
      await openApp(page, theme, width);
      await expect(page).toHaveTitle(/Socrates/);
      await expect(page.locator('#topicTitle')).toBeVisible();
      await expect(page.locator('vite-error-overlay')).toHaveCount(0);
      const fonts = await page.evaluate(() => ({
        ui: getComputedStyle(document.body).fontSize,
        family: getComputedStyle(document.querySelector('#topicTitle')).fontFamily,
        resources: performance
          .getEntriesByType('resource')
          .filter((entry) => entry.name.includes('.woff2'))
          .map((entry) => ({ name: entry.name, bytes: entry.decodedBodySize })),
      }));
      expect(fonts.ui).toBe('14px');
      expect(fonts.family).toContain('ui-sans-serif');
      expect(fonts.family).toContain('Noto Sans SC');
      expect(fonts.resources.some((entry) => entry.name.includes('noto-sans-sc-'))).toBe(true);
      expect(fonts.resources.some((entry) => entry.name.includes('chinese-simplified'))).toBe(
        false,
      );
      expect(fonts.resources.reduce((sum, entry) => sum + entry.bytes, 0)).toBeLessThan(2_000_000);
      await page.screenshot({
        path: `test-results/global-home-${encodeURIComponent(theme)}-${encodeURIComponent(width)}.png`,
      });

      await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
      const settings = page.locator('#settingsPage');
      await expect(settings).toBeVisible();
      const category = settings.locator('.settings-nav [data-section="general"]');
      await expect(category).toHaveCSS('font-size', width < 721 ? '16px' : '14px');
      if (width < 721) {
        await expect(settings.locator('.settings-index-identity')).toHaveCSS('font-size', '16px');
      }
      await expect(page).toHaveURL(/\/settings$/);
      await expect(page.locator('#mainContent #settingsPage')).toBeVisible();
      if (width < 721) await settings.locator('[data-section="general"]').click();
      const appearance = settings.locator('[data-settings-id="settings-appearance"]');
      await expect(appearance).toHaveCSS('font-size', width < 721 ? '16px' : '14px');
      await appearance.click();
      await page
        .getByRole('option', { name: theme === 'light' ? '深色' : '浅色', exact: true })
        .click();
      await expect(page.locator('html')).toHaveAttribute(
        'data-mode',
        theme === 'light' ? 'dark' : 'light',
      );
      await appearance.click();
      await page
        .getByRole('option', { name: theme === 'light' ? '浅色' : '深色', exact: true })
        .click();
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await page.screenshot({
        path: `test-results/global-settings-${encodeURIComponent(theme)}-${encodeURIComponent(width)}.png`,
      });
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }
}

test('a long model name does not overlap mode controls when the sidebar narrows the header', async ({
  page,
}) => {
  await openApp(page, 'light', 1010);
  await page.locator('#topModelSwitcher [data-part="model-name"]').evaluate((node) => {
    node.textContent = 'A model with a deliberately long name for comparison';
  });
  for (const width of [1010, 820]) {
    await page.setViewportSize({ width, height: 900 });
    const model = page.locator('#topModelSwitcher');
    const modes = page.locator('#topModeSwitch');
    const [left, right] = await Promise.all([model.boundingBox(), modes.boundingBox()]);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    const bar = await page.locator('.top-bar').boundingBox();
    expect(Math.abs(right.x + right.width / 2 - (bar.x + bar.width / 2))).toBeLessThanOrEqual(1);
    await model.click();
    await expect(page.locator('.chat-config-pop')).toBeInViewport();
    await page.keyboard.press('Escape');
  }
  await page.screenshot({ path: 'test-results/global-narrow-header.png' });
});

test('desktop directories share a title scale while their controls remain aligned', async ({
  page,
}) => {
  await openApp(page);
  for (const [nav, root] of [
    ['#navLibrary', '.library-directory'],
    ['#navProjects', '.projects-directory'],
    ['#navScheduled', '.scheduled-directory'],
  ]) {
    await page.locator(nav).click();
    const heading = page.locator(`${root} [data-page-title]`);
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS('font-size', '24px');
    const frameWidth = await page
      .locator(root)
      .evaluate((element) => element.getBoundingClientRect().width);
    if (root === '.library-directory') expect(frameWidth).toBeCloseTo(752, 0);
    if (root === '.projects-directory') expect(frameWidth).toBeCloseTo(1040, 0);
    if (root === '.scheduled-directory') expect(frameWidth).toBeCloseTo(860, 0);
  }
  await page.screenshot({ path: 'test-results/global-directory.png' });
});
