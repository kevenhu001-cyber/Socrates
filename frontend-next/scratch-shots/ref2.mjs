import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const out = 'scratch-shots/ref-chatgpt';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await context.newPage();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
// open the demo conversation
const convo = page.getByText('Local demo conversation').first();
if (await convo.count()) { await convo.click(); await page.waitForTimeout(3500); }
await page.screenshot({ path: `${out}/chat-desktop-dark.png` });
console.log('chat done', page.url());
// send a message to see streaming/user bubble
const composer = page.locator('#prompt-textarea, [contenteditable="true"], textarea').first();
if (await composer.count()) {
  await composer.click();
  await page.keyboard.type('Explain quantum entanglement simply');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${out}/chat-sent-desktop-dark.png` });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${out}/chat-done-desktop-dark.png` });
}
// sidebar hover / search dialog
await page.keyboard.press('Escape');
const search = page.locator('[data-testid*="search"], button:has-text("Search")').first();
console.log('search count', await search.count());
await context.close();
// light theme conversation
const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
const p2 = await c2.newPage();
await p2.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p2.waitForTimeout(3000);
const convo2 = p2.getByText('Local demo conversation').first();
if (await convo2.count()) { await convo2.click(); await p2.waitForTimeout(3500); }
await p2.screenshot({ path: `${out}/chat-desktop-light.png` });
await c2.close();
await browser.close();
