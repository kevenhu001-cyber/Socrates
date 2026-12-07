import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const cases = [
  { width: 320, mode: 'dark', lang: 'zh' },
  { width: 390, mode: 'light', lang: 'en' },
  { width: 1440, mode: 'dark', lang: 'en' },
  { width: 1440, mode: 'light', lang: 'zh' },
];

function metric(node) {
  const css = getComputedStyle(node);
  const plate = getComputedStyle(node, '::before');
  const svg = node.querySelector('svg');
  const icon = svg ? getComputedStyle(svg) : null;
  return {
    size: [node.offsetWidth, node.offsetHeight],
    corner: css.borderRadius,
    icon: icon && [parseFloat(icon.width), parseFloat(icon.height)],
    basePaint: css.backgroundColor,
    platePaint: Number(plate.opacity) > 0 ? plate.backgroundColor : 'transparent',
    timing: plate.transitionDuration,
    easing: plate.transitionTimingFunction,
  };
}

for (const { width, mode, lang } of cases) {
  test(`shared visual roles at ${width}px, ${mode}, ${lang}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: mode });
    await page.addInitScript((theme) => localStorage.setItem('socrates-theme', theme), mode);
    await mockAuthedApp(page, { lang });
    await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
      route.fulfill({
        json: {
          files: [{ id: 'design-note', name: 'Study notes.txt', kind: 'text', size: 256 }],
        },
      }),
    );
    await page.route(/\/api\/(?:v2\/)?artifacts(\?|$)/, (route) =>
      route.fulfill({ json: { artifacts: [] } }),
    );
    await page.route(/\/files\/design-note\/content/, (route) =>
      route.fulfill({ json: { ok: true, text: 'Review one idea at a time.' } }),
    );
    const go = async (path) => {
      await gotoAndSettle(page, path);
      await waitForAppShell(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    };
    const attachCapture = async (name, target) => {
      await testInfo.attach(name, {
        body: await target.screenshot({ animations: 'disabled', caret: 'hide' }),
        contentType: 'image/png',
      });
    };

    await go('/');
    const composer = page.locator('#composerInputWrap');
    await expect(composer).toBeVisible();
    await expect(composer.locator('[data-composer-frame]')).toHaveCSS(
      'border-top-left-radius',
      '28px',
    );
    const compose = await page.locator('.rich-composer-editor').evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.fontFamily, parseFloat(style.fontSize), parseFloat(style.lineHeight)];
    });
    expect(compose[0]).toMatch(/Inter|PingFang|Noto Sans|sans-serif/i);
    expect(compose[1]).toBeGreaterThanOrEqual(14);
    expect(compose[2]).toBeGreaterThan(compose[1]);
    await attachCapture('composer', composer);

    await go('/library');
    const library = page.locator('.library-directory');
    const filter = library.locator('.library-tool-btn');
    const overflow = library.locator('.library-row-more-btn').first();
    const search = library.getByRole('searchbox');
    await expect(overflow).toBeVisible();
    await expect(search).toBeVisible();
    await page.mouse.move(0, 0);
    // Geometry and transparent rest state must match across pages and themes.
    const size = width < 769 ? 44 : 36;
    const expected = {
      size: [size, size],
      corner: '9999px',
      icon: [20, 20],
      basePaint: 'rgba(0, 0, 0, 0)',
      platePaint: 'transparent',
      timing: '0.15s',
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    };
    expect(await filter.evaluate(metric)).toEqual(expected);
    expect(await overflow.evaluate(metric)).toEqual(expected);
    await library.locator('.library-view-switcher [aria-checked="true"]').focus();
    await page.keyboard.press('Tab');
    await expect(filter).toBeFocused();
    await expect(filter).not.toHaveCSS('box-shadow', 'none');
    await filter.press('ArrowDown');
    await expect(filter).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(async () => (await filter.evaluate(metric)).platePaint)
      .not.toBe(expected.platePaint);
    const menu = page.getByRole('menu', {
      name: lang === 'zh' ? '按文件类型筛选' : 'Filter by file type',
    });
    await expect(menu).toHaveCSS('border-radius', '16px');
    await expect(menu).toHaveCSS('border-top-width', '1px');
    await expect(menu).not.toHaveCSS('box-shadow', 'none');
    await attachCapture('anchored filter menu', menu);
    await page.keyboard.press('Escape');
    await expect(filter).toBeFocused();

    await library.locator('.library-open-item').first().click();
    const detail = page.locator('.detail-surface');
    await expect(detail.getByText('Review one idea at a time.')).toBeVisible();
    const close = detail.locator('.detail-close');
    const download = detail.locator('.detail-download');
    expect(await close.evaluate(metric)).toEqual(expected);
    expect(await download.evaluate(metric)).toEqual(expected);
    await expect(download).toHaveRole('link');
    await expect(download).toHaveAttribute('download', 'Study notes.txt');
    await attachCapture('file preview', detail);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect
      .poll(async () => Number.parseFloat((await close.evaluate(metric)).timing))
      .toBeLessThan(0.001);
    await close.click();
    await expect(detail).not.toBeVisible();

    await go('/plugins');
    await page.mouse.move(0, 0);
    const pluginSettings = page.locator('.plugin-directory-settings-btn');
    await expect(pluginSettings).toBeVisible();
    const { timing, easing: _easing, ...paint } = await pluginSettings.evaluate(metric);
    const { timing: _timing, easing: _expectedEasing, ...expectedPaint } = expected;
    expect(paint).toEqual(expectedPaint);
    expect(Number.parseFloat(timing)).toBeLessThan(0.001);

    await go('/settings');
    const settingsPage = page.locator('#settingsPage');
    await expect(settingsPage.locator('.settings-nav-item').first()).toBeVisible();
    await expect(settingsPage.locator('.settings-nav-item').first()).toHaveCSS(
      'min-height',
      width < 769 ? '52px' : '36px',
    );
    await attachCapture('settings navigation', settingsPage);
  });
}
