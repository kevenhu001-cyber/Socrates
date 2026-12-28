import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForTimeout(600);
const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{});
await page.click('a[href="/chat/local-stub-rlc"]');
await page.waitForURL(/chat/);
await page.waitForFunction(() => !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(4000);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const o = {};
  const h1 = document.querySelector('h1');
  o.title = h1 ? { text:(h1.textContent||'').trim().slice(0,40), rect:r(h1), style:st(h1,['fontSize','fontWeight','lineHeight']), btn: h1.querySelector('button')?{rect:r(h1.querySelector('button')), style:st(h1.querySelector('button'),['fontSize','fontWeight','lineHeight','borderRadius','padding','height'])}:null } : null;
  o.headerRight = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56&&b.x>900}).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,20),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['borderRadius','color','height','width','backgroundColor'])}));
  const um = [...document.querySelectorAll('main div')].find(e => { const s=getComputedStyle(e); const b=e.getBoundingClientRect(); return vis(e)&&b.x>280&&s.backgroundColor==='rgb(23, 62, 118)'; });
  o.userBubble = um?{rect:r(um), style:st(um,['backgroundColor','borderRadius','padding','color','fontSize','lineHeight'])}:null;
  const ta = document.querySelector('textarea,[contenteditable="true"]');
  if (ta) { let box=ta; for (let i=0;i<8&&box.parentElement;i++){box=box.parentElement;const s=getComputedStyle(box);if(parseFloat(s.borderRadius)>=20)break;} o.composer = {rect:r(box), style:st(box,['backgroundColor','borderRadius','padding','boxShadow'])}; }
  // timestamp divider
  const time = [...document.querySelectorAll('time')].filter(vis)[0];
  o.divider = time?{text:time.textContent,rect:r(time),style:st(time,['fontSize','fontWeight','color','lineHeight'])}:null;
  o.text = document.body.innerText.slice(0,300);
  return o;
});
await page.screenshot({path:'scratch-shots/align/next-thread.png'});
console.log(JSON.stringify(data,null,1));
await browser.close();
