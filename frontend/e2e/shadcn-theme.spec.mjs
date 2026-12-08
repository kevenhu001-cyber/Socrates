import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

// App loads -> settings/theme/form interactions -> shared shadcn controls and
// retained shell surfaces stay readable, responsive, and on the same palette.
for (const style of ['socrates', 'philosophy']) {
  for (const mode of ['light', 'dark']) {
    test(`${style} ${mode}: theme reaches native shell and shadcn controls`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.emulateMedia({ colorScheme: mode });
      await mockAuthedApp(page);
      await page.addInitScript(
        ({ style, mode }) => {
          localStorage.setItem('socrates-theme-style', style);
          localStorage.setItem('socrates-theme', mode);
        },
        { style, mode },
      );
      await gotoAndSettle(page, '/');
      await waitForAppShell(page);
      await expect(page).toHaveTitle(/Socrates/i);
      await expect(page.locator('html')).toHaveAttribute('data-theme', style);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await expect(page.locator('vite-error-overlay')).toHaveCount(0);
      await expect(page.locator('#composerInputWrap [data-composer-frame]')).toBeVisible();
      const wiring = await page.evaluate(() => {
        const resolve = (value) => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = value;
          document.body.appendChild(probe);
          const resolved = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return resolved;
        };
        const frame = document.querySelector('#composerInputWrap [data-composer-frame]');
        return {
          body: getComputedStyle(document.body).backgroundColor,
          main: getComputedStyle(document.querySelector('.main-bg')).backgroundColor,
          composer: frame ? getComputedStyle(frame).backgroundColor : null,
          ask: resolve('var(--ui-bg-ask)'),
          composerToken: resolve('var(--ui-bg-composer)'),
          heroFont: getComputedStyle(document.querySelector('#topicTitle')).fontFamily,
        };
      });
      /* The page rung and the canvas must agree in every theme: philosophy
         used to paint a fixed white `--ui-canvas` under its parchment page,
         leaving a bright gutter around the content card. */
      expect(wiring.main).toBe(wiring.body);
      if (style === 'philosophy') {
        /* The warm field and the display face are part of the theme, not
           optional decorations: both used to be dropped between the token
           block and the surface that consumes it. */
        expect(wiring.composer).toBe(wiring.composerToken);
        expect(wiring.heroFont).toContain('Newsreader');
      }
      await page.locator('#apiSettingsBtn').click();
      const settings = page.locator('#settingsPage');
      await expect(settings).toBeVisible();
      /* The color mode is the theme preview card group; the first shared
         select trigger is the language preference. */
      const appearance = settings.locator('.settings-theme-cards');
      await expect(appearance).toBeVisible();
      await expect(
        settings.locator(`.settings-theme-card:has([data-preview="${mode}"]) .settings-theme-check`),
      ).toBeVisible();
      const language = settings.locator('[data-slot="select-trigger"]').first();
      await expect(language).toBeVisible();
      await expect(language).toHaveAttribute('role', 'button');
      await expect(language).toHaveAccessibleName('Language');
      await expect(language.locator('svg').first()).toBeVisible();
      const group = settings.locator('.settings-general .settings-section-body').first();
      await expect(group).toBeVisible();
      await expect(group).toHaveCSS('border-top-width', '1px');
      await expect(group).toHaveCSS('border-radius', '8px');
      await expect(group).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(group.locator('[data-settings-group]').first()).toHaveCSS('border-width', '0px');
      await expect(settings.locator('.settings-nav input')).toHaveAttribute('data-slot', 'input');
      await expect(settings.getByRole('button', { name: 'Close settings' })).toHaveAttribute(
        'data-slot',
        'button',
      );
      const aliases = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return [
          ['--background', '--ui-bg-page'],
          ['--foreground', '--ui-text-primary'],
          ['--primary', '--ui-accent-strong'],
          ['--border', '--ui-border-default'],
          ['--sidebar', '--ui-bg-sidebar'],
          ['--popover', '--ui-bg-overlay'],
        ].map(([semantic, legacy]) => [
          css.getPropertyValue(semantic).trim(),
          css.getPropertyValue(legacy).trim(),
        ]);
      });
      for (const [semantic, legacy] of aliases) {
        expect(semantic).not.toBe('');
        expect(semantic).toBe(legacy);
      }
      // OpenAI SDK variables are declared again on body[data-theme], so the
      // body / portal scope must follow the product's actual theme as well.
      const sdkAliases = await page.evaluate(() => {
        const css = getComputedStyle(document.body);
        return [
          ['--color-text', '--ui-text-primary'],
          ['--color-text-secondary', '--ui-text-secondary'],
          ['--color-surface', '--ui-bg-page'],
          ['--color-surface-elevated', '--ui-bg-overlay'],
          ['--color-background-primary-solid', '--ui-accent-strong'],
          ['--color-text-primary-solid', '--ui-on-accent'],
          ['--color-ring', '--ui-focus-ring'],
          ['--input-outline-border-color', '--ui-border-default'],
          ['--font-text-sm-size', '--ui-font-size-sm'],
          ['--control-size-2xl', '--ui-control-touch'],
          ['--menu-radius', '--ui-radius-popover'],
          ['--switch-track-color-checked', '--ui-accent-strong'],
        ].map(([sdk, ui]) => [
          sdk,
          css.getPropertyValue(sdk).trim(),
          css.getPropertyValue(ui).trim(),
        ]);
      });
      for (const [name, sdkValue, uiValue] of sdkAliases) {
        expect(sdkValue, name).not.toBe('');
        expect(sdkValue, name).toBe(uiValue);
      }
      await settings.locator('.settings-nav [data-section="personalization"]').click();
      const body = settings.locator('.settings-body');
      await expect(body).toBeVisible();
      expect(
        await body.evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft)),
      ).toBeGreaterThan(0);
      const section = settings.locator('.settings-pane:visible .settings-section').first();
      await expect(section).toBeVisible();
      // Personalization retains the full-width, unframed tone section.
      // General paints its keyline on the single preference panel above.
      await expect(section).toHaveCSS('border-bottom-width', '0px');
      const tones = settings.locator('#tonePresetOptions');
      const firstTone = tones.getByRole('radio').first();
      await expect(firstTone).toHaveAttribute('data-ui-variant', 'outline');
      expect(
        await firstTone.evaluate((node) => getComputedStyle(node, '::before').boxShadow),
      ).toContain('1px');
      await expect(tones.getByRole('radio', { checked: true })).not.toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      await expect(settings.locator('.settings-nav [aria-current="page"]')).not.toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      const contentWidth = await section.evaluate((node) => {
        const style = getComputedStyle(node);
        return node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      });
      expect((await tones.boundingBox()).width).toBeCloseTo(contentWidth, 0);
      const instructions = settings.locator('#settings-custom-instructions');
      await instructions.fill('A shared theme must preserve editable form state.');
      await expect(instructions).toHaveValue('A shared theme must preserve editable form state.');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `test-results/shadcn-settings-${encodeURIComponent(style)}-${encodeURIComponent(mode)}.png`,
        fullPage: false,
      });
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
      await expect(page.locator('#apiSettingsBtn')).toBeFocused();
      expect(errors).toEqual([]);
    });
  }
}

test('display options support keyboard navigation and switches persist on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  const settings = page.locator('#settingsPage');
  await settings.locator('.settings-nav [data-section="display"]').click();
  const options = settings
    .locator('[data-slot="toggle-group"][aria-label="Text size"]')
    .getByRole('radio');
  await options.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(options.nth(2)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(options.nth(2)).toHaveAttribute('aria-checked', 'true');
  const grid = settings.getByRole('switch');
  const trackColor = await grid.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(trackColor).not.toBe('rgba(0, 0, 0, 0)');
  const before = await grid.isChecked();
  await grid.click();
  await expect(grid).toBeChecked({ checked: !before });
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('socrates-display')).font))
    .toBe(1.25);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/shadcn-settings-mobile.png', fullPage: false });
});
