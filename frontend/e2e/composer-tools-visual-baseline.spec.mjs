import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('composer tools visual baseline covers desktop and mobile themes and locales', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const menu = page.locator('#composerToolsMenu');
  const sizes = [
    { name: 'desktop', width: 1536, height: 868 },
    { name: 'mobile', width: 400, height: 890 },
  ];

  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const language of ['en', 'zh']) {
      for (const theme of ['dark', 'light']) {
        await page.evaluate(
          ({ language: nextLanguage, theme: nextTheme }) => {
            window.__socratesLegacy.profile.setLang(nextLanguage);
            document.documentElement.setAttribute('data-mode', nextTheme);
          },
          { language, theme },
        );

        await page.locator('#composerToolsBtn').click();
        await expect(menu).toBeVisible();
        if (size.name === 'desktop') {
          await expect(menu.locator('.composer-tools-more')).toContainText(
            language === 'zh' ? '更多工具' : 'More tools',
          );
        } else {
          await expect(
            menu.locator('.composer-tools-mobile-items [data-composer-action="webSearch"]'),
          ).toBeVisible();
        }
        await expect(menu).toHaveScreenshot(
          `composer-tools-${size.name}-${theme}-${language}.png`,
          {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.003,
          },
        );
        await page.keyboard.press('Escape');
        await expect(menu).toHaveClass(/hidden/);
      }
    }
  }
});
