import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const out = {};

async function prep(page, tag) {
  await page.goto(tag==='ref'?'http://127.0.0.1:4173/':'http://127.0.0.1:5180/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1000);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
}

function collect() {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const cs = (el, props) => { if(!el) return null; const s=getComputedStyle(el); const o={}; for(const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const svgs = [...document.querySelectorAll('svg')].filter(vis).map(s => {
    const use=s.querySelector('use'); const b=s.getBoundingClientRect();
    return { rect:{x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}, vb:s.getAttribute('viewBox'), href:use?use.getAttribute('href'):null, html:use?null:s.outerHTML.slice(0,1400), label:(()=>{let e=s; for(let i=0;i<5&&e;i++){ const a=e.getAttribute&&(e.getAttribute('aria-label')||e.getAttribute('title')); if(a) return a; e=e.parentElement;} return '';})() };
  });
  const buttons = [...document.querySelectorAll('button,a')].filter(vis).map(e => ({ aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,24), rect:r(e), style:cs(e,['fontSize','fontWeight','color','backgroundColor','borderRadius','padding','width','height','gap','border','boxShadow','opacity']) })).filter(b => b.rect.y > 52);
  return { svgs, buttons: buttons.slice(0,80), bodyText: document.body.innerText.slice(0,600) };
}

for (const tag of ['ref','next']) {
  const page = await ctx.newPage();
  await prep(page, tag);
  if (tag==='ref') {
    await page.getByText('Local demo conversation').first().click().catch(()=>{});
  } else {
    const link = page.locator('aside a, nav a').filter({hasText:'品质因数与带宽'}).first();
    if (await link.count()) await link.click().catch(()=>{});
    else await page.locator('a[href*="/chat/"]').first().click().catch(()=>{});
  }
  await page.waitForTimeout(2200);
  out[tag+'-thread'] = await page.evaluate(collect);
  await page.screenshot({path:`scratch-shots/align/probe3-${tag}-thread.png`});
  // open More menu / thread options
  await page.keyboard.press('Escape').catch(()=>{});
  await page.close();
}
// menus: ref More button, next More button
for (const tag of ['ref','next']) {
  const page = await ctx.newPage();
  await prep(page, tag);
  const trigger = page.locator(tag==='ref' ? 'button:has-text("More")' : 'button[aria-label="More"]').first();
  if (await trigger.count()) {
    await trigger.click().catch(()=>{});
    await page.waitForTimeout(600);
    out[tag+'-menu'] = await page.evaluate(() => {
      const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
      const pop = [...document.querySelectorAll('[role=menu],[role=dialog]')].find(e => e.getBoundingClientRect().width>80);
      if (!pop) return null;
      const cs = getComputedStyle(pop);
      const items = [...pop.querySelectorAll('[role=menuitem],[role=menuitemradio],button,a')].slice(0,20).map(e => {
        const s = getComputedStyle(e);
        const svg = e.querySelector('svg');
        return { text:(e.textContent||'').trim().slice(0,30), rect:r(e), style:{fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,color:s.color,backgroundColor:s.backgroundColor,borderRadius:s.borderRadius,padding:s.padding,gap:s.gap,minHeight:s.minHeight}, svg: svg ? {rect:r(svg), href: svg.querySelector('use')?svg.querySelector('use').getAttribute('href'):null, html: svg.querySelector('use')?null:svg.outerHTML.slice(0,300)} : null };
      });
      return { rect:r(pop), style:{backgroundColor:cs.backgroundColor,borderRadius:cs.borderRadius,padding:cs.padding,boxShadow:cs.boxShadow,border:cs.border,backdropFilter:cs.backdropFilter}, items };
    });
    await page.screenshot({path:`scratch-shots/align/probe3-${tag}-menu.png`});
  }
  await page.close();
}
await browser.close();
writeFileSync('scratch-shots/align/thread-menu-both.json', JSON.stringify(out,null,1));
console.log('done');
