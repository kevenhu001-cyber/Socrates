import { test, expect } from '@playwright/test';
import { gotoAndSettle, login } from './_lib.mjs';
import { mockAuthedApp } from './_mock-api.mjs';

async function settings(page) {
  await mockAuthedApp(page, { user: { preferences: { theme: 'dark', language: 'en' } } });
  await page.route('**/src/**', (route) => route.continue());
  await gotoAndSettle(page, '/');
  await login(page);
  await page.locator('.sidebar-account-trigger').click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const pane = page.locator('#settingsPage .settings-general');
  await expect(pane).toBeVisible();
  const requests = [];
  await page.route(/\/api\/(?:v2\/)?users\/me\/preferences(?:\?|$)/, (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    requests.push(route);
  });
  const next = async (n, body, status, prefs) => {
    await expect.poll(() => requests.length).toBe(n);
    expect(requests[n - 1].request().postDataJSON()).toEqual(body);
    await requests[n - 1].fulfill({ status, json: prefs ? { preferences: prefs } : { message: 'mock failure' } });
  };
  return { pane, indicator: pane.locator('.settings-save-hint'), requests, next };
}

test('settings sync retries the failed preference, not a later successful language change', async ({ page }) => {
  const { pane, indicator, next } = await settings(page);
  await expect(indicator).toBeEmpty();
  await pane.getByRole('radio', { name: 'Light', exact: true }).click();
  await expect(indicator).toHaveAttribute('data-state', 'saving');
  await pane.getByRole('button', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: '中文', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await next(1, { theme: 'light' }, 500);
  await next(2, { language: 'zh' }, 200, { theme: 'dark', language: 'zh' });
  await expect(indicator).toHaveAttribute('data-state', 'error');
  await indicator.getByRole('button', { name: '重试' }).focus();
  await page.keyboard.press('Enter');
  await expect(indicator).toBeFocused();
  await expect(indicator).toHaveAttribute('data-state', 'saving');
  await next(3, { theme: 'light' }, 200, { theme: 'light', language: 'zh' });
  await expect(indicator).toHaveText('已同步到账号');
  await expect(indicator.getByRole('button')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.CURRENT_USER.preferences)).toEqual({
    theme: 'light', language: 'zh',
  });
});

test('two rapid theme picks persist in intent order while the UI immediately paints the latest', async ({ page }) => {
  const { pane, indicator, requests, next } = await settings(page);
  await pane.getByRole('radio', { name: 'Light', exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  await pane.getByRole('radio', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  expect(requests).toHaveLength(1);
  await next(1, { theme: 'light' }, 200, { theme: 'light', language: 'en' });
  await expect(indicator).toHaveAttribute('data-state', 'saving');
  await next(2, { theme: 'dark' }, 200, { theme: 'dark', language: 'en' });
  await expect(indicator).toHaveText('Synced to account');
  await expect.poll(() => page.evaluate(() => window.CURRENT_USER.preferences.theme)).toBe('dark');
});

test('a model preference can be retried in General without re-entering the value', async ({ page }) => {
  const { pane, indicator, next } = await settings(page);
  const settingsPage = page.locator('#settingsPage');
  await settingsPage.locator('.settings-nav [data-section="models"]').click();
  await settingsPage.locator('#settings-image-model').fill('demo-image-model');
  await settingsPage.getByRole('button', { name: 'Sync image model', exact: true }).click();
  await next(1, { imageModel: 'demo-image-model' }, 500);
  await expect(settingsPage.locator('.settings-save-error')).toBeVisible();
  await settingsPage.locator('.settings-nav [data-section="general"]').click();
  await expect(pane).toBeVisible();
  await indicator.getByRole('button', { name: 'Retry' }).click();
  await next(2, { imageModel: 'demo-image-model' }, 200, { imageModel: 'demo-image-model' });
  await expect(indicator).toHaveText('Synced to account');
});
