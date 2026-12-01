// e2e/slash-palette.spec.mjs
// The palette's shell, filtering and keyboard handling are imperative in
// `chat/templateSlash.ts`; its rows are React. These cover the seam between
// them: what opens it, what moves the selection, and what inserting does.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const PALETTE = '#slashCommandPalette';
const ROWS = `${PALETTE} .slash-command-row`;
const SELECTED = `${PALETTE} .slash-command-row.selected`;
const EDITOR = '#composerRoot .rich-composer-editor';

test.beforeEach(async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
});

/** Type into the composer the way a reader does, so the controller publishes. */
async function typeInComposer(page, text) {
  await page.locator(EDITOR).click();
  await page.keyboard.type(text);
  await expect(page.locator(PALETTE)).toBeVisible();
}

test('a leading slash lists the built-in templates with one row selected', async ({ page }) => {
  await typeInComposer(page, '/');
  const palette = page.locator(PALETTE);

  await expect(palette.locator('.slash-command-head')).toHaveText('Commands');
  await expect(page.locator(ROWS)).toHaveCount(6);
  await expect(page.locator(SELECTED)).toHaveCount(1);
  /* Sorted by title, so the first row is the `/debug` template. */
  await expect(page.locator(SELECTED)).toContainText('/debug');
  await expect(palette.locator('.slash-command-group').first()).toHaveText('Prompt templates');
  /* Every row's glyph is one span; SVG templates render their markup. */
  await expect(palette.locator('.slash-command-row .slash-command-icon svg').first()).toBeVisible();
});

test('the query filters the list and is echoed in the header', async ({ page }) => {
  await typeInComposer(page, '/quiz');
  const palette = page.locator(PALETTE);

  await expect(palette.locator('.slash-command-head')).toHaveText('Commands — filter: /quiz');
  await expect(page.locator(ROWS)).toHaveCount(1);
  await expect(page.locator(SELECTED)).toContainText('/quiz');
});

test('arrow keys move the selection and Enter inserts that template', async ({ page }) => {
  await typeInComposer(page, '/');

  await page.keyboard.press('ArrowDown');
  await expect(page.locator(SELECTED)).toContainText('/explain');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(SELECTED)).toContainText('/quiz');

  await page.keyboard.press('Enter');
  await expect(page.locator(PALETTE)).toBeHidden();
  await expect(page.locator(EDITOR)).toContainText('Topic to be quizzed on:');
});

test('Escape closes the palette and leaves the typed text alone', async ({ page }) => {
  await typeInComposer(page, '/sum');
  await page.keyboard.press('Escape');

  await expect(page.locator(PALETTE)).toBeHidden();
  await expect(page.locator(EDITOR)).toHaveText('/sum');
});
