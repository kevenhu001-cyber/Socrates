// e2e/settings-modal.spec.mjs — Settings ownership regression coverage.
// SettingsPage.tsx owns the page and provider/tone markup; a typed provider
// service owns configuration and persistence. These specs pin open/close,
// provider CRUD, tone selection, and persistence through visible UI/API effects.

import { test, expect } from '@playwright/test';
import { PROVIDER_PRESETS } from '../../packages/contracts/src/providerPresets.js';
import { gotoAndSettle, login } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test.beforeEach(async ({ page }, testInfo) => {
  const hydrateSettings = testInfo.title.includes('restore server preferences');
  const catalogueMarks = testInfo.title.includes('displays real brand marks');
  const apiKeys =
    catalogueMarks ||
    testInfo.title.includes('search reaches an existing key') ||
    testInfo.title.includes('provider activation failure') ||
    testInfo.title.includes('explicit built-in model selection') ||
    testInfo.title.includes('retired provider') ||
    testInfo.title.includes('provider update patches existing') ||
    testInfo.title.includes('clear API settings')
      ? {
          providers: [
            {
              id: 'provider-one',
              label: 'First provider',
              url: 'https://api.deepseek.com',
              providerId: 'deepseek',
              model: 'deepseek-v3',
              hasKey: true,
              isActive: true,
            },
            ...(catalogueMarks
              ? []
              : [
                  {
                    id: 'provider-two',
                    label: 'Second provider',
                    url: 'https://openrouter.ai/api/v1',
                    providerId: 'openrouter',
                    model: 'second',
                    hasKey: true,
                    isActive: false,
                  },
                ]),
            ...(testInfo.title.includes('retired provider')
              ? [
                  {
                    id: 'retired',
                    label: 'Retired connection',
                    providerId: null,
                    hasKey: true,
                    isActive: true,
                  },
                ]
              : []),
          ],
        }
      : undefined;
  const user = hydrateSettings
    ? {
        customInstructions: 'Use my saved account instructions.',
        preferences: {
          theme: 'dark',
          language: 'en',
          imageModel: 'gpt-image-2',
          voiceLanguage: 'en-US',
        },
      }
    : catalogueMarks
      ? { preferences: { theme: 'dark' } }
      : undefined;
  await mockAuthedApp(page, { apiKeys, user, lang: hydrateSettings ? false : undefined });
  // Vite source paths may contain /api/ but are not HTTP API calls.
  await page.route('**/src/**', (route) => route.continue());
  await gotoAndSettle(page, '/');
  await login(page);
});

/* The provider and tone controls live in separate category panes;
   the page opens on General, so these specs navigate to Models & voice. */
async function openModelsPane(page) {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();
  await overlay.locator('.settings-nav [data-section="models"]').click();
  return overlay;
}

test('settings search placeholder stays legible on the filled phone field in both themes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() =>
    window.__socratesLegacy.navigation.openSettings({ section: 'general', mobileIndex: true }),
  );
  const settings = page.locator('#settingsPage');
  for (const mode of ['Light', 'Dark']) {
    await settings.locator('.settings-nav [data-section="general"]').click();
    await settings.locator(`.settings-theme-card [data-preview="${mode.toLowerCase()}"]`).click();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode.toLowerCase());
    await settings.locator('#settingsMobileBack').click();
    const ratio = await settings
      .getByRole('searchbox', { name: 'Search settings' })
      .evaluate((input) => {
        const ctx = document.createElement('canvas').getContext('2d');
        const color = (css) => {
          ctx.fillStyle = css;
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const lum = (RGB) => {
          const [r, g, b] = RGB.map((v) => {
            const n = v / 255;
            return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const surface = lum(
          color(getComputedStyle(input.closest('.ui-page-search')).backgroundColor),
        );
        const hint = lum(color(getComputedStyle(input, '::placeholder').color));
        return (Math.max(surface, hint) + 0.05) / (Math.min(surface, hint) + 0.05);
      });
    expect(ratio, mode + ' placeholder on its field').toBeGreaterThanOrEqual(4.5);
  }
});

for (const width of [390, 1440]) {
  test(
    'tone radios preserve keyboard and one write per choice at ' + width + 'px',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() =>
        window.__socratesLegacy.navigation.openSettings({ section: 'general', mobileIndex: true }),
      );
      const settings = page.locator('#settingsPage');
      const entry = settings.locator('.settings-nav [data-section="personalization"]');
      await entry.click();

      const tones = settings.getByRole('radiogroup', { name: 'Tone & voice' });
      const radio = (id) => tones.locator('[data-tone="' + id + '"]').getByRole('radio');
      const selected = tones.getByRole('radio', { checked: true });
      const tabStop = tones.locator('[role="radio"][tabindex="0"]');
      const pressed = [];
      await page.exposeFunction('recordTestToneWrite', (tone) => pressed.push(tone));
      await page.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          write.call(this, key, value);
          if (key === 'socrates-tone') void window.recordTestToneWrite(value);
        };
      });

      await radio('default').focus();
      for (const [key, tone] of [
        ['ArrowDown', 'friendly'],
        ['ArrowRight', 'efficient'],
        ['ArrowUp', 'friendly'],
        ['ArrowLeft', 'default'],
        ['End', 'candid'],
        ['Home', 'default'],
      ]) {
        // Exercise both a quick keypress and the SDK's normal key-held path.
        if (key === 'ArrowRight') {
          await page.keyboard.down(key);
        } else {
          await page.keyboard.press(key);
        }
        try {
          await expect(radio(tone)).toHaveAttribute('aria-checked', 'true');
          await expect(radio(tone)).toBeFocused();
          await expect(tabStop).toHaveCount(1);
        } finally {
          if (key === 'ArrowRight') await page.keyboard.up(key);
        }
      }

      // These are the initial-focus behavior and activation contracts; do not
      // count duplicate writes for confirming the already-selected option.
      await radio('professional').focus();
      await page.keyboard.press('Enter');
      await expect(radio('professional')).toHaveAttribute('aria-checked', 'true');
      await radio('friendly').focus();
      await page.keyboard.press('Space');
      await expect(radio('friendly')).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      await expect(selected).not.toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(selected).toBeFocused();

      // The empty far side of the label is clickable, not only the indicator.
      const candidRow = tones.locator('[data-tone="candid"] label');
      const rect = await candidRow.boundingBox();
      expect(rect?.height).toBeGreaterThanOrEqual(44);
      await candidRow.click({ position: { x: rect.width - 8, y: Math.floor(rect.height / 2) } });
      await expect(radio('candid')).toHaveAttribute('aria-checked', 'true');
      await expect(radio('candid')).toBeFocused();
      await expect
        .poll(() => pressed)
        .toEqual([
          'friendly',
          'efficient',
          'friendly',
          'default',
          'candid',
          'default',
          'professional',
          'friendly',
          'candid',
        ]);
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('socrates-tone')))
        .toBe('candid');

      if (width === 390) {
        await settings.locator('#settingsMobileBack').click();
        await expect(entry).toBeFocused();
        await entry.press('Enter');
        await expect(radio('candid')).toHaveAttribute('aria-checked', 'true');
      }
    },
  );
}

test('mobile settings search opens a matching preset without creating it and restores the result', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() =>
    window.__socratesLegacy.navigation.openSettings({ section: 'general', mobileIndex: true }),
  );
  const settings = page.locator('#settingsPage');
  const search = settings.getByRole('searchbox', { name: 'Search settings' });
  await search.fill('openrouter');
  const hit = settings.getByRole('button', { name: /OpenRouter.*Add provider/i });
  await expect(hit).toBeVisible();
  await expect(settings.locator('.provider-row[data-id^="new-"]')).toHaveCount(0);
  await hit.click();
  const preset = settings.locator('#settings-provider-catalogue [data-preset="openrouter"]');
  await expect(preset).toBeFocused();
  await expect(settings.locator('#settings-provider-catalogue [data-preset]')).toHaveCount(1);
  await expect(settings.locator('.provider-row[data-id^="new-"]')).toHaveCount(0);
  await settings.locator('#settingsMobileBack').click();
  await expect(hit).toBeFocused();
  await expect(search).toHaveValue('openrouter');
  await hit.click();
  await expect(preset).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(settings.locator('.provider-row[data-id^="new-"] [data-field="key"]')).toBeFocused();
});

