import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(2000);
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.waitForTimeout(600);
const out = await p.evaluate(() => {
  const btns = [...document.querySelectorAll('button,a')].filter(e=>/list options|Create project/i.test(e.getAttribute('aria-label')||'')&&e.getBoundingClientRect().x<260);
  return btns.map(e=>{
    const holder = e.closest('[class*=sectionActions]');
    return {
      aria: (e.getAttribute('aria-label')||'').slice(0,20),
      op: getComputedStyle(e).opacity,
      holderOp: holder ? getComputedStyle(holder).opacity : null,
      holderCls: holder ? String(holder.className).slice(0,50) : null,
      vis: getComputedStyle(e).visibility,
    };
  }).slice(0,4);
});
console.log(JSON.stringify(out,null,1));
await b.close();
