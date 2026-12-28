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
  const info = el => { const s=getComputedStyle(el); return { tag: el.tagName, cls: String(el.getAttribute('class')||'').slice(0,160), rect: r(el), display:s.display, padding:s.padding, gap:s.gap, borderRadius:s.borderRadius, color:s.color, bg:s.backgroundColor, fontSize:s.fontSize, fontWeight:s.fontWeight, lineHeight:s.lineHeight, margin:s.margin, height:s.height, width:s.width, opacity:s.opacity, text:(el.textContent||'').trim().slice(0,30) }; };
  const out = {};
  const nav = document.querySelector('aside nav');
  out.navChildren = [...nav.children].map(c => ({ info: info(c), kids: [...c.children].slice(0,8).map(k => ({ info: info(k), kids: [...k.children].slice(0,6).map(kk => info(kk)) })) }));
  // recent row anatomy
  const rec = [...document.querySelectorAll('a,button,div')].find(e => (e.textContent||'').trim() === 'Local demo conversation' && e.children.length === 0);
  const chain = []; let e = rec; for (let i=0;i<7&&e;i++){ chain.push(info(e)); e = e.parentElement; }
  out.recentChain = chain;
  // projects heading chain
  const proj = [...document.querySelectorAll('h2,button,a,span,div')].find(e => (e.textContent||'').trim().startsWith('Projects') && e.children.length <= 3 && e.getBoundingClientRect().width > 50 && e.getBoundingClientRect().y > 150);
  const pchain = []; e = proj; for (let i=0;i<7&&e;i++){ pchain.push(info(e)); e = e.parentElement; }
  out.projectChain = pchain;
  // account chain
  const acc = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label')||'') === 'Open profile menu');
  out.account = acc ? { html: acc.outerHTML.slice(0,1800), kids: [...acc.children].map(c => ({info: info(c), kids: [...c.children].slice(0,6).map(info)})) } : null;
  const accParent = acc ? acc.parentElement : null;
  out.accountRow = accParent ? { info: info(accParent), kids: [...accParent.children].map(info) } : null;
  // composer buttons svg colors
  out.composerButtons = [...document.querySelectorAll('button')].filter(e => { const b=e.getBoundingClientRect(); return b.y>380 && b.y<520 && b.x>380 && b.width>0; }).map(e => {
    const svg = e.querySelector('svg'); const s = getComputedStyle(e);
    const svgPaths = svg ? [...svg.querySelectorAll('path')].map(p => ({ fill: getComputedStyle(p).fill, stroke: getComputedStyle(p).stroke })) : [];
    return { aria: e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), color:s.color, bg:s.backgroundColor, opacity:s.opacity, padding:s.padding, gap:s.gap, radius:s.borderRadius, svg: svg ? { rect:r(svg), color:getComputedStyle(svg).color, fill:getComputedStyle(svg).fill, paths: svgPaths.slice(0,2) } : null };
  });
  // sidebar recent disclosure/heading svg style
  const recHead = [...document.querySelectorAll('svg')].find(s => s.getAttribute('viewBox') === '0 0 20 21');
  out.disclosure = recHead ? { rect: r(recHead), style: (()=>{const s=getComputedStyle(recHead); return {color:s.color, opacity:s.opacity, transform:s.transform, width:s.width, height:s.height};})(), html: recHead.outerHTML.slice(0,500) } : null;
  out.disclosures = [...document.querySelectorAll('svg')].filter(s => s.getAttribute('viewBox') === '0 0 20 21').map(s => ({ rect:r(s), parent: info(s.parentElement), style:(()=>{const c=getComputedStyle(s);return {color:c.color,opacity:c.opacity,transform:c.transform};})() }));
  return out;
});
writeFileSync('scratch-shots/align/ref-anatomy.json', JSON.stringify(data, null, 1));
console.log(JSON.stringify(data, null, 1).slice(0, 9000));
await browser.close();
