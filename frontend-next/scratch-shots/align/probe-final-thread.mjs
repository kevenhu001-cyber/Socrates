import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/c/local-demo-conversation'],['next','http://127.0.0.1:5180/chat/local-stub-rlc']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3500);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const h1 = document.querySelector('h1');
    const tbtn = h1 && h1.querySelector('button');
    const sb = [...document.querySelectorAll('button')].find(e=>/scroll to bottom/i.test(e.getAttribute('aria-label')||''));
    const acts = [...document.querySelectorAll('main button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.width===32&&b.y>100&&b.y<800});
    return {
      title: tbtn ? {rect:r(tbtn), ...st(tbtn,['fontSize','fontWeight','lineHeight','color','borderRadius','padding','gap'])} : null,
      scroll: sb ? {rect:r(sb), ...st(sb,['backgroundColor','borderRadius','color']), svg:(()=>{const s=sb.querySelector('svg');return s?r(s):null})()} : null,
      actions: acts.slice(0,7).map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),color:getComputedStyle(e).color,br:getComputedStyle(e).borderRadius})),
    };
  });
  console.log('===',tag); console.log(JSON.stringify(out,null,1));
  await p.close();
}
await b.close();