test('settings search reaches an existing key without activating or duplicating its provider', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const settings = page.locator('#settingsPage');
  const search = settings.getByRole('searchbox', { name: 'Search settings' });
  await search.fill('DeepSeek');
  const hit = settings.getByRole('button', { name: /First provider.*DeepSeek.*Edit API key/i });
  await expect(hit).toBeVisible();
  await hit.press('Enter');
  await expect(settings.locator('#provider-provider-one-key')).toBeFocused();
  await expect(settings.locator('.provider-row[data-id^="new-"]')).toHaveCount(0);
  await search.fill('api key');
  await settings.getByRole('button', { name: /Second provider.*Edit API key/i }).click();
  await expect(settings.locator('#provider-provider-two-key')).toBeFocused();
  await expect(settings.locator('.provider-row.is-active')).toHaveAttribute(
    'data-id',
    'provider-one',
  );
  await expect(settings.locator('#provider-provider-two-key')).toHaveValue('');
});

test('tone choices have separate readable labels and expose the selected state', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await overlay.locator('.settings-nav [data-section="personalization"]').click();
  const options = overlay.locator('.tone-preset-btn');
  await expect(options).toHaveCount(5);
  for (const option of await options.all()) {
    const label = await option.locator('.tone-preset-label').boundingBox();
    const description = await option.locator('.tone-preset-desc').boundingBox();
    expect(label).not.toBeNull();
    expect(description).not.toBeNull();
    expect(description.y).toBeGreaterThanOrEqual(label.y + label.height);
  }
  const tones = overlay.getByRole('radiogroup', { name: 'Tone & voice' });
  const friendly = tones.getByRole('radio', { name: /^Friendly\b/ });
  await friendly.click();
  await expect(friendly).toHaveAttribute('aria-checked', 'true');
  await expect(tones.getByRole('radio', { checked: true })).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 768 });
  const bounds = await overlay.locator('#tonePresetOptions').evaluate((element) => ({
    width: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width);
  await expect(friendly).toHaveAttribute('aria-checked', 'true');
});

test('settings page opens with React-owned providers and tones, and closes', async ({ page }) => {
  const memoryRequests = [];
  const serverMemoryId = '550e8400-e29b-41d4-a716-446655440000';
  let serverMemories = [];
  await page.route(/\/api\/(?:v2\/)?memory(?:\/[^?]*)?(?:\?.*)?$/, async (route) => {
    const request = route.request();
    memoryRequests.push({
      method: request.method(),
      url: request.url(),
      body: request.postDataJSON(),
    });
    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ memories: serverMemories }),
      });
    } else if (request.method() === 'POST') {
      const entry = {
        id: serverMemoryId,
        text: request.postDataJSON().text,
        createdAt: new Date().toISOString(),
      };
      serverMemories = [...serverMemories, entry];
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(entry),
      });
    } else if (request.method() === 'PATCH') {
      serverMemories = serverMemories.map((entry) =>
        entry.id === serverMemoryId ? { ...entry, text: request.postDataJSON().text } : entry,
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: serverMemoryId }),
      });
    } else {
      serverMemories = serverMemories.filter((entry) => !request.url().includes(entry.id));
      await route.fulfill({ status: 204 });
    }
  });
  // Open through the typed navigation action shared with the React model menu.
  const overlay = await openModelsPane(page);
  expect(await page.evaluate(() => typeof window.SERVER_HAS_BEAGLE_KEY)).toBe('undefined');

  // React-owned settings controls and provider list.
  await expect(overlay.getByRole('switch', { name: 'Use External API' })).toHaveCount(0);
  await expect(overlay.locator('#addProviderBtn')).toBeVisible();
  await expect(overlay.locator('#clearSettingsBtn')).toHaveCount(0);
  await expect(overlay.locator('#settingsCloseBtn')).toBeVisible();
  await expect(overlay.locator('#cancelSettingsBtn')).toHaveCount(0);
  await expect(overlay.locator('#saveSettingsBtn')).toHaveCount(0);

  // React owns both provider rows and tone preset buttons.
  await expect(overlay.locator('#providerList')).toBeVisible();
  const builtInRow = overlay.locator('.settings-model-hero');
  await expect(builtInRow).toContainText('Beagle');
  await expect(overlay.getByRole('heading', { name: 'Active model', exact: true })).toBeVisible();
  await expect(builtInRow).not.toContainText('Active model');
  await expect(builtInRow.locator('[data-provider-mark="beagle-built-in"]')).toHaveAttribute(
    'viewBox',
    '0 0 24 24',
  );
  await expect(builtInRow).not.toContainText(
    /settings\.(builtInTag|builtInHint|noCustomProviders)/,
  );

  await overlay.locator('.settings-nav [data-section="personalization"]').click();
  const toneOptions = overlay.locator('#tonePresetOptions');
  await expect(toneOptions.locator('.tone-preset-btn')).toHaveCount(5);
  const friendlyTone = toneOptions.getByRole('radio', { name: /^Friendly\b/ });
  await friendlyTone.click();
  await expect(friendlyTone).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-tone')))
    .toBe('friendly');

  const instructions = overlay.locator('#settings-custom-instructions');
  await instructions.fill('Use concise examples.');
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('socrates-custom-instructions') || '{}').response,
      ),
    )
    .toBe('Use concise examples.');

  await overlay.locator('.settings-memory-key-input input').fill('preference');
  await overlay.locator('.settings-memory-val-input input').fill('prefers TypeScript');
  await overlay.locator('.settings-memory-add-form button[type="submit"]').click();
  const memory = overlay.locator('.settings-memory-item');
  await expect(memory).toContainText('preference');
  await expect(memory).toContainText('prefers TypeScript');
  await expect.poll(() => memoryRequests.some((request) => request.method === 'POST')).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('socrates-memory-store') || '[]').find(
            (item) => item.key === 'preference',
          )?.id,
      ),
    )
    .toBe(serverMemoryId);
  expect(memoryRequests.find((request) => request.method === 'POST')?.body).toEqual({
    text: 'preference: prefers TypeScript',
  });

  await overlay.locator('.settings-memory-key-input input').fill('preference');
  await overlay.locator('.settings-memory-val-input input').fill('prefers Python');
  await overlay.locator('.settings-memory-add-form button[type="submit"]').click();
  await expect(memory).toContainText('prefers Python');
  await expect.poll(() => memoryRequests.some((request) => request.method === 'PATCH')).toBe(true);
  expect(memoryRequests.find((request) => request.method === 'PATCH')?.body).toEqual({
    text: 'preference: prefers Python',
  });

  await overlay.locator('#settingsCloseBtn').click();
  await page.reload();
  await waitForAppShell(page);
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem('socrates-memory-store') || '[]').find(
          (item) => item.key === 'preference',
        ),
      ),
    )
    .toEqual({
      id: serverMemoryId,
      key: 'preference',
      value: 'prefers Python',
      createdAt: expect.any(Number),
      updatedAt: expect.any(Number),
    });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const reloadedOverlay = page.locator('#settingsPage');
  await reloadedOverlay.locator('.settings-nav [data-section="personalization"]').click();
  await expect(reloadedOverlay.locator('.settings-memory-item')).toContainText('prefers Python');

  await reloadedOverlay.locator('.settings-memory-item .settings-memory-del-btn').click();
  await expect(reloadedOverlay.locator('.settings-memory-item')).toHaveCount(0);
  await expect
    .poll(() => memoryRequests.filter((request) => request.method === 'DELETE').length)
    .toBe(1);
  expect(memoryRequests.find((request) => request.method === 'DELETE')?.url).toContain(
    serverMemoryId,
  );

  await reloadedOverlay.locator('.settings-memory-key-input input').fill('clear-target');
  await reloadedOverlay.locator('.settings-memory-val-input input').fill('remove from all devices');
  await reloadedOverlay.locator('.settings-memory-add-form button[type="submit"]').click();
  await expect(reloadedOverlay.locator('.settings-memory-item')).toContainText('clear-target');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('socrates-memory-store') || '[]').find(
            (item) => item.key === 'clear-target',
          )?.id,
      ),
    )
    .toBe(serverMemoryId);
  await reloadedOverlay.getByRole('button', { name: 'Clear all', exact: true }).click();
  const memoryConfirm = page.getByRole('alertdialog', { name: 'Clear all memories?' });
  await expect(memoryConfirm).toBeVisible();
  await memoryConfirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(reloadedOverlay.locator('.settings-memory-item')).toHaveCount(0);
  await expect
    .poll(() => memoryRequests.filter((request) => request.method === 'DELETE').length)
    .toBe(2);

  // Close via the React close button.
  await reloadedOverlay.locator('#settingsCloseBtn').click();
  await expect(reloadedOverlay).toBeHidden();
});

