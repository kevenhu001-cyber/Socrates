// The desktop trigger anchors the model picker. On phones it opens from the composer.
import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAuthedApp(page, {
    lang: 'zh',
    apiKeys: {
      providers: [
        {
          id: 'switcher-first',
          label: 'First model',
          model: 'deepseek-v4',
          url: 'https://api.deepseek.com',
          hasKey: true,
          isActive: true,
          capabilities: { isReasoning: true, supportsInstant: true },
        },
        {
          id: 'switcher-second',
          label: 'Second model',
          model: 'claude-sonnet',
          url: 'https://openrouter.ai/api/v1',
          hasKey: true,
          isActive: false,
          capabilities: { isReasoning: false },
        },
      ],
    },
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
});

test('desktop header has no duplicate model selector; the composer owns model and effort', async ({
  page,
}) => {
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await expect(page.locator('#effortTrigger')).toBeVisible();
  await expect(page.locator('#effortTrigger')).toContainText('First model');
  await expect(page.locator('#effortTrigger')).toContainText('中');
});

test('switcher toggles the configuration anchored menu and closes on outside click', async ({
  page,
}) => {
  const sw = page.locator('#effortTrigger');
  await sw.click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop).toBeVisible();
  await expect(sw).toHaveAttribute('aria-expanded', 'true');
  const [a, b] = await Promise.all([sw.boundingBox(), pop.boundingBox()]);
  expect(Math.abs(b.x + b.width - a.x - a.width)).toBeLessThanOrEqual(1);
  expect(b.y + b.height <= a.y || b.y >= a.y + a.height).toBe(true);

  await sw.click();
  await expect(pop).toHaveCount(0);
  await expect(sw).toHaveAttribute('aria-expanded', 'false');

  await sw.click();
  await expect(pop).toBeVisible();
  await page.locator('#topicTitle').click();
  await expect(pop).toHaveCount(0);
});

test('model trigger and model choices stay in place while pressed', async ({ page }) => {
  for (const locator of [
    page.locator('#effortTrigger'),
    page.getByRole('option', { name: /First model/ }),
  ]) {
    const before = await locator.boundingBox();
    expect(before).not.toBeNull();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    expect(await locator.evaluate((control) => control.matches(':active'))).toBe(true);
    expect(await locator.boundingBox()).toEqual(before);
    await page.mouse.up();
  }
});

test('React model selection updates the composer label', async ({ page }) => {
  const switcher = page.locator('#effortTrigger');
  await expect(page.locator('#effortTrigger')).toContainText('First model');
  await switcher.click();
  const pop = page.locator('.chat-config-pop');
  const filters = pop.getByRole('group', { name: '服务商' });
  await filters.getByRole('button', { name: '全部', exact: true }).click();
  await expect(pop.getByRole('option', { name: 'First model' })).toBeVisible();
  await expect(pop.getByRole('option', { name: 'Second model' })).toBeVisible();
  const provider = filters.getByRole('button', { name: 'OpenRouter' });
  await expect(provider).toHaveText('OpenRouter');
  await provider.click();
  await expect(provider).toHaveAttribute('aria-pressed', 'true');
  await expect(pop.getByRole('option', { name: 'First model' })).toHaveCount(0);
  await pop.getByRole('option', { name: /Second model/ }).click();
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#effortTrigger')).toContainText('Second model');
  await expect(switcher).toHaveAttribute('aria-label', /Second model/);
});

