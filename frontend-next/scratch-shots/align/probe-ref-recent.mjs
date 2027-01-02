import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const P = ['display','padding','margin','gap','width','height','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','alignItems','overflow','position','opacity'];
  const a = [...document.querySelectorAll('aside a')].find(e => (e.getAttribute('href')||'').includes('/c/') && e.getBoundingClientRect().width>0);
  const chain = []; let e = a;
  for (let i=0;i<8 && e;i++){ chain.push({tag:e.tagName,cls:String(e.getAttribute('class')||'').slice(0,95),rect:r(e),style:st(e,P),text:e===a?'':(e.children.length===0?(e.textContent||'').trim().slice(0,30):''),kids:[...e.children].filter(c=>c!==chain[chain.length-1]?.el).slice(0,4).map(c=>({tag:c.tagName,cls:String(c.getAttribute('class')||'').slice(0,60),rect:r(c),aria:c.getAttribute('aria-label')}))}); chain[chain.length-1].el=e; e=e.parentElement; }
  for (const c of chain) delete c.el;
  // the "No projects" label chain
  const np = [...document.querySelectorAll('aside *')].find(e => (e.textContent||'').trim()==='No projects' && e.children.length===0);
  const npChain = []; e = np;
  for (let i=0;i<4 && e;i++){ npChain.push({tag:e.tagName,cls:String(e.getAttribute('class')||'').slice(0,90),rect:r(e),style:st(e,P)}); e=e.parentElement; }
  // more rows: get every anchor in the recent list region to measure row spacing
  const allRows = [...document.querySelectorAll('aside a')].filter(x => x.getBoundingClientRect().y > 300 && x.getBoundingClientRect().width>0).map(x => ({text:(x.textContent||'').trim().slice(0,30), rect:r(x), style:st(x,P)}));
  return { chain, npChain, allRows, aHTML: a?.outerHTML.slice(0,1500), aParentHTML: a?.parentElement?.outerHTML.slice(0,2200) };
});
console.log(JSON.stringify(data,null,1).slice(0,9000));
await browser.close();
