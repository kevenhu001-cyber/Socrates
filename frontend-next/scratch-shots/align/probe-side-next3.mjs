import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.waitForTimeout(1500);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  // find the rail: element containing "New chat" text near x<260
  const all = [...document.querySelectorAll('a,button')].filter(e=>{const b=e.getBoundingClientRect(); return vis(e) && b.x<260 && b.width>50 && (e.textContent||'').trim().length>0});
  const rows = all.map(e=>({
    text:(e.textContent||'').trim().slice(0,28), tag:e.tagName, cls:String(e.className).slice(0,60), rect:r(e),
    style:st(e,['height','padding','marginTop','display','fontSize','lineHeight','opacity'])
  })).filter(e=>e.rect.y>50&&e.rect.y<600);
  return rows;
});
console.log(JSON.stringify(out,null,1));
await b.close();
