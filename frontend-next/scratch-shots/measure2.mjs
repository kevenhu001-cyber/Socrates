import { chromium } from '@playwright/test';
const browser = await chromium.launch();

// ---- light mode ----
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
const page = await c.newPage();
await page.goto('http://127.0.0.1:4173/c/local-demo-conversation', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const light = await page.evaluate(() => {
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const out = {};
  out.body = cs(document.body, ['backgroundColor', 'color']);
  const userMsg = document.querySelector('[data-message-author-role=user], [data-user-message-bubble]');
  out.userBubble = cs(userMsg, ['backgroundColor', 'color', 'borderRadius']);
  const ta = document.querySelector('#prompt-textarea, [contenteditable=true]');
  let box = ta;
  while (box && !(getComputedStyle(box).borderRadius !== '0px' && getComputedStyle(box).backgroundColor !== 'rgba(0, 0, 0, 0)')) box = box.parentElement;
  out.composerBox = cs(box, ['backgroundColor', 'borderRadius', 'boxShadow', 'border']);
  const send = document.querySelector('[data-testid*=send], button[aria-label*=Send]');
  out.send = cs(send, ['backgroundColor']);
  const side = document.querySelector('nav[class*=sidebar]') || [...document.querySelectorAll('nav')].find(n => n.getBoundingClientRect().width > 100);
  out.sidebar = cs(side, ['backgroundColor', 'width']);
  return out;
});
console.log('LIGHT', JSON.stringify(light, null, 1));
// ---- dark home greeting ----
const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const p2 = await c2.newPage();
await p2.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p2.waitForTimeout(3500);
const home = await p2.evaluate(() => {
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const out = {};
  const h = [...document.querySelectorAll('h1,h2,h3,div,span')].find(e => /agenda|mind/i.test(e.textContent) && e.children.length <= 2 && e.getBoundingClientRect().width > 200);
  out.greeting = h ? { text: h.textContent.trim().slice(0,60), ...cs(h, ['fontSize','fontWeight','lineHeight','color','letterSpacing','fontFamily']) } : null;
  const side = [...document.querySelectorAll('nav,aside,[class*=sidebar]')].find(n => n.getBoundingClientRect().width > 150);
  out.sidebar = cs(side, ['backgroundColor','width','padding']);
  const firstItem = side?.querySelector('a, [role=link], li a');
  out.navItem = cs(firstItem, ['height','fontSize','borderRadius','padding']);
  const label = [...(side?.querySelectorAll('div,span,h3')||[])].find(e => /Projects|Recents/.test(e.textContent) && e.children.length===0);
  out.sectionLabel = cs(label, ['fontSize','fontWeight','color','padding']);
  return out;
});
console.log('HOME-DARK', JSON.stringify(home, null, 1));
await browser.close();
