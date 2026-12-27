import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await c.newPage();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const out = await page.evaluate(() => {
  // find heading with 'agenda'
  const heads = [...document.querySelectorAll('h1,h2,h3,[role=heading]')];
  const g = heads.find(e => /agenda/i.test(e.textContent));
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const res = { greeting: g ? cs(g, ['fontSize','fontWeight','lineHeight','color','letterSpacing']) : null, tag: g?.tagName, cls: String(g?.className).slice(0,100) };
  const ta = document.querySelector('#prompt-textarea,[contenteditable=true]');
  let box = ta;
  while (box && !(getComputedStyle(box).borderRadius !== '0px' && getComputedStyle(box).backgroundColor !== 'rgba(0, 0, 0, 0)')) box = box.parentElement;
  res.composer = cs(box, ['backgroundColor','borderRadius','boxShadow','width','minHeight','paddingBlock','paddingInline']);
  const send = document.querySelector('button[aria-label*=Send],button[data-testid*=send]');
  res.send = cs(send, ['backgroundColor','width','height']);
  const plus = document.querySelector('button[aria-label*=ddenote], [data-testid*=composer-plus], form button');
  res.sidebarRowH = null;
  const navLink = document.querySelector('nav a[href], nav a');
  res.nav = cs(navLink, ['height','fontSize','padding','borderRadius','color','fontWeight']);
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
