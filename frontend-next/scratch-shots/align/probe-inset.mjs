import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForFunction(() => document.body.innerText.length>80, {timeout:15000}).catch(()=>{});
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.waitForTimeout(1200);
await p.locator('button[aria-label*="navigation" i]').first().click().catch(()=>{});
await p.waitForTimeout(900);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),w:+b.width.toFixed(1)}; };
  const pick = (sel) => { const e=document.querySelector(sel); if(!e) return null; const s=getComputedStyle(e); return {rect:r(e),padding:s.padding,paddingInline:s.paddingInline,margin:s.margin,width:s.width,display:s.display,position:s.position}; };
  return {
    dialog: pick('section[class*=drawer__dialog]'),
    body: pick('[class*=drawer__body]'),
    nav: pick('section[class*=drawer__dialog] nav, section[class*=drawer__dialog] [class*=_nav]'),
    dialogClass: document.querySelector('section[class*=drawer__dialog]')?.className,
  };
});
console.log(JSON.stringify(out,null,1));
await b.close();
