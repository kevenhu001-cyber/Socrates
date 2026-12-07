import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { buildLargeTranscript, routeLargeSessions } from './_large-session-fixture.mjs';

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
  // ChatGPT's measured dark surface ramp (DESIGN.md §3).
  expect(hex6(darkPalette.page)).toBe('#0d0d0d');
  expect(hex6(darkPalette.sidebar)).toBe('#171717');
  expect(hex6(darkPalette.raised)).toBe('#212121');
  expect(hex6(darkPalette.surface)).toBe('#2a2a2a');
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
     raised and elevated surfaces retain the white paper. Text and border
     follow ChatGPT's measured light values (DESIGN.md §3): body text
     rgb(13, 13, 13) and a 10% black hairline instead of #000 / #eaeaea. */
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
    text: '#0d0d0d',
    border: '#0000001a',
  });

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(themeSegs.locator('[data-theme-option="system"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('floating search uses a single outline and standard action corners on a narrow screen', async ({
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
    const corners = await action.evaluate((node) => ({
      radius: parseFloat(getComputedStyle(node).borderTopLeftRadius),
      halfHeight: node.offsetHeight / 2,
    }));
    expect(corners.radius).toBeGreaterThan(0);
    expect(corners.radius).toBeLessThan(corners.halfHeight);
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
  await expect(panel).toHaveCSS('transition-duration', /^(?:0|1e-05)s$/);
  await trigger.click();
  await expect(panel).toBeHidden();
  await expect(panel).toHaveAttribute('inert', '');
});

test('slow session navigation keeps the old transcript laid out beneath an independent status', async ({
  page,
}) => {
  const first = 'cccccccc-0000-4000-8000-00000000000a';
  const second = 'dddddddd-0000-4000-8000-00000000000b';
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockAuthedApp(page);
  const simpleRows = (seed) =>
    buildLargeTranscript(2, { seed }).map((row) => ({
      ...row,
      rawText: row.role === 'assistant' ? 'A stable response. '.repeat(40) : 'Stable question.',
    }));
  await routeLargeSessions(page, [
    {
      id: first,
      title: 'First conversation',
      messages: simpleRows('cccccccc'),
    },
    {
      id: second,
      title: 'Second conversation',
      messages: simpleRows('dddddddd'),
    },
  ]);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(new RegExp('/sessions/' + second + '\\?'), async (route) => {
    await gate;
    await route.fallback();
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#navNew').waitFor();
  await page.evaluate((id) => window.__socratesLegacy.sessions.loadSession(id), first);
  const old = page.locator('[data-client-id="large-cccccccc-1"]');
  await expect(old).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const list = page.locator('#msgList');
  const measure = () =>
    list.evaluate((node) => ({ top: node.scrollTop, height: node.scrollHeight }));
  const before = await measure();
  await page.evaluate((id) => {
    void window.__socratesLegacy.sessions.loadSession(id);
  }, second);
  const status = page.locator('.session-load-indicator');
  try {
    await expect(status).toHaveAttribute('data-visible', 'true');
    await expect(status).toBeVisible();
    await expect(list.locator('.session-load-indicator')).toHaveCount(0);
    await expect(old).toBeVisible();
    expect(await measure()).toEqual(before);
  } finally {
    release();
  }
  await expect(page.locator('[data-client-id="large-dddddddd-1"]')).toBeVisible();
  await expect(old).toHaveCount(0);
  await expect(status).toHaveAttribute('data-visible', 'false');
});