test('all settings categories render their own pane and mobile search reaches hidden categories', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();
  const sections = [
    ['general', 'General'],
    ['display', 'Display'],
    ['notifications', 'Notifications'],
    ['personalization', 'Personalization'],
    ['models', 'Models & voice'],
    ['apps', 'Apps & connections'],
    ['data', 'Data controls'],
    ['account', 'Account'],
  ];
  for (const [key, title] of sections) {
    await overlay.locator(`.settings-nav [data-section="${key}"]`).click();
    await expect(overlay.locator('.settings-pane:visible h2')).toHaveText(title);
  }

  await page.setViewportSize({ width: 390, height: 620 });
  await overlay.locator('#settingsMobileBack').click();
  const search = overlay.getByRole('searchbox', { name: 'Search settings' });
  await expect(search).toBeInViewport();
  // Measure the fixed search field after the navigation entrance settles,
  // so the scroll check doesn't compare two frames of the shared animation.
  await expect
    .poll(() =>
      overlay
        .locator('.settings-nav')
        .evaluate((nav) =>
          nav.getAnimations().every((animation) => animation.playState === 'finished'),
        ),
    )
    .toBe(true);
  const searchBounds = await search.boundingBox();
  const categoryList = overlay.locator('.settings-category-list');
  const scrollTop = await categoryList.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return element.scrollTop;
  });
  expect(scrollTop).toBeGreaterThan(0);
  expect(await search.boundingBox()).toEqual(searchBounds);
  const categories = overlay.locator('.settings-nav-categories');
  await expect(overlay.locator('.settings-nav')).toBeVisible();
  await expect(overlay.locator('.settings-body')).toBeHidden();
  expect(await categories.evaluate((element) => getComputedStyle(element).flexDirection)).toBe(
    'column',
  );
  expect(await categories.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  await expect(overlay.locator('.settings-nav [data-section]')).toHaveCount(8);
  await overlay.locator('.settings-nav [data-section="general"]').click();
  await expect(overlay.locator('.settings-body')).toBeVisible();
  await overlay.locator('#settingsMobileBack').click();
  await expect(overlay.locator('.settings-nav')).toBeVisible();
  const accountTab = overlay.locator('.settings-nav [data-section="account"]');
  await expect(accountTab).toHaveCount(1);
  await expect(accountTab).toHaveClass(/settings-index-identity/);
  await expect(accountTab.locator('.settings-identity-avatar')).toBeVisible();
  await expect(overlay.locator('.settings-index-group-label')).toHaveCount(3);
  expect((await search.boundingBox()).y).toBeGreaterThan((await accountTab.boundingBox()).y);
  await expect(
    overlay.locator('.settings-index-group .settings-category-description').first(),
  ).toBeHidden();
  await accountTab.click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('Account');
  await overlay.locator('#settingsMobileBack').click();
  await expect(accountTab).toBeFocused();
  await search.click();
  await expect(search).toBeFocused();
  await search.pressSequentially('content width');
  await expect(search).toHaveValue('content width');
  await expect(overlay.locator('.settings-nav [data-section]')).toHaveCount(1);
  await search.fill('字号');
  await expect(overlay.locator('.settings-nav [data-section]')).toHaveCount(1);
  await expect(overlay.locator('.settings-nav [data-section="display"]')).toBeVisible();
  await expect(overlay.locator('.settings-body')).toBeHidden();
  await overlay.locator('.settings-nav [data-section="display"]').click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('Display');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('model provider actions stay inside the settings pane on mobile', async ({ page }) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await page.setViewportSize({ width: 390, height: 844 });
  await overlay.locator('.settings-nav [data-section="models"]').click();
  await addPreset(overlay);
  const back = overlay.getByRole('button', { name: 'Back to providers' });
  if (await back.isVisible()) await back.click();
  const bounds = await overlay.locator('.settings-body').evaluate((element) => {
    const body = element.getBoundingClientRect();
    const controls = Array.from(
      element.querySelectorAll('#addProviderBtn, #saveSettingsBtn, #clearSettingsBtn'),
    );
    const buttons = controls.map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    });
    return { bodyLeft: body.left, bodyRight: body.right, buttons };
  });
  for (const button of bounds.buttons) {
    expect(button.left).toBeGreaterThanOrEqual(bounds.bodyLeft);
    expect(button.right).toBeLessThanOrEqual(bounds.bodyRight);
  }
});

test('model detail opens directly on mobile and returns through the settings index', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overlay = page.locator('#settingsPage');
  const back = overlay.locator('#settingsMobileBack');
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(overlay).toBeVisible();
  await overlay.locator('.settings-nav [data-section="models"]').click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('Models & voice');
  await expect(overlay.locator('#addProviderBtn')).toBeVisible();
  await expect(back).toBeVisible();
  await expect(overlay.locator('.settings-pane:visible')).toHaveCount(1);
  await back.click();
  /* Returning from a category keeps search above the list. */
  await expect(overlay.locator('.settings-index-group')).toHaveCount(3);
  const search = overlay.getByRole('searchbox', { name: 'Search settings' });
  await search.click();
  await expect(search).toBeFocused();
  await search.fill('no matching category');
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
});

test('account menu opens personalization and returns focus to the account trigger', async ({
  page,
}) => {
  const trigger = page.locator('.sidebar-account-trigger');
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Personalization', exact: true }).click();
  const overlay = page.locator('#settingsPage');
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('Personalization');
  await expect(overlay.locator('.settings-pane:visible')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('General');
});

test('display settings persist text size, content width, grid, and background colors', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await overlay.locator('.settings-nav [data-section="display"]').click();

  const fontGroup = overlay.locator('.settings-choice--segmented').filter({ hasText: 'Text size' });
  await fontGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }).click();
  const widthGroup = overlay
    .locator('.settings-choice--segmented')
    .filter({ hasText: 'Content width' });
  await widthGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }).click();
  for (const group of [fontGroup, widthGroup]) {
    const tabs = group.locator('.ui-quiet-segmented[data-slot="toggle-group"]');
    await expect(tabs).toBeVisible();
    const selected = tabs.locator('[data-slot="toggle-group-item"][aria-checked="true"]');
    await expect(selected).toHaveCount(1);
    const geometry = await selected.evaluate((element) => ({
      radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
      height: element.getBoundingClientRect().height,
    }));
    await expect(tabs).toHaveAttribute('data-pill', '');
    expect(geometry.height).toBeGreaterThan(0);
    expect(geometry.radius).toBeGreaterThanOrEqual(geometry.height / 2);
    await selected.click();
    await expect(selected).toHaveCount(1);
  }
  await expect
    .poll(() =>
      page.evaluate(() => ({
        font: getComputedStyle(document.documentElement)
          .getPropertyValue('--app-font-scale')
          .trim(),
        width: getComputedStyle(document.documentElement)
          .getPropertyValue('--app-width-scale')
          .trim(),
      })),
    )
    .toEqual({ font: '1.375', width: '1.7' });

  const grid = overlay.getByRole('switch', { name: 'Conversation grid' });
  await expect(grid).toBeVisible();
  await expect(grid.locator('span').first()).toBeVisible();
  await overlay.getByText('Conversation grid', { exact: true }).click();
  await expect(grid).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-show-grid', 'true');
  await grid.press('Space');
  await expect(grid).not.toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-show-grid', 'false');
  await grid.press('Space');
  await expect(grid).toBeChecked();

  const colors = overlay.locator('.settings-bg-pickers input[type="color"]');
  await colors.nth(0).evaluate((input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await colors.nth(1).evaluate((input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#eeeeee');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('socrates-display') || '{}')))
    .toMatchObject({
      font: 1.375,
      width: 1.7,
      showGrid: true,
      darkBg: '#123456',
      lightBg: '#eeeeee',
    });

  const resetButtons = overlay.getByRole('button', { name: 'Reset', exact: true });
  await resetButtons.nth(0).click();
  await resetButtons.nth(1).click();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('socrates-display') || '{}')))
    .toMatchObject({ darkBg: '', lightBg: '' });

  await overlay.locator('#settingsCloseBtn').click();
  await expect(overlay).toBeHidden();
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(grid).toBeChecked();
  await expect(
    fontGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    widthGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }),
  ).toHaveAttribute('aria-checked', 'true');

  await page.reload();
  await waitForAppShell(page);
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await overlay.locator('.settings-nav [data-section="display"]').click();
  await expect(grid).toBeChecked();
  await expect(
    fontGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    widthGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^XL$/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-show-grid', 'true');

  const fontM = fontGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^M$/ });
  const fontL = fontGroup.locator('[data-slot="toggle-group-item"]').filter({ hasText: /^L$/ });
  await fontM.focus();
  await expect(fontM).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(fontL).toBeFocused();
  await page.keyboard.press('Space');
  await expect(fontL).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--app-font-scale').trim(),
      ),
    )
    .toBe('1.25');
});

