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

test('intelligent UI controls share density, focus, and local state', async ({
  page,
}, testInfo) => {
  for (const [theme, width] of [
    ['light', 1280],
    ['dark', 390],
    ['light', 320],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto(
      `/iframe.html?id=socrates-component-catalog--intelligent-ui-controls&viewMode=story&globals=theme:${theme}`,
    );
    const panel = page.getByRole('region', { name: '匀速直线运动' });
    await expect(panel).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const left = panel.getByRole('radio', { name: '向左' });
    const position = panel.getByRole('textbox', { name: '起始位置（米）', exact: true });
    const speed = panel.getByRole('slider', { name: '速率' });
    const reset = panel.getByRole('button', { name: '重置参数' });
    const end = panel.getByText('最终位置').locator('xpath=following-sibling::*[1]');
    await expect(end).toHaveText('8 m');
    await expect(reset).toBeDisabled();
    await left.click();
    await expect(end).toHaveText('-4 m');
    await position.press('ArrowUp');
    await expect(position).toHaveValue('2.5');
    await speed.press('ArrowRight');
    await expect(speed).toBeFocused();
    await expect(end).toHaveText('-5.5 m');
    await expect(reset).toBeEnabled();
    const readout = panel.locator('input[inputmode="decimal"][aria-label^="速率"]');
    for (const control of [left, readout, reset]) {
      const bounds = await control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          hit: rect.height,
          ink: rect.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth),
        };
      });
      expect(bounds.hit).toBeGreaterThanOrEqual(width < 768 ? 44 : 32);
      expect(bounds.ink).toBeGreaterThanOrEqual(26);
      expect(bounds.ink).toBeLessThanOrEqual(28);
    }
    expect(
      await panel.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: testInfo.outputPath(`motion-${width}.png`),
      animations: 'disabled',
    });
    await reset.click();
    await expect(end).toHaveText('8 m');
    await expect(position).toHaveValue('2');
    const report = await new AxeBuilder({ page })
      .include('#storybook-root')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      report.violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)]),
    ).toEqual([]);
  }
});
