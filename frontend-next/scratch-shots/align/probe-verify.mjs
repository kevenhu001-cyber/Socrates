import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';


const COLLECT = () => {
const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; const p=s.querySelector('path'); return { rect:r(s), vb:s.getAttribute('viewBox'), color:getComputedStyle(s).color, pathFill:p?getComputedStyle(p).fill:null, pathStroke:p?getComputedStyle(p).stroke:null, pathSw:p?getComputedStyle(p).strokeWidth:null, opacity:getComputedStyle(s).opacity }; };
  
  const out = {};
  const inRail = e => e.getBoundingClientRect().x < 260;
  // every visible rail row (a/button) top-down
  out.railRows = [...document.querySelectorAll('a,button')].filter(e => vis(e) && inRail(e) && e.getBoundingClientRect().width > 150)
    .map(e => ({ tag:e.tagName, text:(e.textContent||'').trim().slice(0,30), aria:e.getAttribute('aria-label'), cls:(e.className&&e.className.baseVal!==undefined?'':String(e.className)).slice(0,60), rect:r(e), style:st(e,['backgroundColor','borderRadius','padding','gap','fontSize','fontWeight','lineHeight','height','color']) }));
  // nav rows detail: icon + text positions
  out.navDetail = {};
  for (const t of ['New chat','Images','Library','Plugins','More','Search']) {
    const el = [...document.querySelectorAll('a,button')].filter(e => vis(e) && inRail(e) && (e.textContent||'').trim() === t)[0];
    if (!el) continue;
    const spans = [...el.querySelectorAll('span')].filter(s => vis(s));
    const textSpan = [...spans].reverse().find(s => (s.textContent||'').trim() === t);
    out.navDetail[t] = { rect:r(el), svg:svgOf(el), text: textSpan ? {rect:r(textSpan), style:st(textSpan,['fontSize','fontWeight','lineHeight','color'])} : null };
  }
  // section heads
  out.heads = {};
  for (const t of ['Projects','Chats','Recents']) {
    const btn = [...document.querySelectorAll('a,button')].filter(e => vis(e) && inRail(e) && (e.textContent||'').trim().startsWith(t) && e.getBoundingClientRect().width > 150)[0];
    if (!btn) continue;
    const leaf = [...btn.querySelectorAll('span,h2')].find(s => (s.textContent||'').trim() === t) || btn;
    const row = btn.parentElement;
    out.heads[t] = {
      btn: { tag:btn.tagName, rect:r(btn), style:st(btn,['padding','gap','fontSize','fontWeight','lineHeight','borderRadius','color','height']), svg:svgOf(btn) },
      leaf: { tag:leaf.tagName, rect:r(leaf), style:st(leaf,['fontSize','fontWeight','color']) },
      row: row ? { rect:r(row), style:st(row,['padding','gap','height']), kids:[...row.children].map(k=>({tag:k.tagName, rect:r(k), cls:String(k.className).slice(0,50)})) } : null,
    };
  }
  // recent rows
  out.recentRows = [...document.querySelectorAll('a,button')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && inRail(e) && b.y > 340 && b.height <= 44 && b.width > 150; }).slice(0,4)
    .map(e => ({ tag:e.tagName, text:(e.textContent||'').trim().slice(0,30), rect:r(e), style:st(e,['backgroundColor','borderRadius','padding','fontSize','fontWeight','color','height']) }));
  // footer
  const aside = document.querySelector('aside,nav');
  out.footer = aside ? [...aside.querySelectorAll('a,button')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.bottom > window.innerHeight - 90; }).map(e => ({tag:e.tagName, text:(e.textContent||'').trim().slice(0,24), aria:e.getAttribute('aria-label'), rect:r(e), style:st(e,['borderRadius','padding','fontSize','fontWeight','color','height','backgroundColor','gap']), svg:svgOf(e)})) : null;
  // greeting
  const greet = [...document.querySelectorAll('h1,h2,p')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y>200 && b.y<500 && (e.textContent||'').trim().length>4; }).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
  out.greeting = greet ? { text:greet.textContent.trim().slice(0,50), rect:r(greet), style:st(greet,['fontSize','fontWeight','lineHeight','letterSpacing','color']) } : null;
  // composer
  const ta = document.querySelector('textarea,[contenteditable="true"]');
  if (ta) {
    let box = ta; for (let i=0;i<8 && box.parentElement;i++){ box=box.parentElement; const s=getComputedStyle(box); if (parseFloat(s.borderRadius)>=20) break; }
    out.composerBox = { rect:r(box), style:st(box,['backgroundColor','borderRadius','padding','border','boxShadow','minHeight']) };
    out.composerBtns = [...box.querySelectorAll('button')].filter(vis).map(e => ({text:(e.textContent||'').trim().slice(0,16), aria:e.getAttribute('aria-label'), rect:r(e), style:st(e,['backgroundColor','borderRadius','padding','color','opacity','gap','fontSize','height']), svg:svgOf(e)}));
  }
  // header right cluster + left buttons
  out.topBtns = [...document.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y<56 && (b.x>900 || (b.x>100 && b.x<280)); }).map(e => ({tag:e.tagName, text:(e.textContent||'').trim().slice(0,20), aria:e.getAttribute('aria-label'), rect:r(e), style:st(e,['borderRadius','padding','gap','fontSize','fontWeight','lineHeight','color','height','width','border','backgroundColor']), svg:svgOf(e)}));
  return out;
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const out = {};
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1400);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(400); }
  out[tag] = await page.evaluate(COLLECT);
  await page.screenshot({path:`scratch-shots/align/${tag}-verify.png`});
  await page.close();
}
writeFileSync('scratch-shots/align/verify-home.json', JSON.stringify(out,null,1));
await browser.close();
console.log('written verify-home.json');
