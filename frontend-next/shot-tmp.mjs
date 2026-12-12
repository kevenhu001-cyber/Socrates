import { chromium } from 'playwright';

const out = process.env.SHOT_OUT || 'C:\\Users\\Jiacheng\\AppData\\Local\\Temp\\opencode\\shots';
import { mkdirSync } from 'node:fs';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 850 }, colorScheme: 'dark', locale: 'zh-CN', deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await page.goto('http://localhost:5180/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
console.log('URL', page.url(), 'TITLE', await page.title());
console.log('TEXT>>', (await page.locator('body').innerText()).slice(0, 800).replace(/\n+/g, ' | '));
await page.screenshot({ path: `${out}/cur-home-400.png` });

// open drawer via top-left button
const menuBtn = page.getByRole('button', { name: /导航|navigation/i }).first();
if (await menuBtn.count()) {
  await menuBtn.click().catch(e => console.log('menu click fail', e.message));
  await page.waitForTimeout(900);
  console.log('DRAWER TEXT>>', (await page.locator('body').innerText()).slice(0, 1200).replace(/\n+/g, ' | '));
  await page.screenshot({ path: `${out}/cur-drawer-400.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
}

// type a science question and send (stub reply)
const ta = page.locator('textarea').first();
if (await ta.count()) {
  await ta.click();
  await ta.fill('解释一下三角形电源等效成Y型电源，并画图说明');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/cur-editing-400.png` });
  const send = page.getByRole('button', { name: /发送|send/i }).last();
  console.log('send count', await send.count());
  if (await send.count()) await send.click().catch(e => console.log('send fail', e.message));
  await page.waitForTimeout(6000);
  console.log('AFTER TEXT>>', (await page.locator('body').innerText()).slice(0, 2000).replace(/\n+/g, ' | '));
  await page.screenshot({ path: `${out}/cur-chat-400.png` });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${out}/cur-chat2-400.png` });
}
await browser.close();
console.log('DONE');
