import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const PROBE = () => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2)}; };
  const cs = (el, props) => { if(!el) return null; const s = getComputedStyle(el); const o={}; for(const p of props) o[p]=s[p]; return o; };
  const vis = el => { if(!el) return false; const b = el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const BOX = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','gap','border','borderWidth','borderColor','boxShadow','width','height','display','alignItems','justifyContent','letterSpacing'];
  const out = {};

  // sidebar container: element at left edge full height with largest width <=320
  const side = [...document.querySelectorAll('aside,nav,div')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.x===0 && b.y===0 && b.width>=200 && b.width<=320 && b.height>=innerHeight-2; }).sort((a,b)=>a.getBoundingClientRect().width-b.getBoundingClientRect().width)[0];
  out.sidebar = side ? { rect:r(side), style:cs(side,['backgroundColor','padding','borderRight','width','border']) } : null;

  // top-level clickable rows inside sidebar: text row elements
  const rows = [...document.querySelectorAll('a,button')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.x>=0 && b.x<80 && b.width>=150 && b.width<=280 && b.height>=20 && b.height<=60 && b.y<innerHeight; });
  const seen = new Set();
  out.sidebarRows = [];
  for (const e of rows) {
    const rect = r(e);
    const key = rect.x+','+rect.y+','+rect.w;
    if (seen.has(key)) continue; seen.add(key);
    const svg = e.querySelector('svg');
    const labelEl = [...e.querySelectorAll('span,strong,p')].find(x => (x.textContent||'').trim().length>0 && x.children.length===0);
    out.sidebarRows.push({
      kind: e.tagName.toLowerCase(),
      text: (e.textContent||'').trim().slice(0,40),
      aria: e.getAttribute('aria-label')||null,
      rect,
      style: cs(e, BOX),
      label: labelEl ? { rect:r(labelEl), style:cs(labelEl,['fontSize','fontWeight','lineHeight','color']) } : null,
      svg: svg && vis(svg) ? { rect:r(svg), vb:svg.getAttribute('viewBox'), href: svg.querySelector('use') ? svg.querySelector('use').getAttribute('href') : null, html: svg.querySelector('use') ? null : svg.outerHTML } : (svg ? {hidden:true, href: svg.querySelector('use')?svg.querySelector('use').getAttribute('href'):null} : null),
    });
  }

  // section labels (Projects / Recents) - generic detection by text
  out.sections = {};
  for (const t of ['Projects','Recents']) {
    const el = [...document.querySelectorAll('h1,h2,h3,span,div,button,a')].find(x => vis(x) && (x.textContent||'').trim()===t && x.children.length===0);
    if (el) {
      let row = el; for (let i=0;i<5 && row.parentElement;i++){ if (row.tagName==='BUTTON'||row.tagName==='A'||row.getBoundingClientRect().height>=30) break; row=row.parentElement; }
      out.sections[t] = { leaf:{rect:r(el), style:cs(el,['fontSize','fontWeight','lineHeight','color'])}, row:{tag:row.tagName, rect:r(row), style:cs(row,['padding','gap','borderRadius','backgroundColor','color','height'])}, svg: (()=>{const s=row.querySelector('svg'); return s?{rect:r(s), vb:s.getAttribute('viewBox'), html:s.querySelector('use')?null:s.outerHTML}:null;})() };
    }
  }

  // header buttons (top 56px across page)
  out.topControls = [...document.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return vis(e) && b.y<56 && b.height<=48; }).map(e => {
    const svg = e.querySelector('svg');
    return { aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,30), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','width','height','padding','fontSize','fontWeight','gap','border','opacity']), svg: svg ? {rect:r(svg), vb:svg.getAttribute('viewBox'), href: svg.querySelector('use')?svg.querySelector('use').getAttribute('href'):null, html: svg.querySelector('use')?null:svg.outerHTML} : null };
  });

  // composer: editor and its box
  const ed = document.querySelector('[contenteditable=true], textarea');
  out.editor = ed ? { tag: ed.tagName, rect:r(ed), style:cs(ed,['fontSize','lineHeight','color','fontWeight','padding','minHeight','maxHeight']) } : null;
  if (ed) {
    let el = ed; out.editorAncestors = [];
    for (let i=0;i<10 && el.parentElement;i++){ el=el.parentElement; const b=el.getBoundingClientRect(); if (b.width<200) continue; out.editorAncestors.push({tag:el.tagName, cls:String(el.className).slice(0,60), rect:r(el), style:cs(el,['backgroundColor','borderRadius','padding','paddingTop','paddingBottom','paddingLeft','paddingRight','gap','border','boxShadow','minHeight','height','maxWidth','width','display','alignItems','flexDirection'])}); if (out.editorAncestors.length>=7) break; }
  }
  out.composerButtons = [...document.querySelectorAll('button')].filter(e => { const b=e.getBoundingClientRect(); if(!vis(e)) return false; const edb = ed ? ed.getBoundingClientRect() : null; return b.y>380 && b.y<520 && b.x>380 && b.x<1300 && b.width<=200; }).map(e => {
    const svg = e.querySelector('svg');
    return { aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','width','height','padding','fontSize','fontWeight','gap','border','opacity']), svg: svg ? {rect:r(svg), vb:svg.getAttribute('viewBox'), href: svg.querySelector('use')?svg.querySelector('use').getAttribute('href'):null, fill:getComputedStyle(svg).fill, stroke:getComputedStyle(svg).stroke, html: svg.querySelector('use')?null:svg.outerHTML} : null };
  });

  // greeting
  const greet = [...document.querySelectorAll('h1,h2,div,p,span')].filter(e=>{const b=e.getBoundingClientRect(); const t=(e.textContent||'').trim(); return vis(e) && b.width>150 && b.y>250 && b.y<500 && t.length>5 && t.length<70 && e.children.length<=2;}).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
  out.greeting = greet ? { text:greet.textContent.trim().slice(0,70), rect:r(greet), style:cs(greet,['fontSize','fontWeight','lineHeight','color','margin','textAlign']) } : null;

  // visible svgs inventory (first 40)
  out.svgs = [...document.querySelectorAll('svg')].filter(vis).slice(0,60).map(s => {
    const use = s.querySelector('use');
    const b = s.getBoundingClientRect();
    return { rect:{x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}, vb:s.getAttribute('viewBox'), href: use?use.getAttribute('href'):null, fill:getComputedStyle(s).fill, stroke:getComputedStyle(s).stroke, html: use?null:s.outerHTML };
  });

  out.root = { bodyBg:getComputedStyle(document.body).backgroundColor, htmlBg:getComputedStyle(document.documentElement).backgroundColor, bodyColor:getComputedStyle(document.body).color };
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
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(400); }
  out[tag] = await page.evaluate(PROBE);
  await page.close();
}
writeFileSync('scratch-shots/align/both-detail.json', JSON.stringify(out,null,1));
await browser.close();
console.log('written');