test('custom instructions save once after typing and sync through the account endpoint', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.method() !== 'PATCH' || !/\/api\/(?:v2\/)?users\/me(?:\?|$)/.test(request.url()))
      return;
    requests.push({ url: request.url(), body: request.postDataJSON() });
  });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await overlay.locator('.settings-nav [data-section="personalization"]').click();
  const instructions = overlay.locator('#settings-custom-instructions');
  await instructions.fill('Draft one');
  await instructions.fill('Use concise examples and clear steps.');
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(1);
  expect(new URL(requests[0].url).pathname).toMatch(/\/api\/(?:v2\/)?users\/me$/);
  expect(requests[0].body).toEqual({
    customInstructions: '[How to respond]\nUse concise examples and clear steps.',
  });
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('socrates-custom-instructions') || '{}').response,
      ),
    )
    .toBe('Use concise examples and clear steps.');
  await expect(overlay.locator('.settings-save-error')).toHaveCount(0);
});

test('general and model preferences update the app and sync supported account fields', async ({
  page,
}) => {
  const preferencePatches = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PATCH' &&
      /\/api\/(?:v2\/)?users\/me\/preferences(?:\?|$)/.test(request.url())
    ) {
      preferencePatches.push(request.postDataJSON());
    }
  });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');

  /* The shell ships dark, so the first pick has to leave it and come back:
     selecting the mode already in force is not a preference change. */
  await overlay.locator('.settings-theme-card [data-preview="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  await overlay.locator('.settings-theme-card [data-preview="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await overlay.locator('.settings-general-more summary').click();
  await overlay.locator('.settings-style-card').filter({ hasText: 'Philosophy' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'philosophy');

  await overlay.getByRole('button', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: '中文', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await overlay.locator('.settings-nav [data-section="models"]').click();

  await overlay.locator('[data-settings-id="settings-voice-language"]').click();
  await page.getByRole('option', { name: '中文', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-voice-language')))
    .toBe('zh-CN');
  await overlay.locator('#settings-image-model').fill('gpt-image-2');
  await overlay.getByRole('button', { name: '同步图片模型', exact: true }).click();
  await expect
    .poll(() => preferencePatches.some((patch) => patch.imageModel === 'gpt-image-2'))
    .toBe(true);
  await expect
    .poll(() => preferencePatches.some((patch) => patch.voiceLanguage === 'zh-CN'))
    .toBe(true);
  expect(preferencePatches).toContainEqual({ theme: 'dark' });
  expect(preferencePatches).toContainEqual({ language: 'zh' });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-image-model')))
    .toBe('gpt-image-2');
});

test('settings restore server preferences when this browser has no local values', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(overlay.getByRole('button', { name: 'Language', exact: true })).toContainText(
    'English',
  );

  await overlay.locator('.settings-nav [data-section="models"]').click();
  await expect(overlay.locator('#settings-image-model')).toHaveValue('gpt-image-2');
  await expect(
    overlay.getByRole('button', { name: 'Recognition language', exact: true }),
  ).toContainText('English');

  await overlay.locator('.settings-nav [data-section="personalization"]').click();
  await expect(overlay.locator('#settings-custom-instructions')).toHaveValue(
    'Use my saved account instructions.',
  );
});

test('settings utility links reach Plugins and Library, while account actions stay guarded', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' || request.method() === 'DELETE') {
      requests.push({ method: request.method(), url: request.url(), body: request.postDataJSON() });
    }
  });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');

  await overlay.locator('.settings-nav [data-section="apps"]').click();
  await overlay.getByRole('button', { name: 'Manage connections', exact: true }).click();
  await expect(overlay).toBeHidden();
  await expect(page.locator('.plugin-directory')).toBeVisible();

  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await overlay.locator('.settings-nav [data-section="data"]').click();
  await overlay.getByRole('button', { name: 'Open Library', exact: true }).click();
  await expect(overlay).toBeHidden();
  await expect(page.locator('.library-directory')).toBeVisible();

  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await overlay.locator('.settings-nav [data-section="account"]').click();
  const displayName = overlay.getByRole('textbox', { name: 'Display name' });
  await displayName.fill('Settings QA learner');
  await displayName.press('Enter');
  await expect
    .poll(
      () =>
        requests.filter(
          (request) => request.method === 'PATCH' && /\/users\/me(?:\?|$)/.test(request.url),
        ).length,
    )
    .toBe(1);
  expect(
    requests.find(
      (request) => request.method === 'PATCH' && /\/users\/me(?:\?|$)/.test(request.url),
    )?.body,
  ).toMatchObject({ displayName: 'Settings QA learner' });

  await overlay
    .locator('.settings-choice')
    .filter({ hasText: 'Token usage' })
    .getByRole('button', { name: 'View' })
    .click();
  await expect(page.locator('#usageOverlay')).toBeVisible();
  await page.locator('#usageOverlay .usage-close').click();
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await overlay.getByRole('searchbox', { name: 'Search settings' }).fill('Archived sessions');
  await expect(overlay.locator('.settings-nav [data-section]')).toHaveCount(1);
  await expect(overlay.locator('.settings-nav [data-section="data"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await overlay
    .locator('.settings-choice')
    .filter({ hasText: 'Archived sessions' })
    .getByRole('button', { name: 'Manage' })
    .click();
  await expect(page.locator('#storageModalOverlay')).toBeVisible();
  await page.locator('#storageModalOverlay').getByRole('button', { name: 'Close' }).click();

  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await overlay.getByRole('searchbox', { name: 'Search settings' }).clear();
  await overlay.locator('.settings-nav [data-section="account"]').click();
  await overlay.getByRole('button', { name: 'Delete account' }).click();
  const deleteConfirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(deleteConfirm).toBeVisible();
  await deleteConfirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(deleteConfirm).toHaveCount(0);
  expect(
    requests.some((request) => request.method === 'DELETE' && /\/auth\/account/.test(request.url)),
  ).toBe(false);
  await expect(overlay).toBeVisible();
});

test('settings and profile are separate routes with browser history', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Account settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.locator('.settings-pane:visible h2')).toHaveText('Account');
  await expect(page.locator('#profilePage')).toBeHidden();
  await page.screenshot({ path: 'test-results/settings-desktop.png' });

  await page.goBack();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator('#profilePage')).toBeVisible();
  await page.goForward();
  await expect(page.locator('#settingsPage')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.locator('.settings-pane:visible h2')).toHaveText('General');
  await page.locator('#settingsCloseBtn').click();
  await expect(page).toHaveURL(/\/profile$/);
});

