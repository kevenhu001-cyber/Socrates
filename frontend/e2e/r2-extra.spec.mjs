import { test, expect } from '@playwright/test';
import { gotoAndSettle, login } from './_lib.mjs';
import { mockAuthedApp } from './_mock-api.mjs';

test('appearance details and failed save', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await mockAuthedApp(page, {
    user: { preferences: { theme: 'dark', language: 'en' } },
  });
  await page.route('**/src/**', (route) => route.continue());
  await gotoAndSettle(page, '/');
  await login(page);
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();
  await page.waitForTimeout(600);

  await overlay.getByText('More appearance and language options').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/r2-style-cards.png' });

  await page.route('**/api/v2/users/me/preferences', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      : route.continue(),
  );
  await overlay.locator('.settings-theme-cards .settings-theme-card [data-preview="light"]').click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test-results/r2-save-error.png' });
});
