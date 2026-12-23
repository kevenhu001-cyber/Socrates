import { expect, test, type Page } from '@playwright/test';

const production = 'https://app.topodrive.top';
const local = 'http://127.0.0.1:5181';
const state = 'a'.repeat(64);
const codeChallenge = 'b'.repeat(43);
const code = 'c'.repeat(64);
const createdAt = Date.now();
const nativeQuery = `native_login=1&state=${state}&code_challenge=${codeChallenge}&created_at=${createdAt}`;
const callback = `${production}/auth/android/callback#code=${code}&state=${state}`;

async function mockProductionSpa(page: Page) {
  await page.route(`${production}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      await route.fulfill({ status: 500, json: { error: 'unmocked test API' } });
      return;
    }
    const response = await route.fetch({ url: `${local}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
}

async function mockAccount(page: Page, authenticated: boolean) {
  await page.route(`${production}/api/v2/auth/me`, async (route) => {
    if (!authenticated) {
      await route.fulfill({ status: 401, json: { error: 'unauthenticated' } });
      return;
    }
    await route.fulfill({
      json: {
        user: {
          id: 'user-1',
          email: 'android@example.test',
          displayName: 'Android Tester',
          tier: null,
          plan: null,
          isGuest: false,
          verifiedAt: null,
          createdAt: null,
          customInstructions: null,
          preferences: {},
          defaultModel: null,
        },
      },
    });
  });
}

test.beforeEach(async ({ context }) => {
  await context.addCookies([
    { name: 'csrf', value: 'android-test-csrf', url: production, secure: true },
  ]);
});

test('native sign-in requires explicit account confirmation before issuing the Android callback', async ({
  page,
}) => {
  await mockProductionSpa(page);
  await mockAccount(page, true);
  let issued = 0;
  await page.route(`${production}/api/v2/auth/mobile/browser/authorize`, async (route) => {
    issued += 1;
    expect(route.request().postDataJSON()).toEqual({ state, codeChallenge });
    expect(route.request().headers()['x-csrf-token']).toBe('android-test-csrf');
    expect(route.request().headers().authorization).toBeUndefined();
    await route.fulfill({
      json: { url: callback, expiresAt: new Date(Date.now() + 300_000).toISOString() },
    });
  });

  await page.goto(`${production}/?${nativeQuery}`);
  await expect(page.getByRole('heading', { name: 'Sign in to Socrates Android' })).toBeVisible();
  await expect(page.getByText('android@example.test')).toBeVisible();
  expect(issued).toBe(0);

  await page.getByRole('button', { name: 'Continue in Android' }).click();
  await expect(page.getByRole('heading', { name: 'Android sign-in link' })).toBeVisible();
  expect(issued).toBe(1);
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  expect(await page.locator('body').innerText()).not.toContain(code);
});

test('switching native accounts returns focus to the sign-in form', async ({ page }) => {
  await mockProductionSpa(page);
  await mockAccount(page, true);
  let logout = 0;
  await page.route(`${production}/api/v2/auth/logout`, async (route) => {
    logout += 1;
    expect(route.request().method()).toBe('POST');
    await route.fulfill({ json: { ok: true } });
  });

  await page.goto(`${production}/?${nativeQuery}`);
  await expect(page.getByRole('heading', { name: 'Sign in to Socrates Android' })).toBeVisible();
  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeFocused();
  expect(logout).toBe(1);
});

test('GitHub OAuth preserves the native sign-in request in its return target', async ({ page }) => {
  await mockProductionSpa(page);
  await mockAccount(page, false);

  await page.goto(`${production}/sign-in?${nativeQuery}`);
  const github = page.getByRole('link', { name: 'Continue with GitHub' });
  await expect(github).toBeVisible();
  await expect(github).not.toHaveAttribute('target', '_blank');
  const href = await github.getAttribute('href');
  expect(href).toContain('/api/v2/auth/oauth/github/start?return_to=');
  const returnTo = decodeURIComponent(href?.split('return_to=')[1] ?? '');
  expect(returnTo).toBe(`/?${nativeQuery}`);
});
