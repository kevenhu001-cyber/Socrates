import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1500);
const collect = () => page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const out = [];
  for (const e of document.querySelectorAll('svg,button')) {
    const b = e.getBoundingClientRect();
    if (b.y > 200 && b.y < 380 && b.x < 400) {
      const s = getComputedStyle(e);
      out.push({ tag:e.tagName, aria:e.getAttribute('aria-label'), rect:r(e), opacity:s.opacity, color:s.color, transform:s.transform, bg:s.backgroundColor, vb: e.tagName==='svg'?e.getAttribute('viewBox'):undefined, href: e.querySelector && e.querySelector('use') ? e.querySelector('use').getAttribute('href') : undefined });
    }
  }
  return out;
});
console.log('BEFORE', JSON.stringify(await collect(), null, 0).slice(0,1500));
await page.mouse.move(80, 240);
await page.waitForTimeout(600);
console.log('HOVER', JSON.stringify(await collect(), null, 1).slice(0, 4000));
writeFileSync('scratch-shots/align/ref-hover-section.json', JSON.stringify(await collect(), null, 1));
await browser.close();
