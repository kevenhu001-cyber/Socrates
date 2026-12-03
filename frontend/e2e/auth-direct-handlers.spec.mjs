import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp } from './_mock-api.mjs';

test('React auth gate owns view transitions, form feedback, and submit actions', async ({
  page,
}) => {
  await mockAuthedApp(page);
  const apiKeyRefreshes = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/api-key')) apiKeyRefreshes.push(request.url());
  });
  await gotoAndSettle(page, '/');

  /* authBoot() hydrates asynchronously and finishes with hideGate(); wait
     for it to settle so its hideGate can never race our showGate below. */
  await expect(page.locator('#authGate')).toBeHidden();
  expect(await page.evaluate(() => 'refreshApiConfig' in window)).toBe(false);

  await page.evaluate(() => {
    window.__socratesTestState.actions.showGate();
    window.__socratesTestState.actions.showAuthSignin();
  });

  await expect(page.locator('#authGate')).toBeVisible();
  expect(await page.locator('#authGate [data-action]').count()).toBe(0);

  await page.locator('#authRegisterTab').click();
  await expect(page.locator('#authRegisterView')).toBeVisible();
  await expect(page.locator('#authSigninView')).toBeHidden();

  await page.locator('#authRegisterView .auth-foot a').click();
  await expect(page.locator('#authSigninView')).toBeVisible();

  await page.fill('#authSigninEmail', 'forgot@example.test');
  await page.locator('#authSigninView .auth-inline-link-right').click();
  await expect(page.locator('#authForgotPasswordView')).toBeVisible();
  await expect(page.locator('#authForgotEmail')).toHaveValue('forgot@example.test');

  await page.locator('#authForgotPasswordView .auth-back-link').click();
  await expect(page.locator('#authSigninView')).toBeVisible();

  await page.fill('#authSigninEmail', 'code@example.test');
  await page.locator('#authSigninView .auth-code-login-link').click();
  await expect(page.locator('#authCodeLoginView')).toBeVisible();
  await expect(page.locator('#authCodeEmail')).toHaveValue('code@example.test');

  await page.locator('#authCodeSendBtn').click();
  await expect(page.locator('#authCodeCodeWrap')).toBeVisible();
  await expect(page.locator('#authCodeSendBtn')).toBeHidden();
  await expect(page.locator('#authCodeLoginBtn')).toBeVisible();
  await expect(page.locator('#authCodeResendWrap')).toBeVisible();

  await page.locator('#authCodeLoginView .auth-back-link').click();
  await expect(page.locator('#authSigninView')).toBeVisible();

  await page.locator('#authSigninEmail').fill('');
  await page.locator('#authSigninPassword').fill('');
  await page.locator('#authSigninView').evaluate((form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#authSigninError')).toHaveText(
    'Please enter your email and password.',
  );

  await page.locator('#authSigninTab').focus();
  await page.locator('#authSigninTab').press('ArrowRight');
  await expect(page.locator('#authRegisterTab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#authRegisterTab')).toHaveAttribute('tabindex', '0');

  await page.locator('#authSigninTab').click();
  await page.fill('#authSigninEmail', 'login@example.test');
  await page.fill('#authSigninPassword', 'correct-horse-battery');
  const refreshesBeforeSignIn = apiKeyRefreshes.length;
  await page.locator('#authSigninView').evaluate((form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#authGate')).toBeHidden();
  await expect.poll(() => apiKeyRefreshes.length).toBeGreaterThan(refreshesBeforeSignIn);
});

for (const mode of ['light', 'dark']) {
  test(`raised auth panel uses monochrome theme and fits narrow screens: ${mode}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: mode });
    await page.addInitScript((value) => {
      localStorage.setItem('socrates-theme', value);
      localStorage.setItem('socrates-theme-style', 'socrates');
    }, mode);
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockAuthedApp(page, { lang: 'en' });
    await gotoAndSettle(page, '/');
    await expect(page.locator('#authGate')).toBeHidden();
    await page.evaluate(() => {
      window.__socratesTestState.actions.showGate();
      window.__socratesTestState.actions.showAuthSignin();
    });
    const gate = page.locator('#authGate');
    const card = gate.locator('.auth-card');
    const canvas = mode === 'dark' ? 'rgb(14, 14, 14)' : 'rgb(255, 255, 255)';
    const ink = mode === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
    await expect(gate).toBeVisible();
    await expect(gate).toHaveCSS('background-color', canvas);
    await expect(gate).toHaveCSS('background-image', 'none');
    await expect(card).toHaveCSS('border-width', '1px');
    await expect(card).toHaveCSS('border-radius', '28px');
    await expect(card.locator('#authSigninEmail')).toHaveCSS('border-radius', '999px');
    await expect(card.locator('#authSigninBtn', { hasText: /sign in/i })).toHaveAttribute(
      'data-ui-variant',
      'surface',
    );
    await expect(card.locator('#authSigninEmail')).toHaveCSS('color', ink);
    await expect(card.locator('#authSigninBtn')).toHaveCSS('background-color', ink);
    const button = card.locator('#authSigninBtn');
    const buttonInk = mode === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
    await expect(button).toHaveCSS('color', buttonInk);
    expect(await button.evaluate((element) => getComputedStyle(element, '::before').content)).toBe(
      'none',
    );
    await expect(card.locator('#authGithubBtn')).toHaveCSS('color', ink);
    await page.screenshot({ path: `test-results/auth-${encodeURIComponent(mode)}-desktop.png` });
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(card.locator('#authSigninEmail')).toBeVisible();
    expect(await gate.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
      1,
    );
    await page.screenshot({ path: `test-results/auth-${encodeURIComponent(mode)}-mobile.png` });
  });
}
