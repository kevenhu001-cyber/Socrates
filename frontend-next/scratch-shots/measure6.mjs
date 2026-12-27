import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await c.newPage();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const out = await page.evaluate(() => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  const hits = [];
  while ((node = walker.nextNode())) {
    if (/agenda/i.test(node.textContent)) {
      const el = node.parentElement;
      const s = getComputedStyle(el);
      hits.push({ tag: el.tagName, cls: String(el.className).slice(0, 90), fs: s.fontSize, fw: s.fontWeight, lh: s.lineHeight, color: s.color });
    }
  }
  return hits;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
