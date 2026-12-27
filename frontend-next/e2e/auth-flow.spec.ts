import { expect, test, type Page } from '@playwright/test';

async function fixture(page: Page) {
  let methods = 0;
  let sentCodes = 0;
  await page.route('**/api/v2/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/api/v2/auth/me':
        return route.fulfill({ status: 401, json: { error: 'unauthenticated' } });
      case '/api/v2/auth/csrf-token':
        return route.fulfill({
          json: { ok: true },
          headers: { 'set-cookie': 'csrf=auth-test-token; Path=/; SameSite=Lax' },
        });
      case '/api/v2/auth/providers':
        return route.fulfill({ json: { github: true, google: true } });
      case '/api/v2/auth/turnstile-config':
        return route.fulfill({ json: { enabled: false, siteKey: null } });
      case '/api/v2/auth/send-code':
        sentCodes += 1;
        return route.fulfill({ json: { ok: true } });
      case '/api/v2/auth/methods':
        methods += 1;
        return route.fulfill({ status: 500, json: { error: 'methods discovery is not used' } });
      default:
        return route.fulfill({ status: 404, json: { error: 'unmocked test API' } });
    }
  });
  return {
    get methods() {
      return methods;
    },
    get sentCodes() {
      return sentCodes;
    },
  };
}

test('sign-in starts as one complete password form and keeps email across code mode', async ({
  page,
}) => {
  const api = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  await page.goto('/sign-in');

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toBeVisible();
  const email = page.getByRole('textbox', { name: 'Email', exact: true });
  await expect(email).toBeVisible();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('type', 'email');
  await expect(email).toHaveJSProperty('required', true);
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();

  await email.fill('person@example.test');
  await page.getByRole('button', { name: 'Sign in with email code' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in with email code' })).toBeVisible();
  await expect(email).toHaveCount(1);
  await expect(email).toHaveValue('person@example.test');
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Email code' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email code' })).toBeFocused();

  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Code sent. Check your email.')).toBeVisible();
  expect(api.sentCodes).toBe(1);
  expect(api.methods).toBe(0);

  await page.getByRole('button', { name: 'Back to password sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(email).toHaveValue('person@example.test');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();

  await page.getByRole('button', { name: 'Recover your password' }).click();
  await expect(page.getByRole('heading', { name: 'Recover your password' })).toBeVisible();
  await expect(email).toBeFocused();
  await page.getByRole('button', { name: 'Back to password sign-in' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
});
