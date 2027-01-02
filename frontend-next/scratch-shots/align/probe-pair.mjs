import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const COLLECT = () => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const LABEL = ['color','backgroundColor','borderRadius','padding','gap','fontSize','fontWeight','lineHeight','height','width','opacity','letterSpacing','border','boxShadow'];
  const svgOf = el => { const s = el && el.querySelector('svg'); if (!s || !vis(s)) return null; const c=getComputedStyle(s); const p=s.querySelector('path'); return { rect:r(s), vb:s.getAttribute('viewBox'), color:c.color, fill:c.fill, stroke:c.stroke, opacity:c.opacity, pathFill: p?getComputedStyle(p).fill:null, pathStroke: p?getComputedStyle(p).stroke:null, pathSw: p?getComputedStyle(p).strokeWidth:null }; };
  const find = (text, pred) => [...document.querySelectorAll('a,button,div,span,p,h1,h2,h3')].filter(e => vis(e) && (e.textContent||'').trim() === text && (!pred || pred(e)))[0];
  const firstClickable = (text) => [...document.querySelectorAll('a,button')].filter(e => vis(e) && (e.textContent||'').trim() === text && e.getBoundingClientRect().x < 60)[0];
  const out = {};
  const aside = [...document.querySelectorAll('aside,nav')].filter(e => { const b=e.getBoundingClientRect(); return b.x === 0 && b.height > 600; }).sort((a,b)=>b.getBoundingClientRect().width-a.getBoundingClientRect().width)[0];
  out.aside = aside ? { tag:aside.tagName, rect:r(aside), style:st(aside,['backgroundColor','width','padding']) } : null;
  out.navRow = {};
  for (const t of ['New chat','Images','Library','Plugins','More','Chat']) {
    const el = firstClickable(t);
    if (!el) continue;
    out.navRow[t] = { rect:r(el), style:st(el,LABEL), svg:svgOf(el), textEl: (()=>{ const s=[...el.querySelectorAll('span')].find(x=>(x.textContent||'').trim()===t); return s?{rect:r(s),style:st(s,['fontSize','fontWeight','lineHeight','color'])}:null; })() };
  }
  out.headerButtons = [...document.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y < 56 && b.x < 280 && e.getBoundingClientRect().x > 100; }).map(e => ({ aria:e.getAttribute('aria-label'), rect:r(e), style:st(e,LABEL), svg:svgOf(e) }));
  // section heads: the Projects / Recents row
  const headNames = ['Projects','Chats','Recents'];
  out.sections = {};
  for (const t of headNames) {
    const leaf = find(t, e => e.getBoundingClientRect().x < 60 && e.getBoundingClientRect().y > 150 && e.getBoundingClientRect().y < 500);
    if (!leaf) continue;
    let row = leaf; for (let i=0;i<5 && row.parentElement;i++){ const b=row.getBoundingClientRect(); if ((row.tagName==='A'||row.tagName==='BUTTON') && b.width>100) break; row=row.parentElement; if (row.getBoundingClientRect().width > 250) break; }
    const headRow = row.parentElement;
    out.sections[t] = {
      leaf: { tag:leaf.tagName, rect:r(leaf), style:st(leaf,LABEL) },
      row: { tag:row.tagName, rect:r(row), style:st(row,LABEL), svg:svgOf(row) },
      container: headRow ? { rect:r(headRow), style:st(headRow,['padding','gap','display','width']), kids:[...headRow.children].map(k=>({tag:k.tagName, aria:k.getAttribute('aria-label'), rect:r(k), style:st(k,LABEL), svg:svgOf(k)})) } : null,
    };
  }
  // recent row (first link under recents)
  const recent = [...document.querySelectorAll('a')].filter(e => vis(e) && /conversation|chat|对话/i.test(decodeURIComponent(e.getAttribute('href')||'')) && e.getBoundingClientRect().x < 60 && e.getBoundingClientRect().y > 300)[0]
    || [...document.querySelectorAll('a,button')].filter(e => vis(e) && e.getBoundingClientRect().x < 60 && e.getBoundingClientRect().y > 340 && e.getBoundingClientRect().width > 150 && e.getBoundingClientRect().height <= 44)[0];
  out.recentRow = recent ? { tag:recent.tagName, href:recent.getAttribute('href'), rect:r(recent), style:st(recent,LABEL), html: recent.outerHTML.slice(0,1200) } : null;
  // account rows
  const acc = [...document.querySelectorAll('button')].filter(e => vis(e) && /profile|account|account menu/i.test(e.getAttribute('aria-label')||''))[0];
  out.account = acc ? { aria:acc.getAttribute('aria-label'), rect:r(acc), style:st(acc,LABEL), html:acc.outerHTML.slice(0,1200), kids:[...acc.children].map(k=>({tag:k.tagName, rect:r(k), style:st(k,['fontSize','fontWeight','color','gap']), text:(k.textContent||'').trim().slice(0,20)})) } : null;
  out.accountParent = acc && acc.parentElement ? { rect:r(acc.parentElement), style:st(acc.parentElement,['padding','gap','minHeight','display','alignItems','justifyContent']), kids:[...acc.parentElement.children].map(k=>({tag:k.tagName, text:(k.textContent||'').trim().slice(0,20), rect:r(k), style:st(k,LABEL), svg:svgOf(k)})) } : null;
  // greeting
  const greet = [...document.querySelectorAll('h1,h2,p,div')].filter(e => { const b=e.getBoundingClientRect(); const t=(e.textContent||'').trim(); return vis(e) && b.y > 250 && b.y < 500 && t.length > 8 && t.length < 70 && e.children.length <= 1; }).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
  out.greeting = greet ? { text:greet.textContent.trim().slice(0,60), rect:r(greet), style:st(greet,LABEL), parent: greet.parentElement ? { rect:r(greet.parentElement), style:st(greet.parentElement,['padding','display','alignItems','justifyContent']) } : null } : null;
  // composer box & controls
  const ta = document.querySelector('textarea,[contenteditable="true"]');
  if (ta) {
    let box = ta; for (let i=0;i<8 && box.parentElement;i++){ box = box.parentElement; const s=getComputedStyle(box); if (s.borderRadius.startsWith('26') || parseFloat(s.borderRadius) >= 20) break; }
    out.composer = { editor:{rect:r(ta), style:st(ta,['fontSize','lineHeight','color','padding'])}, box:{rect:r(box), style:st(box,['backgroundColor','borderRadius','padding','border','boxShadow','gap','minHeight','width','maxWidth'])} };
    out.composerButtons = [...document.querySelectorAll('button')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y > box.getBoundingClientRect().y - 40 && b.y < box.getBoundingClientRect().bottom + 60 && b.width <= 220; }).map(e => ({ aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), style:st(e,LABEL), svg:svgOf(e), inBox: box.contains(e) }));
  }
  // header right (top row > 1000)
  out.topRight = [...document.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y < 56 && b.x > 1000; }).map(e => ({ aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,24), rect:r(e), style:st(e,LABEL), svg:svgOf(e) }));
  return out;
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const out = {};
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1200);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(500); }
  out[tag+'-home'] = await page.evaluate(COLLECT);
  await page.close();
}
writeFileSync('scratch-shots/align/pair-home.json', JSON.stringify(out,null,1));
await browser.close();
console.log('written pair-home.json');
