import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const heads = [...document.querySelectorAll('aside h2')].map(h2 => {
    const btn = h2.querySelector('button');
    const row = h2.closest('div');
    const grand = row?.parentElement;
    return {
      rowCls: String(grand?.getAttribute('class')||'').slice(0,120),
      rowRect: grand ? r(grand) : null,
      h2Rect: r(h2),
      h2Cls: String(h2.getAttribute('class')||'').slice(0,100),
      btnRect: btn ? r(btn) : null,
      btnCls: btn ? String(btn.getAttribute('class')||'').slice(0,150) : null,
      btnHTML: btn ? btn.outerHTML.slice(0,1200) : null,
      siblings: grand ? [...grand.children].map(c => ({tag:c.tagName, cls:String(c.getAttribute('class')||'').slice(0,70), rect:r(c)})) : [],
    };
  });
  return { heads };
});
console.log(JSON.stringify(data,null,1).slice(0,8000));
await browser.close();
