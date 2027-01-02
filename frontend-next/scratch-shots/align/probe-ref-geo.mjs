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
  const chain = (el) => { const out=[]; let e=el; for(let i=0;i<9&&e;i++){ const s=getComputedStyle(e); out.push({tag:e.tagName, cls:String(e.getAttribute('class')||'').slice(0,90), rect:r(e), padding:s.padding, margin:s.margin, gap:s.gap, width:s.width, overflowY:s.overflowY, background:s.backgroundColor, borderRadius:s.borderRadius, flex:s.flex}); e=e.parentElement; } return out; };
  const out = {};
  const visible = e => { const b=e.getBoundingClientRect(); return b.width>0&&b.height>0; };
  const img = [...document.querySelectorAll('button,a,div')].filter(visible).find(e => (e.textContent||'').trim()==='Images' && e.getBoundingClientRect().x < 40 && e.getBoundingClientRect().y < 200);
  out.images = img ? chain(img) : null;
  const nc = [...document.querySelectorAll('button,a,div')].filter(visible).find(e => (e.textContent||'').trim()==='New chat' && e.getBoundingClientRect().x < 40 && e.getBoundingClientRect().y < 200);
  out.newChat = nc ? { rect: r(nc), style: (()=>{const s=getComputedStyle(nc);return {padding:s.padding,radius:s.borderRadius,bg:s.backgroundColor,color:s.color,fontWeight:s.fontWeight,fontSize:s.fontSize,lineHeight:s.lineHeight,gap:s.gap,height:s.height};})() } : null;
  // find scrollable ancestor
  let e = img; while (e && getComputedStyle(e).overflowY !== 'auto' && getComputedStyle(e).overflowY !== 'scroll' && getComputedStyle(e).overflowY !== 'hidden') e = e.parentElement;
  out.scroller = e ? { tag:e.tagName, cls:String(e.className).slice(0,120), rect:r(e), style:(()=>{const s=getComputedStyle(e);return {overflowY:s.overflowY,padding:s.padding,scrollbarWidth:s.scrollbarWidth,width:s.width};})() } : null;
  // aside width
  const aside = document.querySelector('aside');
  out.aside = aside ? { rect:r(aside), style:(()=>{const s=getComputedStyle(aside);return {width:s.width,padding:s.padding,background:s.backgroundColor,overflow:s.overflow};})() } : null;
  // widths of each direct child of aside
  out.asideKids = aside ? [...aside.children].map(c => ({tag:c.tagName, cls:String(c.className||'').slice(0,100), rect:r(c), style:(()=>{const s=getComputedStyle(c);return {width:s.width,padding:s.padding,background:s.backgroundColor,overflowY:s.overflowY};})()})) : null;
  // rightmost extent of rows: find the hoverable rows container
  const rows = img ? img.parentElement : null;
  out.rowsParent = rows ? { tag: rows.tagName, rect:r(rows), style:(()=>{const s=getComputedStyle(rows);return {padding:s.padding,gap:s.gap,margin:s.margin,width:s.width};})() } : null;
  // scroll container rect + clientWidth
  const sc = out.scroller ? document.querySelector(out.scroller.tag) : null;
  // document scroll gutter measure: nav's parent
  const nav = document.querySelector('aside nav');
  out.nav = nav ? { rect:r(nav), style:(()=>{const s=getComputedStyle(nav);return {width:s.width,padding:s.padding,overflowY:s.overflowY,scrollbarGutter:s.scrollbarGutter,boxSizing:s.boxSizing};})() } : null;
  out.navKids = nav ? [...nav.children].map(c => ({tag:c.tagName, cls:String(c.className||'').slice(0,100), rect:r(c), text:(c.textContent||'').trim().slice(0,20), style:(()=>{const s=getComputedStyle(c);return {width:s.width,padding:s.padding,overflowY:s.overflowY,flex:s.flex,minHeight:s.minHeight,margin:s.margin};})()})) : null;
  return out;
});
writeFileSync('scratch-shots/align/ref-geo.json', JSON.stringify(data, null, 1));
console.log(JSON.stringify(data, null, 1).slice(0, 8000));
await browser.close();
