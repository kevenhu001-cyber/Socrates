import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const out = {};
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => document.body.innerText.length>120 && !/Loading projects|Loading chats/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); }
  await page.waitForTimeout(1200);
  // open first recent conversation
  const link = page.locator('a').filter({hasNot: page.locator('svg')}).filter({hasText: /.+/}).nth(4);
  const first = page.locator('aside a, nav a').filter({hasText:/conversation|chat|品质|Understanding|Higher-order|Local/}).first();
  await first.click().catch(async e => { console.log(tag,'click fail',e.message.slice(0,80)); });
  await page.waitForTimeout(2200);
  const data = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; const p=s.querySelector('path'); return { rect:r(s), vb:s.getAttribute('viewBox'), color:getComputedStyle(s).color, pathFill:p?getComputedStyle(p).fill:null, pathStroke:p?getComputedStyle(p).stroke:null, pathSw:p?getComputedStyle(p).strokeWidth:null }; };
    const o = { url: location.pathname };
    // header: title + right buttons
    o.title = (() => { const h = [...document.querySelectorAll('h1,h2,button')].filter(e=>vis(e)&&e.getBoundingClientRect().y<60&&(e.textContent||'').trim().length>2&&e.getBoundingClientRect().x>260)[0]; return h?{tag:h.tagName,text:(h.textContent||'').trim().slice(0,40),rect:r(h),style:st(h,['fontSize','fontWeight','lineHeight','color','borderRadius','padding','height'])}:null; })();
    o.headerRight = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56&&b.x>900}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,20),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['borderRadius','padding','gap','fontSize','fontWeight','color','height','width','backgroundColor']),svg:svgOf(e)}));
    // messages: group rows
    o.msgs = [...document.querySelectorAll('article,[data-message],[class*=message],[class*=Message]')].filter(vis).slice(0,8).map(e=>({cls:String(e.className).slice(0,60), rect:r(e), style:st(e,['backgroundColor','borderRadius','padding','maxWidth','width','fontSize','lineHeight','color'])})).slice(0,8);
    // any bubbles: elements with borderRadius >= 12 and bg not transparent in main area
    o.bubbles = [...document.querySelectorAll('main *, [class*=thread] *, [class*=chat] *')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&b.x>280&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&parseFloat(s.borderRadius)>=10&&b.height>20&&b.height<300&&(e.children.length<6);}).slice(0,6).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,50),rect:r(e),style:st(e,['backgroundColor','borderRadius','padding'])}));
    // scroll-to-bottom button
    o.scrollBtn = (() => { const b = [...document.querySelectorAll('button')].find(e => vis(e) && /scroll|bottom/i.test(e.getAttribute('aria-label')||e.getAttribute('title')||'')); return b?{aria:b.getAttribute('aria-label'),rect:r(b),style:st(b,['borderRadius','width','height','backgroundColor','border','boxShadow']),svg:svgOf(b)}:null; })();
    // message action buttons (copy etc.) — hover first assistant message
    o.text = document.body.innerText.slice(0,300);
    return o;
  });
  out[tag] = data;
  await page.screenshot({path:`scratch-shots/align/${tag}-thread.png`, fullPage:false});
  await page.close();
}
writeFileSync('scratch-shots/align/verify-thread.json', JSON.stringify(out,null,1));
await browser.close();
console.log('done');
