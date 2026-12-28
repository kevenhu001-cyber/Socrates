import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const P = ['display','padding','gap','justifyContent','width','height','borderRadius','overflow','marginInlineEnd','marginInlineStart'];
  const h2 = document.querySelector('aside h2');
  const row = h2.parentElement;
  const acts = [...row.children].find(c => c.tagName==='DIV' && c!==row.querySelector('h2') && c!==h2);
  return { rowCls: String(row.getAttribute('class')), rowStyle: st(row,P), rowRect:r(row),
    parentCls: String(row.parentElement.getAttribute('class')).slice(0,160),
    kids: [...row.children].map(c=>({tag:c.tagName,cls:String(c.getAttribute('class')).slice(0,70),rect:r(c)})),
    actsStyle: acts ? st(acts,P) : null };
});
console.log(JSON.stringify(data,null,1));
await browser.close();
