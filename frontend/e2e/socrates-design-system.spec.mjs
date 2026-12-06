import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

for (const [mode, viewport] of [
  ['light', { width: 1440, height: 900 }],
  ['dark', { width: 320, height: 720 }],
]) {
  test(`reference layouts keep their original first-use actions (${mode})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((value) => localStorage.setItem('socrates-theme', value), mode);
    await mockAuthedApp(page, { lang: 'zh' });
    await page.route(/\/api\/(v2\/)?files(\?|$)/, (route) =>
      route.fulfill({ json: { files: [], hasMore: false } }),
    );
    await page.route(/\/api\/(v2\/)?artifacts(\?|$)/, (route) =>
      route.fulfill({ json: { artifacts: [] } }),
    );
    await gotoAndSettle(page, '/library');
    await waitForAppShell(page);
    const empty = page.locator('#libraryPanel .library-empty');
    await expect(empty.getByText('你的资料库已就绪')).toBeVisible();
    await expect(empty.locator('.library-empty-card')).toHaveCount(1);
    if (mode === 'dark') await expect(empty.locator('.library-empty-card')).toBeVisible();
    const upload = empty.getByRole('button', { name: '上传文件', exact: true });
    await expect(upload).toBeVisible();
    await upload.focus();
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      upload.press('Enter'),
    ]);
    expect(fileChooser.isMultiple()).toBe(true);
    await expect(page.locator('#navLibrary')).toHaveAttribute('aria-current', 'page');

    const trigger = page.locator('.library-tool-btn');
    await trigger.click();
    const menu = page.getByRole('menu', { name: '按文件类型筛选' });
    await expect(menu).toBeInViewport();
    await expect(menu.locator('.library-type-menu-heading')).toHaveText('按文件类型筛选');
    await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
    await expect(menu.getByRole('menuitemradio', { checked: true }).locator('svg')).toHaveCount(1);
    for (const row of await menu.getByRole('menuitemradio').all()) {
      if (mode === 'dark') expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();

    await gotoAndSettle(page, '/scheduled');
    const group = page.locator('#scheduledPanel .scheduled-recommendations');
    await expect(group.getByRole('button')).toHaveCount(5);
    const first = group.getByRole('button').first();
    await expect(first).toHaveCSS('border-top-width', mode === 'dark' ? '1px' : '0px');
    const rows = await group.getByRole('button').all();
    for (const row of rows) {
      await expect(row).toBeVisible();
      if (mode === 'dark') expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  });
}