test('settings owns the whole viewport without the chat shell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const settings = page.locator('#settingsPage');
  await expect(settings).toBeVisible();
  await expect(settings.locator('.account-page-header')).toHaveAttribute(
    'data-page-header-variant',
    'account',
  );
  await expect(settings.locator('[data-page-title]')).toHaveCount(1);
  /* Route activation runs a short FLIP on the shell; measure the settled
     page, not a frame in the middle of that transition. */
  await page.waitForTimeout(350);
  const box = await settings.boundingBox();
  expect(box).not.toBeNull();
  expect(box.x).toBeLessThanOrEqual(1);
  expect(box.y).toBeLessThanOrEqual(1);
  expect(box.width).toBeGreaterThanOrEqual(1439);
  expect(box.height).toBeGreaterThanOrEqual(899);
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#topBar')).toBeHidden();
  const header = settings.locator('.account-page-header');
  await expect(header.getByRole('heading', { name: 'General', exact: true })).toBeVisible();
  const title = await header.getByRole('heading').boundingBox();
  const close = await header.getByRole('button', { name: 'Close settings' }).boundingBox();
  expect(close.x).toBeGreaterThan(title.x);
  await expect(settings.locator('.settings-shell')).toBeVisible();

  /* Keep label/value pairs within a readable column on wide screens. */
  const paneWidth = await settings
    .locator('.settings-pane')
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));
  expect(paneWidth).toBeGreaterThan(480);
  expect(paneWidth).toBeLessThanOrEqual(900);
});

test('settings keeps the focus where the user moved it and hands it back to the trigger on close', async ({
  page,
}) => {
  const trigger = page.locator('#apiSettingsBtn');
  await trigger.click();
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();

  // Move the focus while the deferred initial focus is still pending. Once it
  // lands it must not take the focus back from the control the user picked.
  const nav = overlay.locator('.settings-nav button').first();
  await nav.focus();
  await page.waitForTimeout(250);
  await expect(nav).toBeFocused();

  // Closing returns the focus to the trigger that opened the page.
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('explicit built-in model selection replaces the misleading external API toggle', async ({
  page,
}) => {
  const overlay = await openModelsPane(page);
  await expect(overlay.getByRole('switch', { name: 'Use External API' })).toHaveCount(0);
  await expect(overlay.locator('#providerList')).toBeVisible();
  await overlay.getByRole('button', { name: 'Switch to built-in model' }).click();
  await expect(overlay.locator('.settings-model-hero')).toContainText('Beagle');
  await expect(overlay.locator('#providerList')).toBeVisible();
});

test('clear API settings confirms before clearing provider configuration', async ({ page }) => {
  const overlay = await openModelsPane(page);
  await expect(
    overlay.getByRole('button', { name: 'Clear API settings', exact: true }),
  ).toBeVisible();
  await overlay.locator('#clearSettingsBtn').click();
  const confirmation = page.getByRole('alertdialog', { name: 'Clear API settings?' });
  await expect(confirmation).toBeVisible();
  await confirmation.locator('#confirmOkBtn').click();
  await expect(confirmation).toHaveCount(0);
  await expect(overlay.locator('.settings-model-hero')).toBeVisible();
  await expect(overlay).toBeVisible();
});

/* A provider editor replaces the list, so list actions return through the
   detail back row first. */
async function showProviderList(overlay) {
  const back = overlay.getByRole('button', { name: 'Back to providers' });
  if (await back.isVisible()) await back.click();
}

async function editProvider(overlay, id) {
  const navItem = overlay.locator(`#providerList .provider-card[data-provider-id="${id}"]`);
  await showProviderList(overlay);
  await navItem.click();
  await expect(navItem).toBeHidden();
  await expect(overlay.locator(`#providerList .provider-row[data-id="${id}"]`)).toBeVisible();
}

async function addPreset(overlay, preset = 'deepseek') {
  await showProviderList(overlay);
  await overlay.locator('#addProviderBtn').click();
  await overlay.locator(`#settings-provider-catalogue [data-preset="${preset}"]`).click();
}

test('preset provider catalogue searches and displays real brand marks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });

  // The real model chooser and the Settings list, detail, and catalogue
  // should all use the same local brand marks, not generic model symbols.
  await page.locator('#effortTrigger').click();
  const pop = page.locator('.chat-config-pop');
  const option = pop.getByRole('option', { name: /^First provider/ });
  const modelMark = option.locator('img');
  await expect(option.locator('.chat-config-selection-mark')).toBeVisible();
  await expect(option.locator('.ui-group-row-leading')).toHaveCSS('width', '20px');
  await expect(modelMark).toHaveAttribute('src', '/provider-marks/deepseek-dark.svg');
  await expect
    .poll(() => modelMark.evaluate((img) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#composerRoot .rich-composer-editor').focus();
  await page.locator('#effortTrigger').click();
  // A phone opens the effort panel first; its header links on to the model
  // rows, which is where the brand mark has to resolve too.
  await pop.getByRole('button', { name: 'Medium · Models' }).click();
  await expect(modelMark).toHaveAttribute('src', '/provider-marks/deepseek-dark.svg');
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);

  const overlay = await openModelsPane(page);
  await expect(
    overlay.locator('.provider-card[data-provider-id="provider-one"] img'),
  ).toHaveAttribute('src', '/provider-marks/deepseek-dark.svg');
  await editProvider(overlay, 'provider-one');
  await expect(overlay.locator('.provider-row[data-id="provider-one"] img')).toHaveAttribute(
    'src',
    '/provider-marks/deepseek-dark.svg',
  );

  const directory = overlay.locator('#settings-provider-catalogue');
  const verifyMarks = async (suffix) => {
    await expect(directory.locator('[data-preset] img')).toHaveCount(PROVIDER_PRESETS.length);
    await expect
      .poll(() =>
        directory.locator('[data-preset] img').evaluateAll((images) =>
          images.map((image) => {
            const url = new URL(image.currentSrc || image.src);
            return [
              image.dataset.providerMark,
              url.origin === location.origin && image.complete && image.naturalWidth > 0
                ? url.pathname
                : null,
            ];
          }),
        ),
      )
      .toEqual(
        PROVIDER_PRESETS.map(({ id }) => [
          id,
          `/provider-marks/${id.replace(/-intl$/, '')}${suffix}.svg`,
        ]),
      );
  };
  await showProviderList(overlay);
  await overlay.locator('#addProviderBtn').click();
  await verifyMarks('-dark');
  await directory.getByRole('searchbox').press('Escape');
  await overlay.locator('#settingsMobileBack').click();
  await overlay.locator('.settings-nav [data-section="general"]').click();
  await overlay.locator('.settings-theme-card [data-preview="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  await overlay.locator('#settingsMobileBack').click();
  await overlay.locator('.settings-nav [data-section="models"]').click();
  await overlay.locator('#addProviderBtn').click();
  await verifyMarks('');
  const search = directory.getByRole('searchbox', { name: 'Search providers' });
  await expect(search).toBeFocused();
  await search.fill('openrouter');
  await expect(directory.locator('[data-preset]')).toHaveCount(1);
  await search.press('Escape');
  await expect(directory).toBeHidden();
  await expect(overlay.locator('#addProviderBtn')).toBeFocused();
  await addPreset(overlay, 'openrouter');
  const editor = overlay.locator('.provider-row[data-id^="new-"]');
  await expect(editor.locator('[data-provider-mark="openrouter"]')).toBeVisible();
  await expect(editor.locator('input[data-field="url"]')).toHaveCount(0);
});

test('retired provider remains removable but cannot be edited or activated', async ({ page }) => {
  const overlay = await openModelsPane(page);
  await editProvider(overlay, 'retired');
  const row = overlay.locator('.provider-row[data-id="retired"]');
  await expect(row).toContainText('This endpoint is no longer supported.');
  await expect(row.locator('input, [role="radio"]')).toHaveCount(0);
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(row).toHaveCount(0);
});

test('React-owned provider rows stay synchronized with provider configuration', async ({
  page,
}) => {
  const overlay = await openModelsPane(page);

  // With no custom provider, the built-in model is the provider-list empty state.
  const builtInRow = overlay.locator('.settings-model-hero');
  await expect(builtInRow).toBeVisible();

  // The provider service adds a typed store entry; React paints the new editable row.
  await addPreset(overlay);
  const firstNewRow = overlay.locator('#providerList .provider-row[data-id^="new-"]').first();
  await expect(firstNewRow).toBeVisible();
  await expect(firstNewRow.locator('input[data-field="label"]')).toHaveValue('DeepSeek');
  await expect(firstNewRow.locator('input[data-field="key"]')).toBeFocused();
  const advanced = firstNewRow.locator('.provider-advanced');
  await expect(advanced).not.toHaveAttribute('open', '');
  await expect(advanced.locator('[data-field="vision"]')).toBeHidden();
  await advanced.locator('summary').click();
  await expect(advanced.locator('[data-field="vision"]')).toBeVisible();
  await advanced.locator('summary').click();
  const firstProviderId = await firstNewRow.getAttribute('data-id');
  const firstProviderRow = overlay.locator(
    `#providerList .provider-row[data-id="${firstProviderId}"]`,
  );
  await firstNewRow.locator('input[data-field="label"]').fill('React-owned provider');
  await expect(firstNewRow.locator('input[data-field="label"]')).toHaveValue(
    'React-owned provider',
  );
  await firstNewRow.locator('input[data-field="key"]').fill('test-secret-value');
  await expect(firstNewRow.locator('input[data-field="key"]')).toHaveValue('test-secret-value');
  expect(await page.evaluate(() => 'apiConfig' in window)).toBe(false);
  expect(await page.evaluate(() => 'renderProviderList' in window)).toBe(false);

  // Second add: appends another row (custom rows grow 1 -> 2).
  await addPreset(overlay);
  await expect(overlay.locator('#providerList .provider-row[data-id^="new-"]')).toHaveCount(2);
  await editProvider(overlay, firstProviderId);

  await expect(firstProviderRow.locator('.provider-active-btn')).toHaveCount(0);
  await firstProviderRow.locator('.provider-del').click();
  await expect(firstProviderRow).toHaveCount(0);
});

test('provider navigation keeps drafts when switching between the list and editor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const overlay = await openModelsPane(page);
  await addPreset(overlay);
  const first = overlay.locator('#providerList .provider-row[data-id^="new-"]').first();
  const firstId = await first.getAttribute('data-id');
  await first.locator('input[data-field="label"]').fill('Draft A');
  await first.locator('input[data-field="key"]').fill('unsaved-key-a');

  await addPreset(overlay);
  const second = overlay.locator('#providerList .provider-row[data-id^="new-"]').last();
  const secondId = await second.getAttribute('data-id');
  await second.locator('input[data-field="label"]').fill('Draft B');
  await second.locator('input[data-field="key"]').fill('unsaved-key-b');

  await editProvider(overlay, firstId);
  await expect(first.locator('input[data-field="key"]')).toHaveValue('unsaved-key-a');
  await editProvider(overlay, secondId);
  await expect(second.locator('input[data-field="key"]')).toHaveValue('unsaved-key-b');

  await expect(overlay.locator('.provider-workbench-nav')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(overlay.locator('.provider-workbench-detail')).toBeVisible();
  await editProvider(overlay, firstId);
  await expect(first.locator('input[data-field="key"]')).toHaveValue('unsaved-key-a');
});

test('provider save submits the configured fields and secret to the API', async ({ page }) => {
  const overlay = await openModelsPane(page);
  await addPreset(overlay);
  const row = overlay.locator('#providerList .provider-row[data-id^="new-"]').first();
  await row.locator('input[data-field="label"]').fill('Saved provider');
  await expect(row.locator('input[data-field="url"]')).toHaveCount(0);
  await row.locator('input[data-field="model"]').fill('model-v1');
  await row.locator('input[data-field="key"]').fill('secret-value-123');
  const requestPromise = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().includes('/api-key'),
  );
  await overlay.locator('#saveSettingsBtn').click();
  const request = await requestPromise;
  expect(request.postDataJSON()).toMatchObject({
    label: 'Saved provider',
    providerId: 'deepseek',
    model: 'model-v1',
    key: 'secret-value-123',
  });
  expect(request.postDataJSON()).not.toHaveProperty('url');
  await expect
    .poll(() => page.evaluate(() => 'apiConfig' in window || 'renderProviderList' in window))
    .toBe(false);
});

test('provider update patches existing fields and a replacement key', async ({ page }) => {
  const overlay = await openModelsPane(page);
  await editProvider(overlay, 'provider-one');
  const row = overlay.locator('#providerList .provider-row[data-id="provider-one"]');
  await row.locator('input[data-field="label"]').fill('Updated provider');
  await row.locator('input[data-field="model"]').fill('updated-model');
  await row.locator('input[data-field="key"]').fill('replacement-secret-123');
  await page.route(/\/api\/(v2\/)?api-key\/provider-one(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    });
  });
  const patch = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' &&
      /\/api\/(v2\/)?api-key\/provider-one(?:\?|$)/.test(request.url()),
  );

  await overlay.locator('#saveSettingsBtn').click();

  const payload = (await patch).postDataJSON();
  expect(payload).toMatchObject({
    label: 'Updated provider',
    model: 'updated-model',
    key: 'replacement-secret-123',
  });
  expect(payload).not.toHaveProperty('url');
  expect(payload).not.toHaveProperty('providerId');
  await expect(row.locator('input[data-field="label"]')).toHaveValue('Updated provider');
});

