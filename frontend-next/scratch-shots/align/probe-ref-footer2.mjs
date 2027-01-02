import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const P = ['display','padding','margin','gap','width','height','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','opacity','alignItems','justifyContent','overflow'];
  // find VISIBLE profile button
  const acc = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label')||'')==='Open profile menu' && e.getBoundingClientRect().width>0);
  const deep = (el,d) => !el||d<0?null:{tag:el.tagName,cls:String(el.getAttribute('class')||'').slice(0,85),text:el.children.length===0?(el.textContent||'').trim().slice(0,30):'',rect:r(el),style:st(el,P),aria:el.getAttribute('aria-label'),svgs:[...(el.tagName==='svg'?[el]:[])].concat([...el.children].filter(c=>c.tagName==='svg')).map(s=>({rect:r(s),vb:s.getAttribute('viewBox'),color:getComputedStyle(s).color})),kids:[...el.children].map(k=>deep(k,d-1))};
  // walk up from visible account button to the 260-wide footer
  let root = acc; while (root.parentElement && root.parentElement.getBoundingClientRect().width <= 260 && root.parentElement.getBoundingClientRect().y > 800) root = root.parentElement;
  const out = { footer: deep(root, 6) };
  // section header row: parent of the sliders options button
  const opt = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label')||'')==='Project sidebar options');
  out.actionParent = opt ? deep(opt.parentElement, 3) : null;
  out.actionGrand = opt ? {rect:r(opt.parentElement.parentElement), style:st(opt.parentElement.parentElement,P), cls:String(opt.parentElement.parentElement.getAttribute('class')).slice(0,100)} : null;
  return out;
});
writeFileSync('scratch-shots/align/ref-footer2.json', JSON.stringify(data,null,1));
const show=(n,d)=>{ if(!n)return; const s=n.style; console.log('  '.repeat(d)+`${n.tag} '${n.text}' aria=${n.aria} r=${JSON.stringify(n.rect)} pad=${s.padding} m=${s.margin} gap=${s.gap} rad=${s.borderRadius} fs=${s.fontSize} fw=${s.fontWeight} lh=${s.lineHeight} col=${s.color} bg=${s.backgroundColor} jc=${s.justifyContent} ai=${s.alignItems} op=${s.opacity}`+(n.svgs?.length?` svg=${JSON.stringify(n.svgs)}`:'')); for(const k of n.kids||[]) show(k,d+1); };
console.log('=== FOOTER'); show(data.footer,0);
console.log('=== ACTION PARENT'); show(data.actionParent,0);
console.log('=== ACTION GRAND', JSON.stringify(data.actionGrand));
await browser.close();
