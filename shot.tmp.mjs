import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
for (const [name, url] of [['ref','http://127.0.0.1:4173/'], ['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'networkidle' }).catch(e=>console.log(name, 'goto err', e.message));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `/tmp/${name}-home.png` });
  console.log(name, await page.title(), (await page.locator('body').innerText()).slice(0,400).replace(/\n+/g,' | '));
  await page.close();
}
await browser.close();
