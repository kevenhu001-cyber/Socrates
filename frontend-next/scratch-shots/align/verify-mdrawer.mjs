import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
  const p = await ctx.newPage();
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(2200);
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.locator('button[aria-label*="navigation" i], button[aria-label*="sidebar" i], button[aria-label*="menu" i]').first().click().catch(()=>{});
  await p.waitForTimeout(1000);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const inside = e => e.getBoundingClientRect().x < 258 && vis(e);
    const rows = [...document.querySelectorAll('a,button')].filter(e=>inside(e)&&e.getBoundingClientRect().y>40&&e.getBoundingClientRect().y<700&&e.getBoundingClientRect().width>80&&!/Upgrade/.test(e.textContent)).map(e=>({t:(e.textContent||'').trim().slice(0,18),x:+e.getBoundingClientRect().x.toFixed(1),y:+e.getBoundingClientRect().y.toFixed(1),w:+e.getBoundingClientRect().width.toFixed(1),h:+e.getBoundingClientRect().height.toFixed(1)})).slice(0,14);
    const acts = [...document.querySelectorAll('button')].filter(e=>{const b2=e.getBoundingClientRect();return inside(e)&&b2.width<=46&&b2.y>150&&b2.y<700}).map(e=>({aria:(e.getAttribute('aria-label')||'').slice(0,22),x:+e.getBoundingClientRect().x.toFixed(1),y:+e.getBoundingClientRect().y.toFixed(1),w:+e.getBoundingClientRect().width.toFixed(1),h:+e.getBoundingClientRect().height.toFixed(1),op:getComputedStyle(e).opacity})).slice(0,10);
    const up = [...document.querySelectorAll('a,button')].filter(e=>(e.textContent||'').trim()==='Upgrade'&&vis(e)).map(e=>r(e));
    const dlg = document.querySelector('[class*=drawer__dialog], [class*=codex-dialog]');
    const footer = [...document.querySelectorAll('button,a')].filter(e=>inside(e)&&e.getBoundingClientRect().y>740).map(e=>({t:(e.textContent||'').trim().slice(0,14).replace(/\n/g,'|'),x:+e.getBoundingClientRect().x.toFixed(1),y:+e.getBoundingClientRect().y.toFixed(1),w:+e.getBoundingClientRect().width.toFixed(1),h:+e.getBoundingClientRect().height.toFixed(1)}));
    return { dlgBg: dlg ? getComputedStyle(dlg).backgroundColor : null, rows, acts, up, footer };
  });
  console.log('===',tag);
  console.log(JSON.stringify(out));
  await p.screenshot({path:`scratch-shots/align/md2-${tag}.png`});
  await p.close(); await ctx.close();
}
await b.close();
