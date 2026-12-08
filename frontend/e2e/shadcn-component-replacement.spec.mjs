import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('preference Select supports keyboard selection and Escape closes only the top layer', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const trigger = page.locator('#apiSettingsBtn');
  await trigger.click();
  const settings = page.locator('#settingsPage');
  const search = settings.getByRole('searchbox');
  await search.focus();
  await expect(search).toBeFocused();
  await expect(settings.locator('.settings-search .ui-page-search')).not.toHaveCSS(
    'box-shadow',
    'none',
  );
  /* The shared Select keeps its keyboard contract on the language preference
     (the color mode moved to the theme preview cards). */
  const language = settings.locator('[data-slot="select-trigger"]').first();
  await language.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(language).toContainText('中文');
  await expect(language).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(language).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(trigger).toBeFocused();
  /* An external mode change (the shell's theme toggle) reaches the settings
     control as the selected preview card. */
  const modeNow = await page.locator('html').getAttribute('data-mode');
  const modeNext = modeNow === 'dark' ? 'light' : 'dark';
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', modeNext);
  await trigger.click();
  await expect(settings).toBeVisible();
  await expect(
    settings.locator(`.settings-theme-card:has([data-preview="${modeNext}"]) .settings-theme-check`),
  ).toBeVisible();
});

test('provider workbench preserves text editing, selects an editor and persists the active model', async ({
  page,
}) => {
  await mockAuthedApp(page, {
    apiKeys: {
      providers: [
        {
          id: 'first',
          label: 'First provider',
          url: 'https://api.deepseek.com',
          model: 'first',
          hasKey: true,
          isActive: true,
        },
        {
          id: 'second',
          label: 'Second provider',
          url: 'https://openrouter.ai/api/v1',
          model: 'second',
          hasKey: true,
          isActive: false,
        },
      ],
    },
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const settings = page.locator('#settingsPage');
  await settings.locator('[data-section="models"]').click();
  const first = settings.locator('.provider-row[data-id="first"]');
  const second = settings.locator('.provider-row[data-id="second"]');
  await settings.locator('.provider-workbench-nav [data-provider-id="first"]').click();
  const name = first.getByRole('textbox', { name: 'Display name', exact: true });
  await name.focus();
  await page.keyboard.press('ArrowDown');
  await expect(name).toBeFocused();
  await expect(first.getByRole('radio')).toBeChecked();

  /* The list opens each provider's editor without changing the active model. */
  await settings.getByRole('button', { name: 'Back to providers' }).click();
  const navSecond = settings.locator('.provider-workbench-nav [data-provider-id="second"]');
  await navSecond.click();
  await expect(navSecond).toBeHidden();
  await expect(second).toBeVisible();
  await expect(first).toBeHidden();
  await second.getByRole('radio').focus();
  await page.keyboard.press('Space');
  await expect(second.getByRole('radio')).toBeChecked();
  await expect(second.getByRole('radio')).toBeFocused();
  /* The hidden editor keeps its radio in the DOM; role lookup ignores it. */
  await expect(first.locator('[role="radio"]')).not.toBeChecked();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-last-active-id')))
    .toBe('second');
});

test('sharing RadioGroup uses arrow keys and submits the selected visibility', async ({ page }) => {
  let submitted;
  await mockAuthedApp(page);
  await page.route('**/api/**/sessions/*/share', async (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        json: { token: 'private-token', url: '/a/private-token', visibility: 'private' },
      });
    } else await route.fulfill({ json: { token: null, visibility: 'public' } });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({
      session: { currentSessionId: '11111111-1111-4111-8111-111111111111' },
    });
    window.__socratesLegacy.messages.openShareModal();
  });
  const share = page.locator('#shareOverlay');
  const publicChoice = share.getByRole('radio', { name: 'Anyone with the link' });
  await publicChoice.click();
  await publicChoice.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  const privateChoice = share.getByRole('radio', { name: 'Only you' });
  await expect(privateChoice).toBeChecked();
  await expect(privateChoice).toBeFocused();
  await expect(publicChoice).not.toBeChecked();
  await page.screenshot({ path: 'test-results/shadcn-share-choices.png' });
  await share.locator('#shareCreateBtn').click();
  await expect.poll(() => submitted).toMatchObject({ visibility: 'private' });
  await expect(share.locator('#shareLinkInput')).toHaveValue(/private-token/);
});

test('provider Card fields and choices remain reachable on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const settings = page.locator('#settingsPage');
  await settings.locator('[data-section="models"]').click();
  await settings.locator('#addProviderBtn').click();
  await settings.locator('[data-preset="deepseek"]').click();
  const provider = settings.locator('.provider-row[data-id^="new-"]').first();
  const name = provider.getByRole('textbox', { name: 'Display name', exact: true });
  await name.fill('Phone provider');
  await expect(name).toBeFocused();
  const vision = provider.getByRole('checkbox', { name: 'Multimodal (vision-capable)' });
  await expect(vision).toBeHidden();
  await provider.locator('summary').getByText('Advanced settings', { exact: true }).click();
  await expect(vision).toBeVisible();
  await vision.check();
  await expect(vision).toBeChecked();
  await expect(provider.getByRole('radio')).toHaveCount(0);
  await expect(provider.getByRole('textbox', { name: 'Model ID' })).toBeVisible();
  const overflow = await settings
    .locator('.settings-body')
    .evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'test-results/shadcn-provider-phone.png' });
});
