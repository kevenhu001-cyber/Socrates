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
  const P = ['display','padding','margin','gap','width','height','minHeight','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','alignItems','justifyContent','position','overflow','opacity','flex','flexDirection'];
  const node = (el, depth) => {
    if (!el || depth < 0) return null;
    const svgs = [...el.querySelectorAll(':scope > svg, :scope > * > svg')].slice(0,2).map(s => ({rect:r(s), vb:s.getAttribute('viewBox'), color:getComputedStyle(s).color, href: s.querySelector('use')?.getAttribute('href') || null, fill:getComputedStyle(s).fill, cls:String(s.getAttribute('class')).slice(0,60)}));
    return { tag: el.tagName, cls: String(el.getAttribute('class')||'').slice(0,100), role: el.getAttribute('role'), aria: el.getAttribute('aria-label'), text: (el.childNodes.length===1 && el.firstChild.nodeType===3 ? el.textContent : (el.children.length===0 ? el.textContent : '')).trim().slice(0,28), rect: r(el), style: st(el,P), svgs, kids: depth>0 ? [...el.children].map(k=>node(k,depth-1)) : [] };
  };
  const out = {};
  // sidebar root
  const side = [...document.querySelectorAll('nav,aside,div')].find(e => { const b=e.getBoundingClientRect(); return b.x===0 && b.width>=240 && b.width<=300 && b.height>700; });
  out.side = node(side, 1);
  out.sideTree = side ? node(side, 4) : null;
  // deep: capture the entire sidebar subtree but only tag/cls/rect
  const shallow = el => el ? { tag:el.tagName, cls:String(el.getAttribute('class')||'').slice(0,90), rect:r(el), kids:[...el.children].map(shallow) } : null;
  out.sideShallow = side ? shallow(side) : null;
  // body + main bg
  out.body = { bg: getComputedStyle(document.body).backgroundColor };
  const main = document.querySelector('main') || [...document.querySelectorAll('div')].find(e=>{const b=e.getBoundingClientRect(); return b.x>250 && b.width>800 && b.height>700;});
  out.main = main ? { rect:r(main), bg:getComputedStyle(main).backgroundColor, cls:String(main.getAttribute('class')).slice(0,80) } : null;
  return out;
});
writeFileSync('scratch-shots/align/ref-navtree.json', JSON.stringify(data,null,1));
console.log(JSON.stringify(data.sideShallow,null,0).slice(0,3000));
console.log('BODY', JSON.stringify(data.body), 'MAIN', JSON.stringify(data.main));
await browser.close();
