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
  const info = el => { if(!el) return null; const s=getComputedStyle(el); return { tag:el.tagName, cls:String(el.getAttribute('class')||'').slice(0,110), rect:r(el), display:s.display, padding:s.padding, margin:s.margin, gap:s.gap, width:s.width, height:s.height, borderRadius:s.borderRadius, color:s.color, bg:s.backgroundColor, fontSize:s.fontSize, fontWeight:s.fontWeight, lineHeight:s.lineHeight, alignItems:s.alignItems, position:s.position, overflow:s.overflow, text:(el.textContent||'').trim().slice(0,24) }; };
  const out = {};
  const a = [...document.querySelectorAll('a')].filter(e => (e.getAttribute('href')||'').includes('/c/local'))[0];
  out.recentChain = []; let e = a; for (let i=0;i<8&&e;i++){ out.recentChain.push(info(e)); e=e.parentElement; }
  out.recentHTML = a ? a.outerHTML.slice(0,1000) : null;
  const acc = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label')||'') === 'Open profile menu');
  // footer: walk from account up 4
  out.footer = []; e = acc; for (let i=0;i<4&&e;i++){ out.footer.push({ info: info(e), kids: [...e.children].map(k => ({ info: info(k), kids: [...k.children].slice(0,4).map(info) })) }); e = e.parentElement; }
  // upgrade pill in sidebar
  const ups = [...document.querySelectorAll('button,a')].filter(e => (e.textContent||'').trim() === 'Upgrade' && e.getBoundingClientRect().x < 300);
  out.sidebarUpgrade = ups.map(u => ({ info: info(u), html: u.outerHTML.slice(0,700) }));
  // section heading full html
  const ph = [...document.querySelectorAll('button')].find(e => (e.textContent||'').trim().startsWith('Projects') && e.getBoundingClientRect().x < 40);
  out.sectionHead = ph ? { info: info(ph), parent: info(ph.parentElement), parentHTML: ph.parentElement.outerHTML.slice(0,1500), html: ph.outerHTML.slice(0,900) } : null;
  // nav header html
  const brand = [...document.querySelectorAll('a')].find(e => (e.getAttribute('href')||'') === '/' && e.getBoundingClientRect().width > 40 && e.getBoundingClientRect().y < 50);
  out.brand = brand ? { info: info(brand), html: brand.outerHTML.slice(0,800), parent: info(brand.parentElement), parentHTML: brand.parentElement.parentElement.outerHTML.slice(0,1500) } : null;
  // top header right: upgrade + temp chat (main area)
  const top = [...document.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return b.y < 56 && b.x > 1000; });
  out.topRight = top.map(t => ({ info: info(t), html: t.outerHTML.slice(0,600), svgs: [...t.querySelectorAll('svg')].map(s => ({ info: info(s), html: s.outerHTML.slice(0,400) })) }));
  return out;
});
writeFileSync('scratch-shots/align/ref-detail2.json', JSON.stringify(data,null,1));
console.log(JSON.stringify(data,null,1).slice(0, 12000));
await browser.close();
