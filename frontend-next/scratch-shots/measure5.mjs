import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await c.newPage();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const out = await page.evaluate(() => {
  const el = [...document.querySelectorAll('body *')].find(e => {
    const t = e.textContent.trim();
    return /agenda/i.test(t) && t.length < 60 && e.children.length === 0;
  });
  if (!el) return 'not found';
  const s = getComputedStyle(el);
  return { text: el.textContent.trim(), fs: s.fontSize, fw: s.fontWeight, lh: s.lineHeight, color: s.color, ls: s.letterSpacing, mb: getComputedStyle(el.parentElement).marginBottom, gap: getComputedStyle(el.parentElement).gap };
});
console.log(JSON.stringify(out));
await browser.close();
