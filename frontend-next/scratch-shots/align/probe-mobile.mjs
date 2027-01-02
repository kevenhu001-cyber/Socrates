import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
const out = {};
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading projects|Loading chats/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); }
  await page.waitForTimeout(1400);
  out[tag] = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; return { rect:r(s), vb:s.getAttribute('viewBox'), color:getComputedStyle(s).color }; };
    const o = {};
    o.header = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<64}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,20),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['borderRadius','padding','gap','fontSize','fontWeight','color','backgroundColor']),svg:svgOf(e)}));
    // bottom nav / tab bar
    o.tabbar = [...document.querySelectorAll('nav a, [class*=tabbar] a, footer a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>window.innerHeight-90}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,16),rect:r(e),style:st(e,['fontSize','color','backgroundColor']),svg:svgOf(e)}));
    const ta = document.querySelector('textarea,[contenteditable="true"]');
    if (ta) { let box=ta; for (let i=0;i<8&&box.parentElement;i++){box=box.parentElement;const s=getComputedStyle(box);if(parseFloat(s.borderRadius)>=16)break;}
      o.composer = {rect:r(box), style:st(box,['backgroundColor','borderRadius','padding','boxShadow','border'])};
      o.composerBtns = [...box.querySelectorAll('button')].filter(vis).map(e=>({aria:e.getAttribute('aria-label'),text:(e.textContent||'').trim().slice(0,14),rect:r(e),style:st(e,['borderRadius','color','opacity','backgroundColor']),svg:svgOf(e)}));
    }
    const greet = [...document.querySelectorAll('h1,h2,p')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>150&&b.y<500&&(e.textContent||'').trim().length>4}).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
    o.greeting = greet?{text:greet.textContent.trim().slice(0,40),rect:r(greet),style:st(greet,['fontSize','fontWeight','lineHeight','color'])}:null;
    return o;
  });
  await page.screenshot({path:`scratch-shots/align/${tag}-mobile.png`});
  await page.close();
}
writeFileSync('scratch-shots/align/verify-mobile.json', JSON.stringify(out,null,1));
await browser.close();
console.log('done');
