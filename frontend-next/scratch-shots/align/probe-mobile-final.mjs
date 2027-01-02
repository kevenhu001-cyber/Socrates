import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,base,thread] of [['ref','http://127.0.0.1:4173','/c/local-demo-conversation'],['next','http://127.0.0.1:5180','/chat/local-stub-rlc']]) {
  for (const [page,path] of [['home','/'],['thread',thread]]) {
    const p = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
    await p.goto(base+path, {waitUntil:'domcontentloaded'});
    await p.waitForTimeout(3000);
    const out = await p.evaluate(() => {
      const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
      const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
      const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
      const hdr = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56});
      const comp = [...document.querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>700});
      return { header: hdr.map(e=>({a:e.getAttribute('aria-label'),t:(e.textContent||'').trim().slice(0,16),rect:r(e),style:st(e,['borderRadius','color','padding','fontSize','fontWeight','gap'])})),
               composer: comp.slice(0,6).map(e=>({a:e.getAttribute('aria-label'),t:(e.textContent||'').trim().slice(0,16),rect:r(e),br:getComputedStyle(e).borderRadius})) };
    });
    console.log('===',tag,page); console.log(JSON.stringify(out,null,1));
    await p.close();
  }
}
await b.close();
