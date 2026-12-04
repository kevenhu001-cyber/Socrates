import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

/* The production build minifies #ffffff to #fff; compare expanded hex so the
   assertion is about the colour, not the build's serialization. */
function hex6(value) {
  const short = /^#([0-9a-f]{3})$/i.exec(value);
  return short
    ? `#${short[1]
        .split('')
        .map((channel) => channel + channel)
        .join('')}`
    : value;
}

test('theme selector follows the operating system and persists explicit modes', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('socrates-theme', 'system');
  });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

  await page.locator('#displayPrefsBtn').click();
  const themeSegs = page.locator('#displayThemeSegs');
  await expect(themeSegs).toBeVisible();
  await expect(themeSegs.locator('[data-theme-option="system"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );

  await themeSegs.locator('[data-theme-option="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('socrates-theme'))).toBe('dark');
  const darkPalette = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      page: styles.getPropertyValue('--ui-bg-page').trim(),
      sidebar: styles.getPropertyValue('--ui-bg-sidebar').trim(),
      raised: styles.getPropertyValue('--ui-bg-raised').trim(),
      surface: styles.getPropertyValue('--ui-bg-surface').trim(),
      retiredHslPage: styles.getPropertyValue('--bg-000').trim(),
      retiredCg: styles.getPropertyValue('--cg-page').trim(),
      retiredChatgpt: styles.getPropertyValue('--chatgpt-page').trim(),
      retiredConversation: styles.getPropertyValue('--conversation-page').trim(),
      retiredLobe: styles.getPropertyValue('--lobe-color-bg-layout').trim(),
    };
  });
  // The supplied November reference uses near-black, with a neutral surface ramp.
  expect(hex6(darkPalette.page)).toBe('#0e0e0e');
  expect(hex6(darkPalette.sidebar)).toBe('#1a1a1a');
  expect(hex6(darkPalette.raised)).toBe('#1f1f1f');
  expect(hex6(darkPalette.surface)).toBe('#292929');
  // Retired compatibility families no longer publish a value.
  expect(darkPalette.retiredHslPage).toBe('');
  expect(darkPalette.retiredCg).toBe('');
  expect(darkPalette.retiredChatgpt).toBe('');
  expect(darkPalette.retiredConversation).toBe('');
  expect(darkPalette.retiredLobe).toBe('');

  await themeSegs.locator('[data-theme-option="system"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

  const lightPalette = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      page: styles.getPropertyValue('--ui-bg-page').trim(),
      raised: styles.getPropertyValue('--ui-bg-raised').trim(),
      elevated: styles.getPropertyValue('--ui-bg-surface').trim(),
      text: styles.getPropertyValue('--ui-text-primary').trim(),
      border: styles.getPropertyValue('--ui-border-default').trim(),
    };
  });
  /* paperTint policy (surface-ladder.baseline.json): the page is #fcfcfc;
     raised and elevated surfaces retain the white paper. */
  expect({
    page: hex6(lightPalette.page),
    raised: hex6(lightPalette.raised),
    elevated: hex6(lightPalette.elevated),
    text: hex6(lightPalette.text),
    border: hex6(lightPalette.border),
  }).toEqual({
    page: '#ffffff',
    raised: '#ffffff',
    elevated: '#ffffff',
    text: '#000000',
    border: '#eaeaea',
  });

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(themeSegs.locator('[data-theme-option="system"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('floating search uses a single outline and rounded actions on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'system'));
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.keyboard.press('Control+k');
  const dialog = page.locator('.cmd-k-modal');
  await expect(dialog).toBeVisible();
  const action = dialog.locator('.cmd-k-quick button').first();
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-mode', colorScheme);
    await expect(dialog).toHaveCSS('border-left-width', '1px');
    await expect(dialog).not.toHaveCSS('box-shadow', /0px 0px 0px 1px/);
    expect(
      await dialog.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      await action.evaluate(
        (node) => parseFloat(getComputedStyle(node).borderTopLeftRadius) >= node.offsetHeight / 2,
      ),
    ).toBe(true);
  }
});

test('quick display preferences stop accepting input immediately and restore focus on Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    localStorage.setItem('socrates-sb', '1');
  });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const trigger = page.locator('#displayPrefsBtn');
  const panel = page.locator('#displayPrefsPopover');
  await expect(panel).toHaveAttribute('inert', '');
  await trigger.click();
  await expect(panel).not.toHaveAttribute('inert', '');
  const choice = panel.locator('[data-theme-option="system"]');
  await choice.focus();
  await expect(choice).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toHaveAttribute('inert', '');
  await expect(panel).toHaveCSS('pointer-events', 'none');

  // Reopen from the closing state without a second delayed callback hiding it.
  await trigger.click();
  await expect(panel).not.toHaveAttribute('inert', '');
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(panel).toHaveCSS('transition-duration', '0s');
  await trigger.click();
  await expect(panel).toBeHidden();
  await expect(panel).toHaveAttribute('inert', '');
});
