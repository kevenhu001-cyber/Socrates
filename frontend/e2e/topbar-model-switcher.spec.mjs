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
  await expect(pop.getByRole('searchbox')).toHaveCount(0);
  await expect(pop.getByRole('option', { name: /^(First|Second) model$/ })).toHaveCount(2);
  await expect(pop.getByRole('option').first()).toHaveAccessibleName('First model');
  await expect(pop.getByRole('option', { name: 'Second model' })).toBeVisible();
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
  await expect(pop.getByRole('button', { name: '回答方式' })).toBeVisible();
  await expect(pop.getByRole('button', { name: /速度/ })).toHaveCount(0);
});

test('answer preferences stay in the panel and sync with the phone trigger', async ({ page }) => {
  const switcher = page.locator('#effortTrigger');
  await switcher.click();
  const pop = page.locator('.chat-config-pop');
  await pop.getByRole('button', { name: '回答方式' }).click();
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
  await expect(trigger).toHaveText('高');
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

test('keyboard can choose a model from another provider and return to the trigger', async ({
  page,
}) => {
  const trigger = page.locator('#effortTrigger');
  await trigger.press('Enter');
  const pop = page.locator('.chat-config-pop');
  const active = pop.getByRole('option', { selected: true });
  await expect(active).toBeFocused();
  const second = pop.getByRole('option', { name: 'Second model' });
  await expect(second).toHaveAccessibleDescription('OpenRouter · claude-sonnet');

  const index = await second.evaluate((row) => [...row.parentElement.children].indexOf(row));
  for (let step = 0; step < index; step += 1) await page.keyboard.press('ArrowDown');
  await expect(second).toBeFocused();
  await second.press('Enter');
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/Second model/);
});

test('response options preserve speed and return focus to the menu', async ({
  page,
}) => {
  const trigger = page.locator('#effortTrigger');
  const pop = page.locator('.chat-config-pop');
  const response = pop.getByRole('button', { name: '回答方式' });
  const speed = pop.getByRole('radiogroup', { name: '速度' });
  await trigger.press('Enter');
  await response.press('Enter');
  await expect(speed.getByRole('radio', { name: '标准' })).toBeChecked();
  await speed.getByRole('radio', { name: '快速' }).click();
  await expect(speed.getByRole('radio', { name: '快速' })).toBeChecked();

  await page.keyboard.press('Escape');
  await expect(response).toBeFocused();
  await expect(pop.getByRole('option', { name: /First model/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await response.press('Enter');
  await expect(speed.getByRole('radio', { name: '快速' })).toBeChecked();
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
  await expect(pop.getByRole('button', { name: '回答方式' })).toBeInViewport();

  const search = pop.getByRole('searchbox');
  await search.fill('missing');
  await expect(pop.getByRole('status')).toHaveText('没有匹配的模型。');
  await search.fill('DeepSeek family-4');
  const info = pop.getByRole('button', { name: '回答方式' });
  await info.click();
  await page.keyboard.press('Escape');
  await expect(info).toBeFocused();
  await expect(search).toHaveValue('DeepSeek family-4');
  const choice = pop.getByRole('option');
  await expect(choice).toHaveAccessibleName('Provider 4');
  await expect(choice).toHaveAccessibleDescription('DeepSeek · family-4');
  await expect(choice.locator('.ui-group-row-description [aria-hidden="true"]')).toHaveText(
    'DeepSeek',
  );
  await search.press('Tab');
  await expect(pop.getByRole('button', { name: '清除搜索' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choice).toBeFocused();
  await choice.press('Enter');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#effortTrigger')).toContainText('Provider 4');
});
