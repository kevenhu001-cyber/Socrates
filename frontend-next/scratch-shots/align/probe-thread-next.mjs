import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
const b=page.getByText('Essential cookies only'); await page.waitForTimeout(600); if (await b.count()) await b.first().click().catch(()=>{});
await page.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>120 && !/Loading projects|Loading chats/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; const p=s.querySelector('path'); return { rect:r(s), vb:s.getAttribute('viewBox'), color:getComputedStyle(s).color, pathFill:p?getComputedStyle(p).fill:null, pathStroke:p?getComputedStyle(p).stroke:null, pathSw:p?getComputedStyle(p).strokeWidth:null }; };
  const o = { url: location.pathname };
  o.title = (() => { const h = [...document.querySelectorAll('h1,h2,button')].filter(e=>vis(e)&&e.getBoundingClientRect().y<60&&(e.textContent||'').trim().length>2&&e.getBoundingClientRect().x>260)[0]; return h?{tag:h.tagName,text:(h.textContent||'').trim().slice(0,40),rect:r(h),style:st(h,['fontSize','fontWeight','lineHeight','color','borderRadius','padding','height'])}:null; })();
  o.headerRight = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56&&b.x>900}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,20),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['borderRadius','padding','gap','fontSize','fontWeight','color','height','width','backgroundColor']),svg:svgOf(e)}));
  // user bubble: find elements right-aligned with colored bg
  o.bubbles = [...document.querySelectorAll('main *')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&b.x>280&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&parseFloat(s.borderRadius)>=10&&b.height>20&&b.height<400&&(e.children.length<8);}).slice(0,10).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,50),rect:r(e),style:st(e,['backgroundColor','borderRadius','padding','color','fontSize','lineHeight'])}));
  // message containers
  o.msgs = [...document.querySelectorAll('main article, main [class*=essage], main [data-message-id], main [class*=urn]')].filter(vis).slice(0,8).map(e=>({cls:String(e.className).slice(0,60), rect:r(e), fs:getComputedStyle(e).fontSize}));
  o.scrollBtn = (() => { const b = [...document.querySelectorAll('button')].find(e => vis(e) && /scroll|bottom/i.test((e.getAttribute('aria-label')||'')+(e.getAttribute('title')||''))); return b?{aria:b.getAttribute('aria-label'),rect:r(b),style:st(b,['borderRadius','width','height','backgroundColor','border','boxShadow']),svg:svgOf(b)}:null; })();
  const ta = document.querySelector('textarea,[contenteditable="true"]');
  o.composer = ta ? (() => { let box=ta; for (let i=0;i<8&&box.parentElement;i++){box=box.parentElement;const s=getComputedStyle(box);if(parseFloat(s.borderRadius)>=20)break;} return {rect:r(box), style:st(box,['backgroundColor','borderRadius','padding','border','boxShadow'])}; })() : null;
  o.text = document.body.innerText.slice(0,400);
  return o;
});
await page.screenshot({path:'scratch-shots/align/next-thread.png'});
writeFileSync('scratch-shots/align/next-thread.json', JSON.stringify(data,null,1));
await browser.close();
console.log(JSON.stringify(data,null,1).slice(0,4000));
