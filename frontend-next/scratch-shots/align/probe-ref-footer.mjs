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
  const P = ['display','padding','margin','gap','width','height','borderRadius','color','backgroundColor','fontSize','fontWeight','lineHeight','opacity','alignItems','justifyContent','overflow'];
  const deep = (el,d) => !el||d<0?null:{tag:el.tagName,cls:String(el.getAttribute('class')||'').slice(0,80),text:el.children.length===0?(el.textContent||'').trim().slice(0,30):'',rect:r(el),style:st(el,P),aria:el.getAttribute('aria-label'),svgs:[...el.tagName==='svg'?[el]:el.querySelectorAll(':scope > svg')].map(s=>({rect:r(s),vb:s.getAttribute('viewBox'),color:getComputedStyle(s).color,href:s.querySelector('use')?.getAttribute('href')||null})),kids:[...el.children].map(k=>deep(k,d-1))};
  const acc = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label')||'')==='Open profile menu');
  const footerRoot = acc ? acc.closest('div[class*="shrink-0"]') || acc.parentElement.parentElement : null;
  const out = { footer: deep(acc ? acc.parentElement.parentElement.parentElement : null, 5) };
  // section header row container (Projects)
  const ph = [...document.querySelectorAll('button[data-app-action-sidebar-section-toggle],button')].find(e => (e.textContent||'').trim().startsWith('Projects') && e.getBoundingClientRect().x < 40 && e.getBoundingClientRect().width>0);
  out.sectionRow = ph ? deep(ph.parentElement.parentElement, 2) : null;
  // scroll content children order
  const nav = document.querySelector('nav[aria-label="Chat history"]') || document.querySelector('aside nav');
  const scroll = [...nav.querySelectorAll('div')].find(e => /overflow/.test(e.className) && e.getBoundingClientRect().height > 400);
  out.scrollKids = scroll ? [...scroll.children].map(c => ({cls:String(c.getAttribute('class')).slice(0,90), rect:r(c), text:(c.textContent||'').trim().slice(0,40)})) : null;
  return out;
});
writeFileSync('scratch-shots/align/ref-footer.json', JSON.stringify(data,null,1));
const show=(n,d)=>{ if(!n)return; const s=n.style; console.log('  '.repeat(d)+`${n.tag} '${n.text}' aria=${n.aria} r=${JSON.stringify(n.rect)} pad=${s.padding} gap=${s.gap} rad=${s.borderRadius} fs=${s.fontSize} fw=${s.fontWeight} col=${s.color} bg=${s.backgroundColor} jc=${s.justifyContent} ai=${s.alignItems}`+(n.svgs?.length?` svg=${JSON.stringify(n.svgs)}`:'')); for(const k of n.kids||[]) show(k,d+1); };
show(data.footer,0);
console.log('=== sectionRow'); show(data.sectionRow,0);
console.log('=== scrollKids', JSON.stringify(data.scrollKids));
await browser.close();
