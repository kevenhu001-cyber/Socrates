import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await c.newPage();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const out = await page.evaluate(() => {
  const res = {};
  const at = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return el ? { tag: el.tagName, cls: String(el.className).slice(0, 80), bg: getComputedStyle(el).backgroundColor } : null;
  };
  res.center = at(720, 500);           // empty canvas area below composer
  res.aboveGreeting = at(720, 200);
  res.sidebarMid = at(90, 400);
  res.sidebarTop = at(90, 60);
  // greeting text: find deepest element at greeting position
  res.greeting = at(720, 290);
  const g = document.elementFromPoint(720, 290);
  if (g) {
    const s = getComputedStyle(g);
    res.greetingStyle = { fs: s.fontSize, fw: s.fontWeight, lh: s.lineHeight, color: s.color, ff: s.fontFamily, ls: s.letterSpacing, text: g.textContent.trim().slice(0, 60) };
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