test('provider validation errors render from React-owned state', async ({ page }) => {
  const overlay = await openModelsPane(page);
  await addPreset(overlay);
  const row = overlay.locator('#providerList .provider-row[data-id^="new-"]').first();
  await expect(row).toBeVisible();
  await row.locator('input[data-field="model"]').fill('deepseek-chat');
  await row.locator('input[data-field="key"]').fill('short');
  await overlay.locator('#saveSettingsBtn').click();
  await expect(row.locator('[data-slot="field-error"]')).toContainText(
    'Enter an API key of at least 8 characters.',
  );
});

test('provider activation failure restores the previous active selection', async ({ page }) => {
  const overlay = await openModelsPane(page);
  const first = overlay.locator('#providerList .provider-row[data-id="provider-one"]');
  const second = overlay.locator('#providerList .provider-row[data-id="provider-two"]');
  const firstActive = first.locator('.provider-active-btn [role="radio"]');
  const secondActive = second.locator('.provider-active-btn [role="radio"]');
  await expect(firstActive).toHaveAttribute('aria-checked', 'true');
  await page.route(/\/api\/(v2\/)?api-key\/provider-two(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'activation unavailable' }),
    });
  });

  await editProvider(overlay, 'provider-two');
  await second.locator('.provider-active-btn').click();

  await expect(firstActive).toHaveAttribute('aria-checked', 'true');
  await expect(secondActive).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.locator('.msg-toast').filter({ hasText: 'Failed to activate provider' }),
  ).toBeVisible();
});

test('provider save keeps successful rows when another provider request fails', async ({
  page,
}) => {
  const overlay = await openModelsPane(page);
  await addPreset(overlay);
  await addPreset(overlay);
  const rows = overlay.locator('#providerList .provider-row[data-id^="new-"]');
  await expect(rows).toHaveCount(2);
  for (const [index, label] of ['Saved row', 'Failed row'].entries()) {
    const row = rows.nth(index);
    const id = await row.getAttribute('data-id');
    await editProvider(overlay, id);
    await row.locator('input[data-field="label"]').fill(label);
    await row.locator('input[data-field="model"]').fill(`model-${index}`);
    await row.locator('input[data-field="key"]').fill(`secret-value-${index}-123`);
  }
  await page.route(/\/api\/(v2\/)?api-key(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    const body = route.request().postDataJSON();
    if (body.label === 'Failed row') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'provider unavailable' }),
      });
      return;
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'provider-saved' }),
    });
  });

  await overlay.locator('#saveSettingsBtn').click();

  await editProvider(overlay, 'provider-saved');
  await expect(overlay.locator('#providerList .provider-row[data-id^="new-"]')).toHaveCount(1);
  await expect(
    page.locator('.msg-toast').filter({ hasText: 'Saved 1 provider(s), but 1 failed' }),
  ).toBeVisible();
});

