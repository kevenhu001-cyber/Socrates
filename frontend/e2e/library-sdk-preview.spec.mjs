import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

async function openPreview(page, file) {
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({ json: { files: [file], hasMore: false } }),
  );
  await gotoAndSettle(page, '/library');
  await waitForAppShell(page);
  await expect(page.locator('link[href*="LibraryRichText-"]')).toHaveCount(0);
  await page.locator('.library-open-item').getByText(file.name, { exact: true }).click();
  return page.getByRole('dialog', { name: file.name, exact: true });
}

test('Markdown library preview renders formatting without active uploaded markup or remote images', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page, { lang: 'en' });
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(/\/files\/study-markdown\/content/, async (route) => {
    await hold;
    await route.fulfill({
      json: {
        ok: true,
        text: '# 离散傅里叶变换\n\n- **重要公式**\n\n[Reference](https://example.org/study)\n\n![external](https://example.org/pixel)\n\n[unsafe](javascript:alert%281%29)\n\n<script>unexpected text</script>',
      },
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openPreview(page, {
    id: 'study-markdown',
    name: 'study.md',
    kind: 'text',
    mimeType: 'text/markdown',
  });
  try {
    const loading = dialog.getByRole('status').getByText('Loading file content…');
    await expect(loading).toBeVisible();
    await expect(loading).toHaveCSS('animation-name', 'none');
  } finally {
    release();
  }
  const body = dialog.locator('.library-rich-preview');
  await expect(body.getByRole('heading', { name: '离散傅里叶变换' })).toBeVisible();
  await expect(page.locator('link[href*="LibraryRichText-"]')).toHaveCount(1);
  await expect(body.getByText('重要公式')).toBeVisible();
  await expect(body.getByRole('link', { name: 'Reference' })).toHaveAttribute(
    'href',
    'https://example.org/study',
  );
  await expect(body.locator('a[href^="javascript:"], img, script')).toHaveCount(0);
  await expect(body).not.toContainText('unexpected text');
  await expect(dialog.getByRole('link', { name: 'Download original' })).toBeVisible();
});

test('source preview highlights supported file types and copies the unchanged text', async ({
  page,
  context,
}) => {
  await mockAuthedApp(page, { lang: 'en' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const code = 'const frequency = 50;';
  await page.route(/\/files\/study-source\/content/, (route) =>
    route.fulfill({ json: { ok: true, text: code } }),
  );
  const dialog = await openPreview(page, {
    id: 'study-source',
    name: 'study.js',
    kind: 'text',
    mimeType: 'text/javascript',
  });
  await expect(dialog.locator('pre code')).toHaveText(code);
  await expect(dialog.locator('pre code .keyword')).toHaveText('const');
  await dialog.getByRole('button', { name: 'Copy code', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await expect(dialog.locator('pre')).toHaveCount(1);
});

test('image preview retries through one SDK image with an accessible file name', async ({
  page,
}) => {
  await mockAuthedApp(page, { lang: 'en' });
  let attempts = 0;
  await page.route('**/files/study-image/raw?inline=1', (route) => {
    attempts += 1;
    return attempts === 1
      ? route.fulfill({ status: 500, body: 'Temporary mock failure' })
      : route.fulfill({
          contentType: 'image/gif',
          body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
        });
  });
  const dialog = await openPreview(page, {
    id: 'study-image',
    name: 'diagram.gif',
    kind: 'image',
    mimeType: 'image/gif',
  });
  await expect(dialog.getByText('Could not load this file for preview.')).toBeVisible();
  await expect(dialog.locator('img')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Retry' }).click();
  const image = dialog.getByRole('img', { name: 'diagram.gif' });
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('data-loaded', '');
  await expect(dialog.locator('img')).toHaveCount(1);
  expect(attempts).toBe(2);
});
