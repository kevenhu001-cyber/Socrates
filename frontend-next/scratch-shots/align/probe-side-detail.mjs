import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const aside = document.querySelector('aside') || document.querySelector('nav');
    const o = {};
    // recent rows: links/items under Recents
    o.recentRows = [...aside.querySelectorAll('a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>340&&b.x>10&&b.width>100&&(e.textContent||'').trim().length>3&&!/Upgrade|New chat/.test(e.textContent)}).map(e=>({text:(e.textContent||'').trim().slice(0,24),rect:r(e),style:st(e,['height','padding','paddingTop','paddingBottom','fontSize','lineHeight','margin','marginTop','marginBottom','display','alignItems'])})).slice(0,5);
    // their parent wrappers
    o.recentWraps = o.recentRows.length ? (()=>{ const els=[...aside.querySelectorAll('a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>340&&b.width>100}); return els.slice(0,4).map(e=>{ const par=e.parentElement; return { wrapTag:par.tagName, wrapCls:String(par.className).slice(0,60), wrapRect:r(par), wrapStyle:st(par,['height','padding','margin','marginTop','marginBottom','display','gap']) }; }); })() : null;
    // section heads with trailing icons
    o.heads = [...aside.querySelectorAll('div')].filter(e=>{const t=(e.textContent||'').trim();return vis(e)&&/^(Projects|Recents)/.test(t)&&e.getBoundingClientRect().width>150&&e.querySelector('button')}).slice(0,2).map(e=>{
      const btns=[...e.querySelectorAll('button')];
      return { text:(e.textContent||'').trim().slice(0,20), rect:r(e), btns:btns.map(b=>({rect:r(b),cls:String(b.className).slice(0,50),op:getComputedStyle(b).opacity,vis:getComputedStyle(b).visibility,w:getComputedStyle(b).width})) };
    });
    // section action containers
    o.headActions = [...aside.querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>200&&b.y<420&&b.x>200}).slice(0,4).map(e=>({rect:r(e),op:getComputedStyle(e).opacity,aria:e.getAttribute('aria-label')}));
    return o;
  });
  console.log('===',tag);
  console.log(JSON.stringify(out,null,1).slice(0,3500));
  await p.close();
}
await b.close();