test('settings mounts only visited categories and preserves provider drafts across navigation and reopen', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(overlay.locator('.settings-pane:visible')).toHaveCount(1);
  await expect(overlay.locator('.settings-pane h2')).toHaveText('General');
  await expect(overlay.locator('#providerList')).toHaveCount(0);
  await overlay.locator('[data-section="models"]').click();
  await addPreset(overlay);
  const draft = overlay.locator('.provider-row[data-id^="new-"] input[data-field="label"]').first();
  await draft.fill('Keep this draft');
  await overlay.locator('[data-section="general"]').click();
  await expect(overlay.locator('.settings-pane')).toHaveCount(2);
  await expect(draft).toBeHidden();
  await overlay.locator('[data-section="models"]').click();
  await expect(draft).toHaveValue('Keep this draft');
  await overlay.locator('#settingsCloseBtn').click();
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(draft).toBeVisible();
  await expect(draft).toHaveValue('Keep this draft');
  await overlay.locator('.settings-nav input').fill('Account');
  /* The category hit plus the persistent account footer row. */
  await expect(overlay.locator('.settings-nav button')).toHaveCount(2);
  await expect(overlay.locator('.settings-nav button .settings-category-name')).toHaveText(
    'Account',
  );
});

test('settings category load failure stays local and can be retried', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const report = JSON.parse(
    readFileSync(
      resolve(
        import.meta.dirname,
        process.env.SOCRATES_E2E_DIST || '../dist',
        '.vite/entry-graph.json',
      ),
      'utf8',
    ),
  );
  const pane = report.modules.find(
    (module) => module.id === 'src/react/settings/DisplaySettingsPane.tsx',
  );
  let failures = 0;
  await page.route(`**/${pane.chunk}*`, async (route) => {
    failures++;
    await route.abort('failed');
  });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await overlay.locator('[data-section="display"]').click();
  await expect(overlay.getByRole('alert')).toContainText('Could not load this category');
  expect(failures).toBeGreaterThan(0);
  await overlay.locator('[data-section="general"]').click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('General');
  await overlay.locator('[data-section="display"]').click();
  await overlay.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect.poll(() => failures).toBeGreaterThan(1);
  await expect(overlay.getByRole('alert')).toBeVisible();
  await page.unroute(`**/${pane.chunk}*`);
  await overlay.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(overlay.locator('.settings-pane:visible h2')).toHaveText('Display');
  await expect(overlay.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
});

test('wide settings keeps a readable form width and announces one empty search state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  const pane = overlay.locator('.settings-pane:visible');
  await expect(pane.getByRole('button', { name: 'Language', exact: true })).toBeVisible();
  expect((await pane.boundingBox()).width).toBeLessThanOrEqual(860);
  await overlay.getByRole('searchbox', { name: 'Search settings' }).fill('no such preference');
  await expect(
    overlay.getByRole('status').filter({ hasText: 'No matching settings.' }),
  ).toHaveCount(1);
  await expect(pane).toHaveCount(0);
});