test('phones switch models from the composer and keep the mode tabs centred', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  const modes = page.locator('#topModeSwitch');
  await expect(modes).toBeVisible();
  const tabs = await modes.boundingBox();
  expect(tabs.x + tabs.width / 2).toBeCloseTo(195, 0);

  await page.locator('#composerRoot .rich-composer-editor').focus();
  await page.locator('#effortTrigger').click();
  const pop = page.locator('.chat-config-pop');
  await expect(page.locator('#effortTrigger')).toHaveAccessibleName(/First model/);
  await pop.getByRole('button', { name: '中 · 模型' }).click();
  await pop.getByRole('option', { name: /Second model/ }).click();
  await expect(pop).toBeHidden();
  await expect(page.locator('#effortTrigger')).toHaveAccessibleName(/Second model/);
  await page.locator('#effortTrigger').click();
  await pop.getByRole('button', { name: '中 · 模型' }).click();
  await expect(pop.getByRole('option', { name: /Second model/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(pop.getByRole('button', { name: '管理模型' })).toBeVisible();
  await expect(pop.getByRole('button', { name: /速度/ })).toHaveCount(0);
});

test('answer preferences stay in the panel and sync with the phone trigger', async ({ page }) => {
  const switcher = page.locator('#effortTrigger');
  await switcher.click();
  const pop = page.locator('.chat-config-pop');
  await pop.getByRole('button', { name: /思考强度/ }).click();
  const effort = pop.getByRole('slider', { name: '思考强度' });
  await effort.press('End');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-reasoning-effort')))
    .toBe('high');
  await expect(page.locator('#effortTrigger')).toContainText('高');
  await switcher.click();
  await expect(pop).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const trigger = page.locator('#effortTrigger');
  await expect(trigger).toHaveAccessibleName(/First model/);
  await expect(trigger).toHaveText('思考 · 高');
  await trigger.click();
  await expect(effort).toHaveAttribute('aria-valuetext', '高');
  await pop.getByRole('button', { name: '高 · 模型' }).click();
  await expect(pop.getByRole('option', { name: /First model/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/model-picker-mobile.png', animations: 'disabled' });
});

test('phone model menu stays above the composer after a viewport resize', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#composerRoot .rich-composer-editor').fill('保留草稿');
  const trigger = page.locator('#effortTrigger');
  await trigger.click();
  const pop = page.locator('.chat-config-pop');
  const composer = page.locator('#composerInputWrap');
  await expect(pop.getByRole('slider', { name: '思考强度' })).toBeVisible();
  await pop.getByRole('button', { name: '中 · 模型' }).click();
  await expect(pop.getByRole('option', { name: /First model/ })).toBeVisible();
  for (const height of [844, 600, 500]) {
    await page.setViewportSize({ width: 390, height });
    await expect
      .poll(async () => {
        const [a, b, anchor] = await Promise.all([
          composer.boundingBox(),
          pop.boundingBox(),
          trigger.boundingBox(),
        ]);
        if (!a || !b || !anchor) return false;
        const expectedLeft = Math.max(
          12,
          Math.min(anchor.x + anchor.width - b.width, 378 - b.width),
        );
        return (
          b.y >= 0 &&
          Math.abs(b.x - expectedLeft) <= 1 &&
          b.width <= 256 &&
          b.height <= height * 0.68 + 1 &&
          Math.abs(a.y - b.y - b.height - 8) <= 2
        );
      })
      .toBe(true);
  }
});

test('model menu preserves canonical chevrons, model IDs and selected keyboard focus', async ({
  page,
}) => {
  const trigger = page.locator('#effortTrigger');
  await trigger.focus();
  await trigger.press('Enter');
  const pop = page.locator('.chat-config-pop');
  const active = pop.locator('[role="option"][aria-selected="true"]');
  await expect(active).toBeFocused();
  await expect(active.locator('img')).toHaveAttribute('src', /deepseek(?:-dark)?\.svg$/);
  const geometry = await pop.evaluate((menu) => {
    const selected = menu.querySelector('[role="option"][aria-selected="true"]');
    const divider = menu.querySelector('.chat-config-divider');
    const glyph = menu.querySelector('.chat-config-action-row .ui-group-row-chevron');
    const list = menu.querySelector('.chat-config-model-list');
    return {
      radius: getComputedStyle(menu).borderTopLeftRadius,
      divider: divider?.getBoundingClientRect().height,
      selectedWidth: selected?.getBoundingClientRect().width,
      listWidth: list?.getBoundingClientRect().width,
      menuWidth: menu.getBoundingClientRect().width,
      officialChevron: glyph?.getAttribute('data-icon-source'),
    };
  });
  expect(geometry.radius).toBe('16px');
  expect(geometry.divider).toBeUndefined();
  expect(geometry.menuWidth).toBe(396);
  expect(geometry.selectedWidth).toBeGreaterThanOrEqual((geometry.listWidth ?? 0) - 24);
  expect(geometry.officialChevron).toBe('openai-apps-sdk');
  await expect(pop.getByRole('heading', { name: '模型', exact: true })).toBeAttached();
  await page.screenshot({ path: 'test-results/model-picker-desktop.png', animations: 'disabled' });
  await expect(active).toHaveAccessibleDescription('deepseek-v4');
  /* The second provider's models appear when its filter is selected. */
  await pop.getByRole('button', { name: 'OpenRouter' }).click();
  await expect(pop.getByRole('option', { name: 'Second model' }).locator('img')).toHaveAttribute(
    'src',
    /claude(?:-dark)?\.svg$/,
  );
  await expect(pop.getByRole('option', { name: 'Second model' })).toHaveAccessibleDescription(
    'claude-sonnet',
  );
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('speed opens with the selected option focused and returns to its own row', async ({
  page,
}) => {
  const trigger = page.locator('#effortTrigger');
  const pop = page.locator('.chat-config-pop');
  const speedLink = pop.getByRole('button', { name: /速度/ });
  const speed = pop.getByRole('radiogroup', { name: '速度' });
  await trigger.press('Enter');
  await speedLink.press('Enter');
  await expect(speed.getByRole('radio', { name: '标准' })).toBeFocused();
  await speed.getByRole('radio', { name: '快速' }).click();
  await expect(speed.getByRole('radio', { name: '快速' })).toBeChecked();

  await page.keyboard.press('Escape');
  await expect(speedLink).toBeFocused();
  await expect(speedLink).toContainText('快速');
  await expect(pop.getByRole('option', { name: /First model/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await speedLink.press('Enter');
  await expect(speed.getByRole('radio', { name: '快速' })).toBeFocused();
});

test('model choices do not animate their target geometry, including without motion', async ({
  page,
}) => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    const trigger = page.locator('#effortTrigger');
    await trigger.click();
    const pop = page.locator('.chat-config-pop');
    await expect(pop.getByRole('option', { selected: true })).toBeFocused();
    await expect(pop).toHaveCSS('transform', 'none');
    await expect(pop).toHaveCSS(
      'transition-property',
      reducedMotion === 'reduce' ? 'all' : 'opacity',
    );
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

test('manage models opens settings and provider drafts survive list navigation', async ({
  page,
}) => {
  const theme = page.locator('html');
  if ((await theme.getAttribute('data-mode')) === 'dark')
    await page.locator('#themeToggle').click();
  await expect(theme).toHaveAttribute('data-mode', 'light');
  const trigger = page.locator('#effortTrigger');
  await trigger.click();
  await page.getByRole('button', { name: '管理模型' }).click();
  const settings = page.locator('#settingsPage');
  await expect(settings.locator('.account-page-header h1')).toHaveText('模型与语音');
  await expect(settings.locator('.settings-model-hero')).toContainText('First model');
  await expect(settings.locator('.provider-workbench-detail')).toBeHidden();
  await page.screenshot({
    path: 'test-results/settings-models-desktop.png',
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 390, height: 844 });
  const provider = settings.getByRole('button', { name: /Second model/ });
  await provider.click();
  const detail = settings.locator('.provider-workbench-detail');
  await expect(detail).toBeVisible();
  await expect(provider).toBeHidden();
  const input = detail.locator('.provider-editor:visible input[data-field="label"]');
  await input.fill('Model draft');
  const back = settings.getByRole('button', { name: '返回服务商列表' });
  await page.screenshot({
    path: 'test-results/settings-provider-mobile.png',
    animations: 'disabled',
  });
  await back.click();
  const updated = settings.getByRole('button', { name: /Model draft/ });
  await expect(updated).toBeFocused();
  await updated.click();
  await expect(input).toHaveValue('Model draft');
  await settings.locator('#settingsMobileBack').click();
  await expect(settings.getByRole('searchbox')).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-index-mobile.png', animations: 'disabled' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await settings.locator('#settingsCloseBtn').click();
  await expect(trigger).toBeFocused();
});

test('large model lists support keyboard navigation and filtering by model ID', async ({
  page,
}) => {
  const providers = Array.from({ length: 10 }, (_, index) => ({
    id: `model-${index}`,
    label: `Provider ${index}`,
    model: `family-${index}`,
    url: 'https://api.deepseek.com',
    hasKey: true,
    isActive: index === 0,
  }));
  await page.route(/\/api\/(?:v2\/)?api-key(?:\?|$)/, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { providers } }) : route.fallback(),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#effortTrigger').press('Enter');
  const pop = page.locator('.chat-config-pop');
  const first = pop.getByRole('option', { name: 'Provider 0' });
  await expect(first).toBeFocused();
  await first.press('End');
  await expect(pop.getByRole('option', { name: 'Provider 9' })).toBeFocused();
  await expect(pop.getByRole('button', { name: '管理模型' })).toBeInViewport();

  const search = pop.getByRole('searchbox');
  await search.fill('missing');
  await expect(pop.getByRole('status')).toHaveText('没有匹配的模型。');
  await search.fill('family-4');
  const choice = pop.getByRole('option');
  await expect(choice).toHaveAccessibleName('Provider 4');
  await expect(choice).toHaveAccessibleDescription('DeepSeek · family-4');
  await search.press('Tab');
  await expect(pop.getByRole('button', { name: '清除搜索' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choice).toBeFocused();
  await choice.press('Enter');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#effortTrigger')).toContainText('Provider 4');
});
