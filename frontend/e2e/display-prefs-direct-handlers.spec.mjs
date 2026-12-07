import { test, expect } from '@playwright/test';
import { gotoAndSettle, setLang } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('display preferences keep one quick theme entry and defer the rest to Settings', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const popover = page.locator('#displayPrefsPopover');
  expect(await popover.locator('[data-action], [data-action-input]').count()).toBe(0);
  await expect(page.locator('#themeToggle')).not.toHaveAttribute('data-action', /.+/);
  await expect(page.locator('#displayPrefsBtn')).not.toHaveAttribute('data-action', /.+/);

  await page.locator('#displayPrefsBtn').click();
  await expect(popover).toBeVisible();

  /* The footer popover is a quick theme switcher. Typography, width, grid and
     background colours live only in Settings → Display. */
  await expect(popover.locator('#displayPrefsFontSegs, #displayPrefsWidthSegs')).toHaveCount(0);
  await expect(
    popover.locator('#gridToggle, #displayPrefsBgDark, #displayPrefsBgLight'),
  ).toHaveCount(0);
  await expect(popover.locator('#displayThemeSegs')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'All display settings' })).toBeVisible();

  await page.locator('#displayThemeSegs [data-theme-option="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

  const modeBefore = await page.locator('html').getAttribute('data-mode');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-mode',
    modeBefore === 'dark' ? 'light' : 'dark',
  );
  await expect(popover).toBeHidden();

  await page.locator('#displayPrefsBtn').click();
  await expect(popover).toBeVisible();
  await page.locator('#displayPrefsBtn').click();
  await expect(popover).toBeHidden();

  await page.locator('#navMore').click();
  await page.getByRole('menuitem', { name: 'Display & theme' }).click();
  await expect(popover).toBeVisible();
  await expect(page.locator('#navMore')).toHaveAttribute('aria-expanded', 'false');

  await popover.getByRole('button', { name: 'All display settings' }).click();
  await expect(popover).toBeHidden();
  await expect(page.locator('#settingsPage')).toBeVisible();
  await expect(page.locator('#settingsPage')).toContainText('Display');
});

// The SDK thumb is the first child of its Radix group; compare the browser's
// painted geometry so resize/keyboard state doesn't get out of sync with it.
async function thumbEdgeDelta(group) {
  return group.evaluate((node) => {
    const active = node.querySelector('[role="radio"][aria-checked="true"]');
    const thumb = node.firstElementChild;
    if (!active || !thumb) return Infinity;
    const selected = active.getBoundingClientRect();
    const highlight = thumb.getBoundingClientRect();
    return Math.max(
      Math.abs(highlight.left - selected.left),
      Math.abs(highlight.right - selected.right),
    );
  });
}

test('both quick display groups use one rounded, keyboard-operable SDK selection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('socrates-theme', 'system');
    localStorage.setItem('socrates-theme-style', 'socrates');
  });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const trigger = page.locator('#displayPrefsBtn');
  await trigger.click();
  const popover = page.locator('#displayPrefsPopover');
  const theme = popover.getByRole('radiogroup', { name: 'Theme', exact: true });
  const style = popover.getByRole('radiogroup', { name: 'Theme style', exact: true });
  const groups = [
    { group: theme, initial: 'System', next: 'Light', key: 'socrates-theme', saved: 'light' },
    {
      group: style,
      initial: 'Modern',
      next: 'Philosophy',
      key: 'socrates-theme-style',
      saved: 'philosophy',
    },
  ];
  for (const { group, initial, next, key, saved } of groups) {
    await expect(group).toHaveAttribute('data-pill', '');
    await expect(group).toHaveAttribute('data-block', '');
    const selected = group.getByRole('radio', { name: initial, exact: true });
    const neighbor = group.getByRole('radio', { name: next, exact: true });
    await expect(selected).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => thumbEdgeDelta(group)).toBeLessThanOrEqual(2);
    await selected.focus();
    await page.keyboard.press('ArrowRight');
    await expect(neighbor).toBeFocused();
    await page.keyboard.press('Space');
    await expect(neighbor).toHaveAttribute('aria-checked', 'true');
    await expect(selected).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate((name) => localStorage.getItem(name), key)).toBe(saved);
    await expect.poll(() => thumbEdgeDelta(group)).toBeLessThanOrEqual(2);
  }

  const before = (await theme.boundingBox()).width;
  await popover.evaluate((node) => node.style.setProperty('width', '270px'));
  await expect.poll(async () => (await theme.boundingBox()).width).toBeGreaterThan(before);
  for (const { group } of groups) {
    await expect.poll(() => thumbEdgeDelta(group)).toBeLessThanOrEqual(2);
  }

  await setLang(page, 'zh');
  const localized = popover.getByRole('radiogroup', { name: '主题风格', exact: true });
  const selectedStyle = localized.getByRole('radio', { name: '古典哲学', exact: true });
  await expect(selectedStyle).toHaveAttribute('aria-checked', 'true');
  await expect(selectedStyle).toBeFocused();
  await expect.poll(() => thumbEdgeDelta(localized)).toBeLessThanOrEqual(2);

  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(trigger).toBeFocused();
});
