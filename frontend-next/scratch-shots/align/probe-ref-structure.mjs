import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1200);
const out = await page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2)}; };
  const box = el => { const s=getComputedStyle(el); return {display:s.display,flexDirection:s.flexDirection,padding:s.padding,margin:s.margin,gap:s.gap,overflowY:s.overflowY,overflowX:s.overflowX,backgroundColor:s.backgroundColor,color:s.color,width:s.width,height:s.height,borderRadius:s.borderRadius,position:s.position,scrollbarGutter:s.scrollbarGutter,scrollbarWidth:s.scrollbarWidth,flex:s.flex,alignItems:s.alignItems,justifyContent:s.justifyContent}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };

  // Find New chat button in sidebar
  const newChat = [...document.querySelectorAll('button,a')].find(e => vis(e) && (e.textContent||'').trim()==='New chat' && e.getBoundingClientRect().x < 40);
  const chain = [];
  let el = newChat;
  for (let i=0;i<9 && el;i++){ chain.push({tag:el.tagName, cls:String(el.className).slice(0,120), rect:r(el), box:box(el), children:[...el.children].map(c=>({tag:c.tagName, cls:String(c.className).slice(0,60), rect:r(c)}))}); el=el.parentElement; }
  // svgs in search button
  const searchBtn = [...document.querySelectorAll('button')].find(e => e.getAttribute('aria-label')==='Search' && vis(e));
  const searchSvgs = searchBtn ? [...searchBtn.querySelectorAll('svg')].map(s => ({rect:r(s), display:getComputedStyle(s).display, vis:vis(s), href: s.querySelector('use')?.getAttribute('href'), vb:s.getAttribute('viewBox')})) : null;
  const hideBtn = [...document.querySelectorAll('button')].find(e => e.getAttribute('aria-label')==='Hide sidebar' && vis(e));
  const hideSvgs = hideBtn ? [...hideBtn.querySelectorAll('svg')].map(s => ({rect:r(s), display:getComputedStyle(s).display, vis:vis(s), href: s.querySelector('use')?.getAttribute('href'), vb:s.getAttribute('viewBox')})) : null;
  // Projects/Recents header rows
  const sectionBtn = [...document.querySelectorAll('button')].find(e => vis(e) && (e.textContent||'').trim().startsWith('Projects'));
  const secChain = [];
  el = sectionBtn;
  for (let i=0;i<6 && el;i++){ secChain.push({tag:el.tagName, cls:String(el.className).slice(0,140), rect:r(el), box:box(el), text:(el.textContent||'').trim().slice(0,40)}); el=el.parentElement; }
  const secSvgs = sectionBtn ? [...sectionBtn.querySelectorAll('svg')].map(s=>({rect:r(s), cls:s.getAttribute('class'), html:s.outerHTML.slice(0,400)})) : null;
  // account row and footer
  const acct = [...document.querySelectorAll('button')].find(e => vis(e) && (e.getAttribute('aria-label')||'').includes('profile'));
  const acctChain = [];
  el = acct;
  for (let i=0;i<5 && el;i++){ acctChain.push({tag:el.tagName, cls:String(el.className).slice(0,120), rect:r(el), box:box(el)}); el=el.parentElement; }
  const avatar = acct ? acct.querySelector('span,div') : null;
  // all svgs in header area y<60
  const headerSvgs = [...document.querySelectorAll('svg')].filter(s=>{const b=s.getBoundingClientRect(); return b.y<60 && b.width>0;}).map(s=>({rect:r(s), href:s.querySelector('use')?.getAttribute('href'), vb:s.getAttribute('viewBox'), parentAria:(()=>{let e=s;for(let i=0;i<4&&e;i++){const a=e.getAttribute&&e.getAttribute('aria-label');if(a)return a;e=e.parentElement;}return null;})(), html: s.querySelector('use')?null:s.outerHTML.slice(0,300)}));
  return { newChat: chain, searchSvgs, hideSvgs, section: secChain, secSvgs, acct: acctChain, headerSvgs };
});
writeFileSync('scratch-shots/align/ref-structure.json', JSON.stringify(out,null,1));
console.log(JSON.stringify(out,null,1).slice(0,4000));
await browser.close();
