import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1800);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const P = ['display','padding','margin','gap','width','height','minHeight','maxWidth','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','opacity','alignItems','justifyContent','border','boxShadow','overflow','placeholder'];
  const ta = document.querySelector('textarea,[contenteditable="true"]');
  let box = ta; for (let i=0;i<9 && box.parentElement;i++){ box = box.parentElement; if (parseFloat(getComputedStyle(box).borderRadius)>=20) break; }
  const deep = (el,d) => !el||d<0?null:{tag:el.tagName,cls:String(el.getAttribute('class')||'').slice(0,85),text:el.children.length===0?(el.textContent||'').trim().slice(0,34):'',rect:r(el),style:st(el,P),aria:el.getAttribute('aria-label'),ph:el.getAttribute('placeholder')||el.getAttribute('data-placeholder')||null,svgs:[...el.children].filter(c=>c.tagName==='svg').map(s=>({rect:r(s),vb:s.getAttribute('viewBox'),color:getComputedStyle(s).color})),kids:[...el.children].map(k=>deep(k,d-1))};
  const out = { box: deep(box, 6) };
  // ancestors of box up to main
  out.chain = []; let e = box.parentElement; for (let i=0;i<4&&e;i++){ out.chain.push({tag:e.tagName,cls:String(e.getAttribute('class')||'').slice(0,80),rect:r(e),style:st(e,P)}); e=e.parentElement; }
  // greeting block
  const g = [...document.querySelectorAll('h1,h2,p,div')].find(el => /Ready when|What can I help|agenda|begin/.test(el.textContent||'') && el.getBoundingClientRect().width>0 && el.children.length<4);
  out.greet = g ? deep(g, 3) : null;
  // composer parent column for gap measurement (greeting -> box vertical gap)
  return out;
});
writeFileSync('scratch-shots/align/ref-composer.json', JSON.stringify(data,null,1));
const show=(n,d)=>{ if(!n)return; const s=n.style; console.log('  '.repeat(d)+`${n.tag} '${n.text}' aria=${n.aria} ph=${n.ph} r=${JSON.stringify(n.rect)} pad=${s.padding} m=${s.margin} gap=${s.gap} rad=${s.borderRadius} fs=${s.fontSize} fw=${s.fontWeight} lh=${s.lineHeight} col=${s.color} bg=${s.backgroundColor} b=${s.border} sh=${s.boxShadow} op=${s.opacity} jc=${s.justifyContent}`+(n.svgs?.length?` svg=${JSON.stringify(n.svgs)}`:'')); for(const k of n.kids||[]) show(k,d+1); };
console.log('=== BOX'); show(data.box,0);
console.log('=== CHAIN', JSON.stringify(data.chain,null,0).slice(0,1600));
console.log('=== GREET'); show(data.greet,0);
await browser.close();
