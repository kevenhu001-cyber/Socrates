import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
  const p = await ctx.newPage();
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(2200);
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.locator('button[aria-label*="navigation" i], button[aria-label*="sidebar" i]').first().click().catch(()=>{});
  await p.waitForTimeout(1000);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    // header area buttons inside drawer (y<52, x in drawer)
    const btns = [...document.querySelectorAll('button,a')].filter(e=>vis(e)&&e.getBoundingClientRect().y<52&&e.getBoundingClientRect().x<258&&e.getBoundingClientRect().width>20&&e.getBoundingClientRect().width<60)
      .map(e=>({aria:(e.getAttribute('aria-label')||'').slice(0,20),...r(e)}));
    const brand = [...document.querySelectorAll('a,span,div')].find(e=>/^(ChatGPT|Socrates)$/.test((e.textContent||'').trim())&&vis(e)&&e.getBoundingClientRect().y<52);
    // row actions
    const ra = [...document.querySelectorAll('button')].filter(e=>{const b2=e.getBoundingClientRect();return vis(e)&&/pin|actions/i.test(e.getAttribute('aria-label')||'')&&b2.y>380&&b2.y<420&&b2.x<258}).map(e=>({aria:(e.getAttribute('aria-label')||'').slice(0,18),...r(e)})).slice(0,2);
    return { btns, brand: brand?{...r(brand),fs:getComputedStyle(brand).fontSize,fw:getComputedStyle(brand).fontWeight}:null, ra };
  });
  console.log('===',tag,JSON.stringify(out));
  await p.close(); await ctx.close();
}
await b.close();
