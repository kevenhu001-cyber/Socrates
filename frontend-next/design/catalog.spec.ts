import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`shared actions and directory states: ${theme}, ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      for (const story of [
        'actions',
        'directory-states',
        'loading',
        'empty-states',
        'trace-activity',
        'figures',
        'interactive-surface-expansion',
      ]) {
        await page.goto(
          `/iframe.html?id=socrates-component-catalog--${story}&viewMode=story&globals=theme:${theme}`,
        );
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (story === 'actions') {
          const button = page.getByRole('button', { name: 'Continue' });
          await expect(button).toBeVisible();
          await expect(page.getByRole('button', { name: 'Unavailable' })).toBeDisabled();
          await page.keyboard.press('Tab');
          await expect(button).toBeFocused();
          const copy = page.getByRole('button', { name: 'Copy', exact: true });
          await expect(copy).toBeVisible();
          const size = width === 390 ? 44 : 36;
          const bounds = await copy.boundingBox();
          expect(bounds?.width).toBeGreaterThanOrEqual(size);
          expect(bounds?.height).toBeGreaterThanOrEqual(size);
        } else if (story === 'empty-states') {
          await expect(page.getByRole('heading', { name: 'No matching files' })).toBeVisible();
          await expect(page.getByRole('heading', { name: 'No results' })).toBeVisible();
          const clear = page.getByRole('button', { name: 'Clear search' });
          await expect(clear).toBeVisible();
          for (const size of ['page', 'panel']) {
            const empty = page.locator(`[data-slot="empty"][data-size="${size}"]`);
            await expect(empty.getByRole('heading')).toHaveCSS('text-align', 'center');
            await expect(empty.locator('p')).toHaveCSS('text-align', 'center');
          }
          if (width === 390) expect((await clear.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        } else if (story === 'loading') {
          await expect(page.getByRole('status', { name: 'Loading your library' })).toBeVisible();
          await expect(page.getByRole('status', { name: 'Loading the page' })).toBeVisible();
        } else if (story === 'trace-activity') {
          const toggle = page.getByRole('button', { name: /Searching the web/ });
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        } else if (story === 'figures') {
          await expect(page.getByText('Derivative at a point')).toBeVisible();
          await expect(page.getByText('Rendering…')).toBeVisible();
        } else if (story === 'interactive-surface-expansion') {
          await expect(
            page.getByRole('button', { name: 'Expand interactive result' }),
          ).toBeVisible();
          await expect(page.getByText('Study hours')).toBeVisible();
        } else {
          const search = page.getByRole('searchbox', { name: 'Search files' });
          await search.fill('notes');
          await expect(search).toHaveValue('notes');
          await expect(page.getByRole('status', { name: 'Loading files' })).toBeVisible();
          await page
            .getByRole('group')
            .filter({ has: search })
            .getByRole('button', { name: 'Clear search', exact: true })
            .click();
          await expect(search).toHaveValue('');
        }
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(width + 1);
        const report = await new AxeBuilder({ page })
          .include('#storybook-root')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze();
        expect(
          report.violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.map((node) => node.target),
          })),
        ).toEqual([]);
        await page.screenshot({
          path: testInfo.outputPath(`${story}.png`),
          animations: 'disabled',
        });
      }
    });
  }
}

test('study controls keep the selected scope and language accessible', async ({
  page,
}, testInfo) => {
  for (const [theme, width] of [
    ['light', 390],
    ['dark', 1440],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(
      `/iframe.html?id=socrates-component-catalog--study-controls&viewMode=story&globals=theme:${theme}`,
    );
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const all = page.getByRole('radio', { name: 'All · 12' });
    await all.click();
    await expect(all).toBeChecked();
    await page.getByRole('button', { name: /Language/ }).click();
    await page.getByRole('option', { name: 'English' }).click();
    await expect(page.getByRole('button', { name: /Language/ })).toContainText('English');
    await page.getByRole('button', { name: 'Reset options' }).click();
    await expect(page.getByRole('radio', { name: 'This topic · 3' })).toBeChecked();
    await expect(page.getByRole('button', { name: /Language/ })).toContainText('中文');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({
      path: testInfo.outputPath(`controls-${theme}.png`),
      animations: 'disabled',
    });
  }
});