test('redesigned settings navigation and preference rows fit desktop and phone', async ({
  page,
}) => {
  const overlay = page.locator('#settingsPage');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(overlay.locator('.settings-index-group-label')).toHaveCount(3);
  await expect(overlay.locator('.settings-nav [data-section="general"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(overlay.locator('.settings-pane:visible h2')).toBeVisible();
  await page.screenshot({
    path: 'test-results/settings-redesign-desktop.png',
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 360, height: 780 });
  const back = overlay.locator('#settingsMobileBack');
  if (await back.isVisible()) await back.click();
  await expect(overlay.locator('.settings-nav')).toBeVisible();
  await expect(overlay.locator('.settings-index-group-label')).toHaveCount(3);
  const general = overlay.locator('.settings-nav [data-section="general"]');
  await expect(general).toHaveCSS('min-height', '52px');
  await expect(overlay.locator('.settings-theme-card').first()).toBeHidden();
  await general.click();
  await expect(overlay.locator('#settingsTitle')).toHaveText('General');
  await expect(back).toBeVisible();
  await overlay.locator('.settings-theme-card [data-preview="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(overlay).toHaveCSS('background-color', 'rgb(13, 13, 13)');
  await expect(overlay.locator('.settings-general .settings-section-body')).toHaveCSS(
    'background-color',
    'rgb(33, 33, 33)',
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: 'test-results/settings-redesign-mobile.png',
    animations: 'disabled',
  });
});

test('settings preference controls use the shared control radius and reachable switches', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  const select = overlay.getByRole('button', { name: 'Language', exact: true });
  await expect(select).toBeVisible();
  const selectGeometry = await select.evaluate((node) => ({
    radius: parseFloat(getComputedStyle(node).borderTopLeftRadius),
    height: node.getBoundingClientRect().height,
  }));
  /* A rendered preference shares the 10px control radius; only the switch
     stays capsule-shaped. */
  expect(selectGeometry.radius).toBe(10);
  expect(selectGeometry.radius).toBeLessThan(selectGeometry.height / 2);
  await select.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('Escape');
  const toggle = overlay.locator('#settings-show-math');
  await expect(toggle).toBeVisible();
  const isCapsule = (node) => {
    const { height } = node.getBoundingClientRect();
    return parseFloat(getComputedStyle(node).borderTopLeftRadius) >= height / 2;
  };
  expect(await toggle.evaluate(isCapsule)).toBe(true);
  const thumb = toggle.locator('span').first();
  await expect(thumb).toBeVisible();
  const [trackRect, thumbRect] = await Promise.all([toggle.boundingBox(), thumb.boundingBox()]);
  expect(thumbRect.x).toBeGreaterThanOrEqual(trackRect.x);
  expect(thumbRect.x + thumbRect.width).toBeLessThanOrEqual(trackRect.x + trackRect.width);
  await page.setViewportSize({ width: 320, height: 640 });
  const generalCategory = overlay.locator('.settings-nav [data-section="general"]');
  if (await generalCategory.isVisible()) await generalCategory.click();
  await expect(toggle).toBeVisible();
  await expect
    .poll(() => toggle.evaluate((node) => node.offsetWidth / node.offsetHeight))
    .toBeGreaterThan(1);
});

test('desktop settings shares the chat canvas and header rhythm with aligned category glyphs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const panel = page.locator('#settingsPage .settings-page');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveCSS('max-width', '1040px');
  await expect(panel).toHaveCSS('box-shadow', 'none');
  await expect(panel.locator('.account-page-header')).toHaveCSS('height', '52px');
  const search = panel.getByRole('searchbox', { name: 'Search settings' });
  await expect(search).toHaveCSS('border-width', '0px');
  await expect(search).toHaveCSS('box-shadow', 'none');
  await expect(panel.locator('.ui-page-search')).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await search.focus();
  await expect(search).toHaveCSS('box-shadow', 'none');
  const row = panel.locator('.settings-nav-item[data-section="general"]');
  const glyph = row.locator('.settings-category-icon svg');
  const [r, g] = await Promise.all([row.boundingBox(), glyph.boundingBox()]);
  expect(g.width).toBe(20);
  expect(g.height).toBe(20);
  expect(Math.abs(r.y + r.height / 2 - g.y - g.height / 2)).toBeLessThanOrEqual(1);
  await expect(panel.locator('.settings-index-group-label')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/settings-web.png' });
});

test('settings follows the shell breakpoint at 768 and 769 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  const nav = overlay.locator('.settings-nav');
  const body = overlay.locator('.settings-body');
  await expect(nav).toBeVisible();
  await expect(body).toBeHidden();
  await expect(nav).toHaveCSS('animation-name', 'ui-surface-enter');
  await expect(nav).toHaveCSS('--ui-surface-enter-offset', '-6px');
  await nav.locator('[data-section="general"]').click();
  await expect(nav).toBeHidden();
  await expect(body).toBeVisible();
  await expect(body).toHaveCSS('animation-name', 'ui-surface-enter');
  await expect(body).toHaveCSS('--ui-surface-enter-offset', '8px');
  await expect(overlay.locator('.settings-pane:visible')).toHaveCSS('animation-name', 'none');
  expect(await overlay.evaluate((host) => host.getAnimations().length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(body).toHaveCSS('animation-name', 'none');
  await expect(overlay.locator('#settingsMobileBack')).toBeVisible();
  await page.setViewportSize({ width: 769, height: 900 });
  await expect(nav).toBeVisible();
  await expect(body).toBeVisible();
  await expect(overlay.locator('#settingsMobileBack')).toBeHidden();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
});

test('General settings switches conversation formulas to source and remembers the preference', async ({
  page,
}) => {
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const toggle = page.getByRole('switch', { name: 'Show math formulas' });
  await expect(toggle).toBeChecked();
  const checkedTrack = await toggle.evaluate((node) => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--switch-track-color-checked)';
    node.appendChild(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  await expect(toggle).toHaveCSS('background-color', checkedTrack);
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-math-presentation', 'source');
  await expect(toggle).not.toBeChecked();
  await gotoAndSettle(page, '/');
  await expect(page.locator('html')).toHaveAttribute('data-math-presentation', 'source');
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-math-presentation', 'typeset');
});

test('desktop settings selected category preserves the row geometry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const nav = page.locator('#settingsPage .settings-nav');
  const general = nav.locator('[data-section="general"]');
  const display = nav.locator('[data-section="display"]');
  await expect(general).toBeVisible();
  const navWidth = await nav.evaluate((node) => node.getBoundingClientRect().width);
  expect(navWidth).toBeCloseTo(239, 0);
  const radius = await display.evaluate((node) => getComputedStyle(node).borderRadius);
  await display.click();
  await expect(display).toHaveAttribute('aria-current', 'page');
  expect(await nav.evaluate((node) => node.getBoundingClientRect().width)).toBeCloseTo(navWidth, 0);
  await expect(page.locator('#settingsPage .settings-pane:visible')).toHaveCSS(
    'animation-name',
    'ui-surface-enter',
  );
  await expect(display).toHaveCSS('border-radius', radius);
  await expect(general).toHaveCSS('border-radius', radius);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await general.click();
  await expect(page.locator('#settingsPage .settings-pane:visible')).toHaveCSS(
    'animation-name',
    'none',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.screenshot({
    path: 'test-results/detail-polish/settings-desktop.png',
    animations: 'disabled',
  });
});

test('mobile general preferences use one continuous settings group', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();
  await overlay.locator('.settings-nav [data-section="general"]').click();
  const group = overlay.locator('.settings-general [data-settings-group]').first();
  await expect(group).toBeVisible();
  const rows = group.locator(':scope > [data-settings-row]');
  /* The color mode moved out of the rows into the theme preview cards. */
  await expect(rows).toHaveCount(2);
  const surface = overlay.locator('.settings-general .settings-section-body').first();
  const geometry = await surface.evaluate((element) => {
    const style = getComputedStyle(element);
    const group = element.querySelector('[data-settings-group]');
    const groupStyle = group ? getComputedStyle(group) : null;
    const last = group?.lastElementChild;
    return {
      radii: [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomRightRadius,
        style.borderBottomLeftRadius,
      ].map((value) => Number.parseFloat(value)),
      borders: [
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ],
      nestedBorder: groupStyle?.borderTopWidth,
      nestedRadius: groupStyle?.borderTopLeftRadius,
      overflow: element.scrollWidth - element.clientWidth,
      lastDivider: last ? getComputedStyle(last).borderBottomWidth : null,
    };
  });
  for (const radius of geometry.radii) expect(radius).toBeGreaterThanOrEqual(24);
  expect(geometry.borders).toEqual(['0px', '0px', '0px', '0px']);
  expect(geometry.nestedBorder).toBe('0px');
  expect(geometry.nestedRadius).toBe('0px');
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(geometry.lastDivider).toBe('0px');
});

test('narrow phone settings controls stay inside their shared row slots', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const panel = page.locator('#settingsPage');
  await expect(panel).toBeVisible();
  await panel.locator('.settings-nav [data-section="display"]').click();
  const controls = panel.locator(
    '.settings-pane:visible .settings-choice--segmented > [data-settings-row-control]',
  );
  await expect(controls).toHaveCount(2);
  for (const control of await controls.all()) {
    const geometry = await control.evaluate((element) => {
      const row = element.closest('[data-settings-row]');
      const bounds = element.getBoundingClientRect();
      const outer = row.getBoundingClientRect();
      return {
        left: bounds.left - outer.left,
        right: outer.right - bounds.right,
        overflow: element.scrollWidth - element.clientWidth,
      };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.right).toBeGreaterThanOrEqual(-1);
    expect(geometry.overflow).toBeLessThanOrEqual(1);
  }
  await expect(panel.locator('#settingsMobileBack')).toBeVisible();
});

test('settings search resets only the newly selected detail pane scroll position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings({ section: 'models' }));
  const overlay = page.locator('#settingsPage');
  const body = overlay.locator('.settings-body');
  await expect(overlay.locator('.settings-pane:visible')).toBeVisible();
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await overlay.getByRole('searchbox', { name: 'Search settings' }).fill('Archived sessions');
  await expect(overlay.locator('.settings-nav [data-section="data"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0);
});

for (const width of [390, 1280]) {
  test(`provider save reveals the first invalid field in a hidden draft at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const overlay = await openModelsPane(page);
    await addPreset(overlay, 'deepseek');
    const draft = overlay.locator('.provider-row[data-id^="new-"]').first();
    await draft.locator('[data-field="label"]').fill('Incomplete connection');
    const key = draft.locator('input[data-field="key"]');
    const model = draft.locator('input[data-field="model"]');
    await key.fill('short');
    await addPreset(overlay, 'openai');
    const current = overlay.locator('.provider-editor:visible');
    const save = overlay.getByRole('button', { name: 'Save providers' });
    // Both are incomplete: fix the one already open before switching editors.
    await save.click();
    await expect(current.locator('input[data-field="key"]')).toBeFocused();
    await expect(current.locator('input[data-field="label"]')).toHaveValue('OpenAI');
    await current.locator('input[data-field="model"]').fill('test-model');
    await current.locator('input[data-field="key"]').fill('example-only');
    let writes = 0;
    page.on('request', (request) => {
      if (/\/api\/(v2\/)?api-key/.test(request.url()) && request.method() !== 'GET') writes++;
    });

    await save.click();
    await expect(key).toBeFocused({ timeout: 3000 });
    await expect(key).toBeInViewport();
    await expect(key).toHaveAccessibleDescription('Enter an API key of at least 8 characters.');
    await key.fill('sample-only');
    await expect(key).toBeFocused();
    await expect(key).not.toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(model).toBeFocused();
    await expect(model).toHaveAccessibleDescription('Enter a model ID.');
    await overlay.getByRole('button', { name: 'Back to providers' }).click();
    await expect(
      overlay.locator('.provider-card').filter({ hasText: 'Incomplete connection' }),
    ).toBeFocused();
    expect(writes).toBe(0);
  });

  test(`saved memory remains readable before deletion at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
    const panel = page.locator('#settingsPage');
    await panel.locator('.settings-nav [data-section="personalization"]').click();
    const key = 'My study preference';
    const value =
      'I prefer to work through an example before reading the solution. ' +
      'When I am stuck, show just the next step, not the final answer. ' +
      'a'.repeat(74);
    await panel.locator('.settings-memory-key-input input').fill(key);
    await panel.locator('.settings-memory-val-input input').fill(value);
    await panel.locator('.settings-memory-add-form button[type="submit"]').click();
    const row = panel.locator('.settings-memory-item').filter({ hasText: key });
    const text = row.locator('.settings-memory-val');
    const remove = row.getByRole('button', { name: 'Delete memory' });
    const geometry = await text.evaluate((el) => ({
      textWidth: el.scrollWidth,
      visibleWidth: el.clientWidth,
      lines: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(geometry.textWidth).toBeLessThanOrEqual(geometry.visibleWidth + 1);
    expect(geometry.lines).toBeGreaterThan(1.5);
    const target = await remove.boundingBox();
    if (width < 769) {
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.width).toBeGreaterThanOrEqual(44);
    }
    await expect(remove).toHaveAccessibleDescription(key + ' ' + value);
    expect(
      await panel.locator('.settings-body').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  });
}
