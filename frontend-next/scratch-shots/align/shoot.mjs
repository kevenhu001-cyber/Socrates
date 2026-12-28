// Screenshot both frontends at matching viewports for visual comparison.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(OUT, { recursive: true });

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

const browser = await chromium.launch();
for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
  });
  for (const [tag, url] of [['ref', REF], ['next', NEXT]]) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    } catch (e) {
      errors.push('goto: ' + String(e));
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}${vp.name}-${tag}.png` });
    console.log(`${vp.name}-${tag}: title=${await page.title()} errors=${errors.length}`);
    errors.slice(0, 5).forEach((e) => console.log('   ', e.slice(0, 200)));
    await page.close();
  }
  await ctx.close();
}
await browser.close();
