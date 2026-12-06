import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('library skeleton feathers its sweep and remains static with reduced motion or forced colors', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await mockAuthedApp(page, { lang: 'en' });

  let releaseFiles;
  const waitingForFiles = new Promise((resolve) => {
    releaseFiles = resolve;
  });
  await page.route(/\/api\/(?:v2\/)?files\?(?:.*&)?limit=100(?:&|$)/, async (route) => {
    await waitingForFiles;
    await route.fulfill({ json: { files: [], hasMore: false } });
  });

  try {
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    await page.locator('#navLibrary').click();
    const placeholder = page.locator('.workspace-loading-library .workspace-skeleton-search');
    await expect(placeholder).toBeVisible();
    const readStyle = () =>
      placeholder.evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          animation: style.animationName,
          fill: style.backgroundColor,
          image: style.backgroundImage,
          width: node.offsetWidth,
          height: node.offsetHeight,
        };
      });
    const animated = await readStyle();
    expect(animated.animation).toBe('ui-shimmer-sweep');
    expect(animated.image).toMatch(/^linear-gradient\(/);
    // A feathered sweep has intermediate shoulders, not only one center stop.
    expect(animated.image.match(/\d+%/g)?.filter((stop) => stop !== '0%')).toEqual([
      '34%',
      '39%',
      '45%',
      '50%',
      '55%',
      '61%',
      '66%',
    ]);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(readStyle).toEqual({ ...animated, animation: 'none', image: 'none' });

    await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'active' });
    await expect
      .poll(async () => {
        const { animation, image } = await readStyle();
        return { animation, image };
      })
      .toEqual({ animation: 'none', image: 'none' });
  } finally {
    releaseFiles();
  }

  await expect(page.locator('.workspace-loading-library')).toHaveCount(0);
  await expect(page.locator('.library-directory')).toBeVisible();
});
