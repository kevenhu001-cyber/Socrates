import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const urls = { ref:'http://127.0.0.1:4173/c/local-demo-conversation', next:'http://127.0.0.1:5180/chat/local-stub-rlc' };
const out = {};
for (const [tag,url] of Object.entries(urls)) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForTimeout(2500);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(400); }
  const data = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; const p=s.querySelector('path'); return { rect:r(s), vb:s.getAttribute('viewBox'), pathStroke:p?getComputedStyle(p).stroke:null, pathSw:p?getComputedStyle(p).strokeWidth:null }; };
    const o = { url: location.pathname };
    const h1 = document.querySelector('h1');
    const tbtn = h1 && h1.querySelector('button');
    o.title = tbtn ? { text:(tbtn.textContent||'').trim().slice(0,30), rect:r(tbtn), style:st(tbtn,['fontSize','fontWeight','lineHeight','color','borderRadius','padding','height','gap','backgroundColor']), svg: svgOf(tbtn) } : null;
    o.headerRight = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56&&b.x>900}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,20),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['borderRadius','padding','gap','fontSize','fontWeight','color','backgroundColor']),svg:svgOf(e)}));
    // user bubble
    o.bubble = (() => { const els=[...document.querySelectorAll('main *')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&parseFloat(s.borderRadius)>=12&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&b.height<200&&b.y>60&&b.y<700&&e.children.length<=4}); const el=els.find(e=>getComputedStyle(e).backgroundColor.startsWith('rgb(23')||getComputedStyle(e).backgroundColor.startsWith('rgb(4'))||els[0]; return el?{cls:String(el.className).slice(0,60),rect:r(el),style:st(el,['backgroundColor','borderRadius','padding','maxWidth','color','fontSize','lineHeight'])}:null; })();
    // composer form
    o.composer = (() => { const f=document.querySelector('form,[class*=composer],[class*=Composer]'); const box=[...document.querySelectorAll('form *, main > *')].find(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&b.y>700&&b.y<900&&parseFloat(s.borderRadius)>=16&&b.height>60}); return box?{cls:String(box.className).slice(0,60),rect:r(box),style:st(box,['backgroundColor','borderRadius','padding','border','boxShadow'])}:null; })();
    // composer buttons
    o.composerButtons = [...document.querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>700}).map(e=>({aria:e.getAttribute('aria-label'),text:(e.textContent||'').trim().slice(0,20),rect:r(e),style:st(e,['borderRadius','padding','color','backgroundColor','gap','fontSize','fontWeight','opacity']),svg:svgOf(e)}));
    o.scrollBtn = (() => { const b=[...document.querySelectorAll('button')].find(e=>vis(e)&&/scroll|bottom/i.test(e.getAttribute('aria-label')||'')); return b?{rect:r(b),style:st(b,['borderRadius','backgroundColor','color','boxShadow','border']),svg:svgOf(b)}:null; })();
    return o;
  });
  out[tag] = data;
  await page.screenshot({path:`scratch-shots/align/tdirect-${tag}.png`});
  await page.close();
}
writeFileSync('scratch-shots/align/verify-thread2.json', JSON.stringify(out,null,1));
await browser.close();
console.log('done');
