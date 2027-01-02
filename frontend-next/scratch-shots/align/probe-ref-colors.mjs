import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });

function collect() {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const labelOf = (el) => { let e = el; for (let i=0;i<6&&e;i++){ const a = e.getAttribute && (e.getAttribute('aria-label')||e.getAttribute('title')); if (a) return a; e = e.parentElement; } return ''; };
  const svgs = [...document.querySelectorAll('svg')].filter(vis).map(s => {
    const cs = getComputedStyle(s);
    const use = s.querySelector('use');
    const firstPath = s.querySelector('path');
    return {
      rect: r(s), label: labelOf(s), vb: s.getAttribute('viewBox'),
      href: use ? use.getAttribute('href') : null,
      color: cs.color, fill: cs.fill, stroke: cs.stroke, opacity: cs.opacity,
      pathFill: firstPath ? getComputedStyle(firstPath).fill : null,
      pathStroke: firstPath ? getComputedStyle(firstPath).stroke : null,
    };
  });
  const buttons = [...document.querySelectorAll('button,a,[role=button]')].filter(vis).map(e => {
    const s = getComputedStyle(e);
    const svg = [...e.querySelectorAll('svg')].find(vis);
    const label = e.querySelector('span') && [...e.querySelectorAll('span')].find(x => (x.textContent||'').trim());
    return { aria: e.getAttribute('aria-label'), text: (e.textContent||'').trim().slice(0,30), rect: r(e),
      style: { color:s.color, background:s.backgroundColor, borderRadius:s.borderRadius, padding:s.padding, gap:s.gap, fontWeight:s.fontWeight, fontSize:s.fontSize, lineHeight:s.lineHeight, opacity:s.opacity },
      svg: svg ? { rect: r(svg), color: getComputedStyle(svg).color, fill: getComputedStyle(svg).fill } : null,
      labelStyle: label ? (() => { const ls=getComputedStyle(label); return {fontSize:ls.fontSize,fontWeight:ls.fontWeight,lineHeight:ls.lineHeight,color:ls.color}; })() : null };
  });
  return { svgs, buttons };
}

for (const [name, url, thread] of [['home','http://127.0.0.1:4173/',false],['thread','http://127.0.0.1:4173/',true]]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1200);
  if (thread) { await page.getByText('Local demo conversation').first().click().catch(()=>{}); await page.waitForTimeout(2500); }
  const data = await page.evaluate(collect);
  writeFileSync(`scratch-shots/align/ref-colors-${name}.json`, JSON.stringify(data, null, 1));
  console.log(name, 'svgs', data.svgs.length, 'buttons', data.buttons.length);
  await page.close();
}
await browser.close();
