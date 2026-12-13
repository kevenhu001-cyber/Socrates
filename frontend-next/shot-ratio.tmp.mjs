import { chromium } from 'playwright';
const browser = await chromium.launch();
for (const [w, h, tag] of [[1280, 560, 'wide-short'], [1024, 700, 'normal'], [1280, 800, 'wide-tall']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', locale: 'zh-CN' });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5180/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  // dismiss cookie banner if present
  const accept = page.getByRole('button', { name: /全部接受/ });
  if (await accept.count()) { await accept.first().click(); await page.waitForTimeout(300); }
  // open + menu, pick 创建站点
  await page.getByRole('button', { name: /工具与附件/ }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('menuitemradio', { name: /创建站点/ }).click().catch(async () => {
    await page.getByText('创建站点').first().click();
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `shot-${tag}.png` });
  // measure the actual gap
  const gap = await page.evaluate(() => {
    const title = document.querySelector('h1');
    const composer = document.querySelector('[data-composer-root]');
    if (!title || !composer) return null;
    return Math.round(composer.getBoundingClientRect().top - title.getBoundingClientRect().bottom);
  });
  console.log(tag, 'gap px:', gap);
  await ctx.close();
}
await browser.close();
