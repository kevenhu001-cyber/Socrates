import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

for (const [mode, viewport, identity] of [
  ['light', { width: 1440, height: 900 }, 'rgb(119, 87, 25)'],
  ['dark', { width: 320, height: 720 }, 'rgb(225, 185, 106)'],
]) {
  test(`work pages reuse the first-use hierarchy without hiding actions (${mode})`, async ({
    page,
  }) => {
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
    await expect(empty.locator('.ui-page-empty-glyph')).toHaveCSS('color', identity);
    await expect(empty.getByText('你的资料库已就绪')).toBeVisible();
    await expect(empty.locator('.library-empty-card')).toHaveCount(0);
    const upload = empty.getByRole('button', { name: '上传文件', exact: true });
    await expect(upload).toBeVisible();
    if (mode === 'dark') expect((await upload.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await upload.focus();
    const [fileChooser] = await Promise.all([page.waitForEvent('filechooser'), upload.press('Enter')]);
    expect(fileChooser.isMultiple()).toBe(true);
    await expect(page.locator('#navLibrary')).toHaveAttribute('aria-current', 'page');

    await gotoAndSettle(page, '/scheduled');
    const group = page.locator('#scheduledPanel .scheduled-recommendations.ui-group-card');
    await expect(group.getByRole('button')).toHaveCount(5);
    const first = group.getByRole('button').first();
    await expect(first).toHaveCSS('border-top-width', '0px');
    const rows = await group.getByRole('button').all();
    for (const row of rows) {
      await expect(row).toBeVisible();
      if (mode === 'dark') expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  });
}
