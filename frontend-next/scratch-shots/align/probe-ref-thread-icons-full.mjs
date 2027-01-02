import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1000);
await page.getByText('Local demo conversation').first().click().catch(()=>{});
await page.waitForTimeout(2500);
const out = await page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const labelOf = (el) => { let e = el; for (let i=0;i<6&&e;i++){ const a = e.getAttribute && (e.getAttribute('aria-label')||e.getAttribute('title')); if (a) return a; e = e.parentElement; } return ''; };
  const svgs = [...document.querySelectorAll('svg')].filter(vis).map(s => ({
    rect: r(s), vb: s.getAttribute('viewBox'), label: labelOf(s),
    href: s.querySelector('use') ? s.querySelector('use').getAttribute('href') : null,
    html: s.outerHTML,
  }));
  // buttons in main thread area with geometry
  const buttons = [...document.querySelectorAll('button,a,[role=button]')].filter(vis).map(e => {
    const s = getComputedStyle(e);
    return { label: e.getAttribute('aria-label'), text: (e.textContent||'').trim().slice(0,30), rect: r(e), style: { color:s.color, background:s.backgroundColor, borderRadius:s.borderRadius, padding:s.padding, gap:s.gap, fontWeight:s.fontWeight, fontSize:s.fontSize, opacity:s.opacity, width:s.width, height:s.height } };
  });
  return { svgs, buttons };
});
writeFileSync('scratch-shots/align/ref-thread-icons-full.json', JSON.stringify(out, null, 1));
console.log('svgs', out.svgs.length, 'buttons', out.buttons.length);
await browser.close();
