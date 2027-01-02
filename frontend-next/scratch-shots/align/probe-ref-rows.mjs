import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const P = ['display','padding','margin','gap','width','height','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','opacity','alignItems','justifyContent'];
  const aside = document.querySelector('aside');
  const nav = aside.querySelector('nav.sidebar-foreground') || aside.querySelectorAll('nav')[aside.querySelectorAll('nav').length-1];
  const rows = [];
  // every visible clickable inside the sidebar nav (excluding the 0-width rail)
  for (const e of nav.querySelectorAll('a,button')) {
    const b = e.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    const svg = [...e.querySelectorAll('svg')].find(s => s.getBoundingClientRect().width > 0);
    const textEl = [...e.querySelectorAll('span,div')].filter(s => s.getBoundingClientRect().width>0 && (s.textContent||'').trim()).pop();
    rows.push({
      tag: e.tagName, aria: e.getAttribute('aria-label'), text: (e.textContent||'').trim().slice(0,40),
      cls: String(e.getAttribute('class')).slice(0,90),
      rect: r(e), style: st(e,P),
      svg: svg ? {rect:r(svg), vb:svg.getAttribute('viewBox'), color:getComputedStyle(svg).color, href: svg.querySelector('use')?.getAttribute('href')||null, opacity:getComputedStyle(svg).opacity} : null,
      textEl: textEl ? {text:(textEl.textContent||'').trim().slice(0,30), rect:r(textEl), style:st(textEl,['fontSize','fontWeight','lineHeight','color','display'])} : null,
      path: (()=>{const p=[];let x=e;for(let i=0;i<5&&x&&x!==nav;i++){p.unshift(x.tagName+'.'+String(x.getAttribute('class')||'').split(' ').slice(0,2).join('.'));x=x.parentElement;}return p.join(' > ').slice(0,140);})(),
    });
  }
  // also section labels (spans not inside buttons)
  const labels = [...nav.querySelectorAll('span,div,p,h2,h3')].filter(e => { const b=e.getBoundingClientRect(); const t=(e.textContent||'').trim(); return b.width>0 && b.height>0 && t && t.length<24 && !e.closest('a,button') && e.children.length===0; }).map(e => ({text:(e.textContent||'').trim(), rect:r(e), style:st(e,P), cls:String(e.getAttribute('class')).slice(0,90), parentCls:String(e.parentElement.getAttribute('class')).slice(0,90), parentRect:r(e.parentElement)}));
  // footer content deep
  const footer = aside.querySelector('aside > div > div > div:last-child') || [...aside.querySelectorAll('div')].find(e=>{const b=e.getBoundingClientRect(); return b.y>820 && b.width===260;});
  const foot = footer ? (function deep(el,d){ return el && d>=0 ? {tag:el.tagName,cls:String(el.getAttribute('class')||'').slice(0,90),text:el.children.length===0?(el.textContent||'').trim().slice(0,30):'',rect:r(el),style:st(el,P),aria:el.getAttribute('aria-label'),svg:(()=>{const s=[...el.children].find(c=>c.tagName==='svg'||c.querySelector?.(':scope > svg'));const sv=el.tagName==='svg'?el:el.querySelector(':scope > svg');return sv?{rect:r(sv),vb:sv.getAttribute('viewBox'),color:getComputedStyle(sv).color}:null})(),kids:[...el.children].map(k=>deep(k,d-1))} : null; })(footer,5) : null;
  // scroll container children heights to understand sections
  const scroll = nav.querySelector('div.overflow-x-hidden, div[class*="overflow"]') || nav.lastElementChild;
  return { rows, labels, footer: foot, navRect: r(nav) };
});
writeFileSync('scratch-shots/align/ref-rows.json', JSON.stringify(data,null,1));
console.log('navRect', JSON.stringify(data.navRect));
for (const row of data.rows) {
  console.log(`${row.tag} '${row.text}' aria=${row.aria} r=${JSON.stringify(row.rect)} pad=${row.style.padding} gap=${row.style.gap} rad=${row.style.borderRadius} fs=${row.style.fontSize} fw=${row.style.fontWeight} col=${row.style.color} bg=${row.style.backgroundColor}`);
  if (row.svg) console.log(`    svg r=${JSON.stringify(row.svg.rect)} vb=${row.svg.vb} col=${row.svg.color} href=${row.svg.href} op=${row.svg.opacity}`);
  if (row.textEl) console.log(`    txt r=${JSON.stringify(row.textEl.rect)} fs=${row.textEl.style.fontSize} fw=${row.textEl.style.fontWeight} col=${row.textEl.style.color}`);
}
for (const l of data.labels) console.log(`LABEL '${l.text}' r=${JSON.stringify(l.rect)} fs=${l.style.fontSize} fw=${l.style.fontWeight} col=${l.style.color} parentCls=${l.parentCls} parentR=${JSON.stringify(l.parentRect)}`);
await browser.close();
