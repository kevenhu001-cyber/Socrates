import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const filename = 'A very long revision title for the original course notes and worksheets.txt';

test('mobile file preview opens with a short transition and the same accessible controls when motion is reduced', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await mockAuthedApp(page, { lang: 'en' });
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [{ id: 'preview-notes', name: filename, kind: 'text', size: 1024 }],
        hasMore: false,
      },
    }),
  );
  await page.route(/\/files\/preview-notes\/content/, (route) =>
    route.fulfill({ json: { ok: true, text: 'Preview body content' } }),
  );
  await gotoAndSettle(page, '/library');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__filePreviewEntranceCount = 0;
    document.addEventListener('animationstart', (event) => {
      if (event.target.matches?.('.detail-surface[data-detail-file-preview]')) {
        window.__filePreviewEntranceCount += 1;
      }
    });
  });

  const item = page.locator('.library-open-item').getByText(filename, { exact: true });
  const dialog = page.getByRole('dialog', { name: filename, exact: true });
  await item.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('animation-name', 'ui-surface-enter');
  await expect(dialog).toHaveCSS('animation-duration', '0.22s');
  await expect.poll(() => page.evaluate(() => window.__filePreviewEntranceCount)).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(dialog.getByRole('link', { name: 'Download original' })).toBeVisible();
  await expect(dialog.getByText('Preview body content')).toBeVisible();
  const chrome = await dialog.locator('.detail-header').boundingBox();
  expect(chrome.x + chrome.width).toBeLessThanOrEqual(390);
  // Release focus and input immediately while the outgoing paper fades.
  // Reopen before its old completion can dispose of the replacement.
  const duringExit = await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const root = document.querySelector('.detail-root');
    const animations = root.getAnimations();
    if (animations[0]) {
      // Hold this exit open so even slow runners exercise the reopen race.
      animations[0].pause();
      window.__previousFileExit = animations[0].finished.catch(() => {});
    }
    return {
      fading: root.dataset.exiting === 'true' && !root.hidden && root.inert,
      restored: !!document.activeElement?.closest('.library-open-item'),
      animations: animations.length,
    };
  });
  expect(duringExit).toEqual({ fading: true, restored: true, animations: 1 });
  await item.press('Enter');
  await page.evaluate(() => window.__previousFileExit);
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(dialog.getByText('Preview body content')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(item).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await item.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('animation-name', 'none');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('.detail-backdrop')).toHaveCSS('animation-name', 'none');
  expect(
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return document.querySelector('.detail-root').hidden;
    }),
  ).toBe(true);
  await expect(item).toBeFocused();
});
