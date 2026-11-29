// e2e/target-size.spec.mjs — visible-control target floor.
//
// The 24px floor is the WCAG 2.2 minimum, not a density preference. List
// pages, settings and the phone drawer are the surfaces where controls used
// to fall below it. README: a text control only needs a 24px height; an
// icon-only control needs 24px in both axes.

import { test, expect } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { gotoAndSettle } from './_lib.mjs';

const MIN_TARGET = 24;

async function scanTargets(page, rootSelector) {
  return page.evaluate(
    ({ min, selector }) => {
      const root = document.querySelector(selector);
      if (!root) return [];
      const nodes = Array.from(
        root.querySelectorAll('button, [role="switch"], [role="tab"], [role="button"]'),
      );
      const seen = new Set();
      const violations = [];
      for (const element of nodes) {
        if (seen.has(element)) continue;
        seen.add(element);
        if (element.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
        const style = getComputedStyle(element);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          Number.parseFloat(style.opacity) === 0
        )
          continue;
        const rect = element.getBoundingClientRect();
        if (rect.width < 0.5 || rect.height < 0.5) continue;
        const text = (element.textContent || '').trim().replace(/\s+/g, ' ');
        const widthOk = rect.width >= min - 0.5;
        const heightOk = rect.height >= min - 0.5;
        if (heightOk && (text.length > 0 || widthOk)) continue;
        violations.push({
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: String(element.className || '').slice(0, 80),
          text: text.slice(0, 40),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
          reason: heightOk ? 'width' : 'height',
        });
      }
      return violations;
    },
    { min: MIN_TARGET, selector: rootSelector },
  );
}

test('visible app controls meet the 24px target floor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => document.fonts.ready);

  const violations = [];
  const collect = async (surface, rootSelector = '#appShell') => {
    const found = await scanTargets(page, rootSelector);
    violations.push(...found.map((entry) => ({ surface, ...entry })));
  };

  await collect('home');

  await page.locator('#navLibrary').click();
  await expect(page.locator('.library-directory')).toBeVisible();
  await collect('library');

  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(page.locator('#settingsPage')).toBeVisible();
  await collect('settings');
  await page.keyboard.press('Escape');
  await expect(page.locator('#settingsPage')).toBeHidden();

  await page.locator('#navNew').click();
  await expect(page.locator('#topicTitle')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const opener = page.locator('#sidebarOpenBtn');
  await expect(opener).toBeVisible();
  await opener.click();
  await expect(page.locator('#sidebarBackdrop')).toHaveClass(/show/);
  await collect('mobile-drawer', '#sidebar');

  expect(
    violations,
    `controls below the ${MIN_TARGET}px target floor:\n${JSON.stringify(violations, null, 2)}`,
  ).toEqual([]);
});
