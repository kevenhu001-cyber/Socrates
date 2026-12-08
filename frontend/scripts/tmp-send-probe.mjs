import { chromium } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from '../e2e/_mock-api.mjs';
import { gotoAndSettle } from '../e2e/_lib.mjs';

const browser = await chromium.launch();
for (const [name, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
]) {
  const page = await browser.newPage({ viewport, baseURL: 'http://127.0.0.1:4173' });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.waitForTimeout(800);
  const state = await page.locator('#composerPrimaryBtn').evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      visibility: style.visibility,
      opacity: style.opacity,
      background: style.backgroundColor,
      disabled: node.disabled,
      ariaDisabled: node.getAttribute('aria-disabled'),
      rect: node.getBoundingClientRect().width,
    };
  });
  console.log(name, 'empty ->', JSON.stringify(state));
  await page.screenshot({ path: `/tmp/shot-send-empty-${name}.png` });
  await page.locator('#composerRoot .rich-composer-editor').fill('hello');
  await page.waitForTimeout(200);
  const typed = await page.locator('#composerPrimaryBtn').evaluate((node) => {
    const style = getComputedStyle(node);
    return { visibility: style.visibility, opacity: style.opacity, background: style.backgroundColor };
  });
  console.log(name, 'typed ->', JSON.stringify(typed));
  await page.screenshot({ path: `/tmp/shot-send-${name}.png` });
  await page.close();
}
await browser.close();
