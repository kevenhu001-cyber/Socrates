import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
  const p = await ctx.newPage();
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1200);
  const opener = p.locator('button[aria-label*="navigation" i], button[aria-label*="menu" i], button[aria-label*="sidebar" i]').first();
  if (await opener.count()) { await opener.click().catch(()=>{}); await p.waitForTimeout(900); }
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const o = {};
    // drawer container: find element containing "New chat" that's wide and tall
    const nc = [...document.querySelectorAll('a,button')].find(e=>(e.textContent||'').trim().startsWith('New chat')&&vis(e));
    if (!nc) return {err:'no new chat'};
    let drawer = nc;
    while (drawer.parentElement && drawer.parentElement.getBoundingClientRect().height < window.innerHeight*0.9) drawer = drawer.parentElement;
    // walk up to the actual drawer panel
    let n = nc;
    const chain = [];
    for (let i=0;i<8&&n;i++){ chain.push({tag:n.tagName,cls:String(n.className).slice(0,60),rect:r(n),bg:getComputedStyle(n).backgroundColor}); n=n.parentElement; }
    o.chain = chain;
    // rows positions
    o.rows = [...document.querySelectorAll('a,button')].filter(e=>vis(e)&&e.getBoundingClientRect().y<700&&e.getBoundingClientRect().width>100&&!/Close|close/.test(e.getAttribute('aria-label')||'')).map(e=>({t:(e.textContent||'').trim().slice(0,20),rect:r(e),fs:getComputedStyle(e).fontSize,fw:getComputedStyle(e).fontWeight,h:getComputedStyle(e).height,pad:getComputedStyle(e).padding})).slice(0,16);
    // chevron presence
    const heads = [...document.querySelectorAll('button')].filter(e=>/^(Projects|Recents)/.test((e.textContent||'').trim())&&vis(e));
    o.heads = heads.map(e=>({t:(e.textContent||'').trim().slice(0,12),rect:r(e),hasSvg:!!e.querySelector('svg'),svgCount:e.querySelectorAll('svg').length,svgSizes:[...e.querySelectorAll('svg')].map(s=>{const b2=s.getBoundingClientRect();return `${+b2.width.toFixed(0)}x${+b2.height.toFixed(0)}@x${+b2.x.toFixed(0)}`})}));
    // recent row action icons
    const rr = [...document.querySelectorAll('a')].find(e=>e.getBoundingClientRect().y>400&&vis(e)&&(e.textContent||'').trim().length>3);
    if (rr) {
      const rowRoot = rr.closest('div');
      const icons = rowRoot ? [...rowRoot.parentElement.querySelectorAll('button')].map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),op:getComputedStyle(e).opacity})) : [];
      o.recentActions = icons.slice(0,3);
    }
    // footer upgrade
    const up = [...document.querySelectorAll('a,button')].find(e=>(e.textContent||'').trim()==='Upgrade'&&vis(e));
    o.upgrade = up ? {rect:r(up)} : null;
    return o;
  });
  console.log('===',tag);
  console.log(JSON.stringify(out,null,1).slice(0,4500));
  await p.close(); await ctx.close();
}
await b.close();
