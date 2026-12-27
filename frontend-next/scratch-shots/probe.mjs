import { chromium } from '@playwright/test';
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })).newPage();
await p.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
await p.evaluate(() => document.cookie = 'cookieConsent=accepted');
await p.waitForTimeout(500);
const r = await p.evaluate(() => {
  const cs = getComputedStyle(document.documentElement);
  const vars = ['--background','--surface','--surface-secondary','--default','--overlay','--accent','--muted','--border','--separator','--radius','--field-radius','--font-sans','--font-mono','--ease-out','--ease-in-out','--ease-in'];
  const out = { attrs: [...document.documentElement.attributes].map(a => a.name + '=' + a.value.slice(0, 60)), vars: {} };
  for (const v of vars) out.vars[v] = cs.getPropertyValue(v).trim();
  const bg = (sel) => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); return { bg: s.backgroundColor, color: s.color, font: s.fontFamily.slice(0, 40), radius: s.borderRadius, h: s.offsetHeight }; };
  out.body = bg('body'); out.aside = bg('aside, nav');
  out.first = [...document.querySelectorAll('body *')].filter(e => e.offsetHeight > 600).slice(0, 6).map(e => ({ tag: e.tagName, cls: String(e.className).slice(0, 60), bg: getComputedStyle(e).backgroundColor }));
  out.textSizes = {}; for (const e of document.querySelectorAll('body *')) { if (!e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; const s = getComputedStyle(e).fontSize; out.textSizes[s] = (out.textSizes[s] || 0) + 1; }
  return out;
});
console.log(JSON.stringify(r, null, 1));
await b.close();
