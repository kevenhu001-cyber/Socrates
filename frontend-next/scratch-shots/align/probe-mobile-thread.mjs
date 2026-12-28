import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3500);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  return [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56}).map(e=>({a:e.getAttribute('aria-label'),t:(e.textContent||'').trim().slice(0,20),rect:r(e),style:st(e,['borderRadius','color','padding','gap','fontSize','fontWeight'])}));
});
console.log(JSON.stringify(out,null,1));
await b.close();
