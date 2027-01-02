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
    const inside = e => e.getBoundingClientRect().x < 258 && vis(e);
    const o = {};
    // brand row: first text at top of drawer
    const brandEl = [...document.querySelectorAll('a,button,div,span')].find(e=>inside(e)&&/^(ChatGPT|Socrates)$/.test((e.textContent||'').trim())&&e.getBoundingClientRect().y<60&&e.getBoundingClientRect().height<50);
    o.brand = brandEl ? {rect:r(brandEl),style:st(brandEl,['fontSize','fontWeight','color'])} : null;
    // header buttons in drawer (search/close)
    o.headBtns = [...document.querySelectorAll('button')].filter(e=>inside(e)&&e.getBoundingClientRect().y<60).map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),cls:String(e.className).slice(0,40)}));
    // drawer header container
    // footer: account block
    const acc = [...document.querySelectorAll('button,a')].filter(e=>inside(e)&&e.getBoundingClientRect().y>750);
    o.footerItems = acc.map(e=>({t:(e.textContent||'').trim().slice(0,20).replace(/\n/g,'|'),tag:e.tagName,rect:r(e),cls:String(e.className).slice(0,44),style:st(e,['fontSize','fontWeight','color','backgroundColor','borderRadius','padding','height'])}));
    // upgrade pill in drawer footer
    // avatar
    const av = [...document.querySelectorAll('img,[class*=avatar],[class*=Avatar]')].find(e=>inside(e)&&e.getBoundingClientRect().y>750);
    o.avatar = av ? {rect:r(av),cls:String(av.className).slice(0,40)} : null;
    // recent row action buttons in drawer (visible?)
    const rr = [...document.querySelectorAll('a')].find(e=>inside(e)&&e.getBoundingClientRect().y>400&&e.getBoundingClientRect().y<700&&(e.textContent||'').trim().length>3);
    if (rr) {
      let rowRoot = rr;
      for (let i=0;i<4&&rowRoot.parentElement;i++){ if (rowRoot.parentElement.querySelector('button')) { rowRoot = rowRoot.parentElement; break; } rowRoot = rowRoot.parentElement; }
      o.recentRowActions = [...rowRoot.querySelectorAll('button')].map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),op:getComputedStyle(e).opacity,color:getComputedStyle(e).color})).slice(0,3);
      // row item height
      o.recentItemRect = r(rowRoot);
      o.recentLinkRect = r(rr);
    }
    // gaps between section groups: y positions of section heads
    return o;
  });
  console.log('===',tag);
  console.log(JSON.stringify(out,null,1));
  await p.close(); await ctx.close();
}
await b.close();
