import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });

async function prep(page, url, tag) {
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1200);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(400); }
}

function probe() {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2)}; };
  const cs = (el, props) => { const s=getComputedStyle(el); const o={}; for(const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const out = {};
  // aside/nav bounds
  out.aside = [...document.querySelectorAll('aside,nav')].filter(e=>{const b=e.getBoundingClientRect();return b.x===0&&b.height>600;}).map(e=>({tag:e.tagName, cls:String(e.className).slice(0,80), rect:r(e), style:cs(e,['width','padding','backgroundColor','overflowY','scrollbarGutter'])}));
  // find Projects heading element
  const heads = [...document.querySelectorAll('button,a,h2,h3')].filter(e => vis(e) && /^(Projects|Recents|Chats|项目|最近)/.test((e.textContent||'').trim()));
  out.heads = heads.slice(0,8).map(h => {
    // find section container: closest element with rect width >= 200 and containing h
    let sec = h; for (let i=0;i<7&&sec.parentElement;i++){ sec = sec.parentElement; if (sec.getBoundingClientRect().width >= 230 && sec.getBoundingClientRect().width <= 300) break; }
    const descendants = [...sec.querySelectorAll('button,a,svg')].filter(vis).slice(0,14).map(e => ({tag:e.tagName, aria:e.getAttribute('aria-label')||null, text:(e.textContent||'').trim().slice(0,20), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','padding','width','height','gap','fontSize','fontWeight','lineHeight','opacity']), svg: e.tagName==='svg' ? {vb:e.getAttribute('viewBox'), href:e.querySelector('use')?.getAttribute('href')||null} : null}));
    return { tag:h.tagName, text:(h.textContent||'').trim().slice(0,30), rect:r(h), style:cs(h,['padding','gap','borderRadius','height','fontSize','fontWeight','lineHeight','color']), section: {rect:r(sec), cls:String(sec.className).slice(0,80), style:cs(sec,['padding','display','flexDirection','gap','width'])}, descendants };
  });
  // sidebar header buttons & brand
  const searchBtn = [...document.querySelectorAll('button')].find(e => vis(e) && ['Search','Search chats'].includes(e.getAttribute('aria-label')||''));
  const hideBtn = [...document.querySelectorAll('button')].find(e => vis(e) && ['Hide sidebar','Show sidebar','Collapse sidebar'].includes(e.getAttribute('aria-label')||''));
  out.headerButtons = [searchBtn, hideBtn].filter(Boolean).map(b => ({aria:b.getAttribute('aria-label'), rect:r(b), style:cs(b,['color','backgroundColor','borderRadius','padding','width','height','gap']), svgs:[...b.querySelectorAll('svg')].map(s=>({rect:r(s), color:getComputedStyle(s).color, vb:s.getAttribute('viewBox'), href:s.querySelector('use')?.getAttribute('href')||null}))}));
  const brand = [...document.querySelectorAll('a,div')].filter(e=>vis(e)).find(e=>{const b=e.getBoundingClientRect(); return b.x>=10&&b.x<30&&b.y>=10&&b.y<40&&b.height<=40&&/ChatGPT|Socrates/.test((e.textContent||'').trim())&&(e.textContent||'').trim().length<20;});
  out.brand = brand ? {tag:brand.tagName, text:(brand.textContent||'').trim(), rect:r(brand), style:cs(brand,['fontSize','fontWeight','lineHeight','color','gap','padding','display','alignItems'])} : null;
  // main header right controls
  out.topRight = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect(); return vis(e) && b.y<56 && b.x>1000;}).map(e=>({aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,24), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','padding','gap','fontSize','fontWeight','opacity','border','borderColor']), svgs:[...e.querySelectorAll('svg')].map(s=>({rect:r(s), color:getComputedStyle(s).color, fill:getComputedStyle(s).fill, vb:s.getAttribute('viewBox'), href:s.querySelector('use')?.getAttribute('href')||null}))}));
  return out;
}

for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await prep(page, url, tag);
  const data = await page.evaluate(probe);
  writeFileSync(`scratch-shots/align/structure-${tag}.json`, JSON.stringify(data,null,1));
  console.log('==',tag);
  console.log(JSON.stringify(data,null,1).slice(0,6000));
  await page.close();
}
await browser.close();
