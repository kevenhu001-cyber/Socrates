import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => !/Loading projects|Loading chats/.test(document.body.innerText) && document.body.innerText.length>120, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(800);
const data = await page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2)}; };
  const out = [];
  for (const svg of document.querySelectorAll('svg')) {
    const b = svg.getBoundingClientRect();
    if (b.width===0 || b.height===0) continue;
    let el = svg, label = '';
    for (let i=0;i<5 && el;i++){ const a = el.getAttribute && (el.getAttribute('aria-label')||el.getAttribute('title')); if (a){label=a;break;} const t = (el.textContent||'').trim(); if (t && t.length<40){label=t;break;} el = el.parentElement; }
    const chain = [];
    let p = svg.parentElement;
    for (let i=0;i<3 && p;i++){ const cs = getComputedStyle(p); chain.push({tag:p.tagName, cls:String(p.className).slice(0,80), color:cs.color, bg:cs.backgroundColor, rect:r(p)}); p=p.parentElement; }
    const cs = getComputedStyle(svg);
    out.push({ label: label.slice(0,40), rect:r(svg), color:cs.color, fill:cs.fill, stroke:cs.stroke, html: svg.outerHTML, parents: chain });
  }
  return out;
});
writeFileSync('scratch-shots/align/ref-icons-full.json', JSON.stringify(data,null,1));
console.log('count', data.length);
for (const d of data) console.log(`[${d.label}] ${d.rect.w}x${d.rect.h} color=${d.color} fill=${d.fill} :: ${d.html.slice(0,90)}`);
await browser.close();
