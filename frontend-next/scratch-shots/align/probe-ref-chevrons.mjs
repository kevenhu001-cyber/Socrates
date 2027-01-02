import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded'});
await p.waitForFunction(() => document.body.innerText.length>80, {timeout:15000}).catch(()=>{});
await p.waitForTimeout(1200);
await p.locator('button[aria-label*="sidebar" i], button[aria-label*="navigation" i], button[aria-label*="menu" i]').first().click().catch(()=>{});
await p.waitForTimeout(900);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const inside = e => e.getBoundingClientRect().x < 258 && vis(e);
  // chevron opacity in section heads
  const heads = [...document.querySelectorAll('button')].filter(e=>/^(Projects|Recents)/.test((e.textContent||'').trim())&&inside(e));
  const chevrons = heads.map(e=>{
    const svg = e.querySelector('svg');
    return { t:(e.textContent||'').trim().slice(0,10), svgOp: svg ? getComputedStyle(svg).opacity : null, svgRect: svg ? r(svg) : null };
  });
  // section trailing actions: small buttons right of heads
  const acts = [...document.querySelectorAll('button')].filter(e=>{const b2=e.getBoundingClientRect(); return inside(e)&&b2.width<=32&&b2.y>200&&b2.y<400});
  const actions = acts.map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),op:getComputedStyle(e).opacity,svgSize:(()=>{const s=e.querySelector('svg');return s?r(s):null})()}));
  // recent row actions visibility
  const racts = [...document.querySelectorAll('button')].filter(e=>{const b2=e.getBoundingClientRect(); return inside(e)&&b2.y>380&&b2.width<=32});
  const rowActs = racts.map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),op:getComputedStyle(e).opacity})).slice(0,4);
  // gaps: positions of heads + first rows for spacing analysis
  const positions = [...document.querySelectorAll('a,button')].filter(e=>inside(e)&&e.getBoundingClientRect().y>50&&e.getBoundingClientRect().y<450&&e.getBoundingClientRect().width>100).map(e=>({t:(e.textContent||'').trim().slice(0,16),y:+e.getBoundingClientRect().y.toFixed(1),h:+e.getBoundingClientRect().height.toFixed(1)}));
  return { chevrons, actions, rowActs, positions };
});
console.log(JSON.stringify(out,null,1));
await b.close();
