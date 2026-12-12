
import { chromium } from 'playwright';
const browser = await chromium.launch();
const mp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
await mp.goto('http://localhost:5180/chat/local-stub-derivative', { waitUntil: 'networkidle' });
await mp.waitForTimeout(1500);
const info = await mp.evaluate(() => {
  const el = document.querySelector('[class*=userMessage]');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { background: cs.backgroundColor, text: el.textContent.slice(0, 30) };
});
console.log('bubble:', JSON.stringify(info));
// what does the grid tab / phoneTabs look like
const tabs = await mp.evaluate(() => {
  return [...document.querySelectorAll('[class*=phoneTabs] a, [class*=phoneTabs] button')].map((el) => ({ href: el.getAttribute('href'), label: el.getAttribute('aria-label'), text: el.textContent.trim() }));
});
console.log('tabs:', JSON.stringify(tabs));
await browser.close();
