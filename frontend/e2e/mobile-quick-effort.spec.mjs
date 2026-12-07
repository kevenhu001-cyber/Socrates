import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

const first = {
  id: 'effort-first',
  label: 'Reasoning model',
  model: 'effort-test',
  url: 'https://api.openai.com/v1',
  hasKey: true,
  isActive: true,
  capabilities: { isReasoning: true, supportsEffort: true, supportsInstant: false },
};
const other = {
  ...first,
  id: 'effort-second',
  label: 'Direct model',
  model: 'effort-direct',
  isActive: false,
  capabilities: { isReasoning: false, supportsEffort: false, supportsInstant: true },
};

async function home(page, viewport, active = first, extra = [], { includeDirect = true } = {}) {
  await page.setViewportSize(viewport);
  await page.addInitScript((id) => {
    localStorage.setItem('socrates-last-active-id', id);
    localStorage.setItem('socrates-reasoning-effort', 'medium');
  }, active.id);
  await mockAuthedApp(page, {
    lang: 'en',
    apiKeys: {
      providers: [
        { ...first, isActive: active.id === first.id },
        ...(includeDirect ? [{ ...other, isActive: active.id === other.id }] : []),
        ...extra,
      ],
      activeId: active.id,
    },
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
}

test('phone home opens the actual slider first without resizing the composer', async ({ page }) => {
  await home(page, { width: 390, height: 844 });
  const trigger = page.locator('#effortTrigger');
  const editor = page.locator('.rich-composer-editor');
  const frame = page.locator('#topicSetup [data-composer-frame]');
  await expect(trigger).toHaveAccessibleName('Medium · Reasoning model');
  await expect(trigger).toHaveText('Medium');
  const arrow = trigger.locator('[data-ui-icon="chevron-down"]');
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(trigger).toHaveCSS('border-top-width', '0px');
  await expect(arrow).toHaveCount(0);
  const chip = await trigger.boundingBox();
  expect(chip.width).toBeCloseTo(112, 0);
  expect(chip.height).toBeCloseTo(36, 0);
  await editor.fill('This question is still a draft.');
  await editor.blur();
  await expect(trigger).toBeVisible();
  const before = await frame.boundingBox();
  await trigger.focus();
  await trigger.press('Enter');

  const pop = page.locator('.chat-config-pop');
  const slider = pop.getByRole('slider', { name: 'Reasoning effort' });
  await expect(pop).toHaveAttribute('data-effort-quick', 'true');
  await expect(slider).toBeFocused();
  await expect(slider).toHaveAttribute('aria-valuetext', 'Medium');
  await expect(slider).toHaveAttribute('max', '2'); // This model cannot turn thinking off.
  await expect(pop.getByRole('option')).toHaveCount(0);
  const rect = await pop.boundingBox();
  expect(rect.width).toBeLessThanOrEqual(248);
  expect(rect.height).toBeLessThanOrEqual(112);
  expect(rect.y + rect.height).toBeLessThan(before.y);
  expect(await frame.boundingBox()).toEqual(before);
  await slider.press('End');
  await expect(trigger).toHaveText('Thinking');
  await expect(arrow).toBeVisible();
  await expect(trigger).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(trigger).toHaveAccessibleName('Thinking: High · Reasoning model');
  expect((await trigger.boundingBox()).width).toBeCloseTo(chip.width, 0);
  await expect(pop.getByRole('button', { name: 'High · Models' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-reasoning-effort')))
    .toBe('high');
  await slider.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveText('High');
  await expect(arrow).toHaveCount(0);
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(editor).toContainText('This question is still a draft.');
});

test('compact control stays in view and its label opens real model choices', async ({ page }) => {
  await home(page, { width: 320, height: 568 });
  const trigger = page.locator('#effortTrigger');
  const pop = page.locator('.chat-config-pop');
  await trigger.click();
  await expect(pop).toBeInViewport({ ratio: 1 });
  await pop.getByRole('button', { name: 'Medium · Models' }).click();
  await expect(pop.getByRole('option', { name: /Reasoning model/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(pop.getByRole('option', { name: /Direct model/ })).toBeVisible();
  await expect(pop).toHaveAttribute('data-models-quick', 'true');
  await expect(pop.getByRole('button', { name: 'Manage models' })).toBeVisible();
  await expect(pop.getByRole('button', { name: /Speed/ })).toHaveCount(0);
  const bounds = await pop.boundingBox();
  expect(bounds.width).toBeLessThanOrEqual(248);
  expect(bounds.height).toBeLessThanOrEqual(204); // Three choices with 44px touch rows.
  await pop.getByRole('button', { name: 'Reasoning effort', exact: true }).click();
  await expect(pop.getByRole('slider')).toBeVisible();
  await expect(pop).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('#composerMicBtn')).toBeInViewport({ ratio: 1 });
});

test('phone does not offer a fake slider for a model that ignores effort', async ({ page }) => {
  await home(page, { width: 390, height: 844 }, other);
  const trigger = page.locator('#effortTrigger');
  await expect(trigger).toHaveAccessibleName('Direct model');
  await trigger.click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop.getByRole('option', { name: /Direct model/ })).toBeVisible();
  await expect(pop.getByRole('slider')).toHaveCount(0);
  await expect(pop.getByRole('button', { name: /Reasoning effort/ })).toHaveCount(0);
});

test('desktop composer is the only model and effort entry point', async ({ page }) => {
  await home(page, { width: 1440, height: 900 });
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await page.locator('#effortTrigger').click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop.getByRole('option', { name: /Reasoning model/ })).toBeVisible();
  await expect(pop.getByRole('slider')).toHaveCount(0);
  await page.keyboard.press('Escape');
  const effort = page.locator('#effortTrigger');
  await expect(effort).toContainText('Reasoning model');
  await expect(effort).toContainText('Medium');
  await effort.focus();
  await effort.press('Enter');
  await pop.getByRole('button', { name: /Reasoning effort/ }).click();
  await expect(pop.getByRole('slider', { name: 'Reasoning effort' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(effort).toBeFocused();
});

test('idle quick panel meets its chip and uses the licensed interface glyphs', async ({ page }) => {
  await home(page, { width: 390, height: 844 });
  const trigger = page.locator('#effortTrigger');
  const pop = page.getByRole('dialog');
  for (const selector of ['#composerToolsBtn', '#composerMicBtn']) {
    await expect(page.locator(`${selector} svg`).first()).toHaveAttribute(
      'data-icon-source',
      'openai-apps-sdk',
    );
  }
  await trigger.click();
  await expect(pop).toHaveAttribute('data-effort-quick', 'true');
  await expect(trigger.locator('[data-ui-icon="chevron-down"]')).toHaveAttribute(
    'data-icon-source',
    'openai-apps-sdk',
  );
  await expect(pop.getByRole('button', { name: 'Medium · Models' }).locator('svg')).toHaveAttribute(
    'stroke-width',
    '1.25',
  );
  await expect
    .poll(async () => {
      const [chip, panel] = await Promise.all([trigger.boundingBox(), pop.boundingBox()]);
      if (!chip || !panel) return false;
      return (
        Math.abs(chip.y - (panel.y + panel.height) - 8) <= 1 &&
        Math.abs(chip.x + chip.width - (panel.x + panel.width)) <= 1 &&
        panel.width <= 248 &&
        panel.height <= 92
      );
    })
    .toBe(true);
});

test('quick panel exit is inert and closing can be interrupted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await home(page, { width: 390, height: 844 });
  const trigger = page.locator('#effortTrigger');
  await trigger.click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop).toBeVisible();
  await expect(pop.getByRole('slider')).toBeFocused();
  await pop.evaluate(async (node) => {
    await new Promise(requestAnimationFrame);
    await Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {})));
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const exit = await page.locator('[data-effort-exit]').evaluate((node) => ({
    hidden: node.getAttribute('aria-hidden'),
    inert: node.inert,
    pointer: getComputedStyle(node).pointerEvents,
  }));
  expect(exit).toEqual({ hidden: 'true', inert: true, pointer: 'none' });
  await trigger.click();
  await expect(page.getByRole('dialog').getByRole('slider')).toBeVisible();
  await expect(page.locator('[data-effort-exit]')).toHaveCount(0);
});

test('reduced motion dismisses the quick panel without a retained visible layer', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await home(page, { width: 390, height: 844 });
  await page.locator('#effortTrigger').click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop).toBeVisible();
  const duration = await pop.evaluate((node) =>
    Math.max(
      ...getComputedStyle(node)
        .transitionDuration.split(',')
        .map((time) => parseFloat(time)),
    ),
  );
  expect(duration).toBeLessThanOrEqual(0.001);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
});

test('short picker skips search and the model rows do not scroll', async ({ page }) => {
  await home(page, { width: 390, height: 844 }, first, [], { includeDirect: false });
  await page.locator('#effortTrigger').click();
  const pop = page.getByRole('dialog');
  await pop.getByRole('button', { name: 'Medium · Models' }).click();
  const rows = pop.getByRole('listbox', { name: 'Models' });
  await expect(pop.getByRole('searchbox')).toHaveCount(0);
  await expect(rows.getByRole('option')).toHaveCount(2);
  expect(await rows.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const { width, height } = await pop.boundingBox();
  expect(width).toBe(248);
  expect(height).toBeLessThan(175);
});

test('20 models scroll alone, with search and controls pinned when the keyboard shrinks the viewport', async ({
  page,
}) => {
  const extras = Array.from({ length: 17 }, (_, ix) => ({
    ...other,
    id: `extra-${ix}`,
    model: `extra-${ix}`,
    label: `External model ${ix}`,
  }));
  await home(page, { width: 320, height: 568 }, first, extras);
  await page.locator('#effortTrigger').click();
  const pop = page.getByRole('dialog');
  await pop.getByRole('button', { name: 'Medium · Models' }).click();
  const search = pop.getByRole('searchbox', { name: 'Search models' });
  const manage = pop.getByRole('button', { name: 'Manage models' });
  const back = pop.locator('.chat-config-quick-model-header button').first();
  const rows = pop.getByRole('listbox', { name: 'Models' });
  const selected = rows.getByRole('option', { name: 'Reasoning model' });
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  await expect(rows.getByRole('option')).toHaveCount(20);
  await expect(search).toBeVisible();
  expect((await pop.boundingBox()).width).toBe(248);

  // Emulate a keyboard that shrinks only the visual viewport, as on Android
  // Chrome, while the layout viewport stays 568px tall.
  await search.focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 250 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect
    .poll(async () => {
      const box = await pop.boundingBox();
      return box !== null && box.y >= 0 && box.y + box.height <= 250;
    })
    .toBe(true);
  await expect(search).toBeFocused();
  const pinned = await Promise.all([
    search.boundingBox(),
    manage.boundingBox(),
    back.boundingBox(),
  ]);
  expect(pinned.every((box) => box && box.y >= 0 && box.y + box.height <= 250)).toBe(true);

  await search.press('ArrowDown');
  await expect(selected).toBeFocused();
  await selected.press('End');
  const last = rows.getByRole('option', { name: 'External model 16' });
  await expect(last).toBeFocused();
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(
    await Promise.all([search.boundingBox(), manage.boundingBox(), back.boundingBox()]),
  ).toEqual(pinned);
  expect(await pop.locator('.chat-config-content').evaluate((el) => el.scrollTop)).toBe(0);

  await search.fill('External model 16');
  await expect(rows.getByRole('option')).toHaveCount(1);
  await expect(last).toBeInViewport({ ratio: 1 });
  const result = await last.boundingBox();
  expect(result.y + result.height).toBeLessThanOrEqual(250);
});
