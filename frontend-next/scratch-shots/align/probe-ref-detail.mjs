import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForFunction(() => !/Loading projects|Loading chats/.test(document.body.innerText) && document.body.innerText.length>120, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(800);

const data = await page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2)}; };
  const cs = (el, props) => { if(!el) return null; const s = getComputedStyle(el); const o={}; for(const p of props) o[p]=s[p]; return o; };
  const VIS = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','gap','border','boxShadow','width','height','display','alignItems','justifyContent','letterSpacing','fontFamily'];
  const info = el => el ? { tag: el.tagName, cls: (typeof el.className==='string'?el.className:'').slice(0,80), rect:r(el), style: cs(el, VIS) } : null;
  const out = {};
  // sidebar
  const nav = [...document.querySelectorAll('nav,aside,div')].filter(e=>{const b=e.getBoundingClientRect(); return b.x===0 && b.y===0 && b.width>=240 && b.width<=300 && b.height>800;}).slice(-1)[0];
  out.sidebarCandidates = [...document.querySelectorAll('nav,aside,div')].filter(e=>{const b=e.getBoundingClientRect(); return b.x===0 && b.y===0 && b.width>=240 && b.width<=300 && b.height>800;}).map(e=>({tag:e.tagName, cls:String(e.className).slice(0,100), rect:r(e), bg:getComputedStyle(e).backgroundColor}));
  // visible text elements with their exact rect and ancestors chain
  const texts = ['New chat','Images','Plugins','More','Projects','No projects','Recents','Local demo conversation','Local Dev','Free','Upgrade'];
  out.rows = {};
  for (const t of texts) {
    const leaf = [...document.querySelectorAll('*')].find(e => e.children.length===0 && (e.textContent||'').trim()===t && e.getBoundingClientRect().width>0);
    if (!leaf) continue;
    let chain = [];
    let el = leaf;
    for (let i=0;i<6 && el;i++){ chain.push({tag:el.tagName, cls:String(el.className).slice(0,120), rect:r(el), style:cs(el,['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','gap','border','width','height','display','alignItems','opacity']), svg: el.querySelector && el.querySelector('svg') ? {rect:r(el.querySelector('svg')), vb:el.querySelector('svg').getAttribute('viewBox'), fill:getComputedStyle(el.querySelector('svg')).fill, stroke:getComputedStyle(el.querySelector('svg')).stroke, color:getComputedStyle(el.querySelector('svg')).color} : null}); el = el.parentElement; }
    out.rows[t] = chain;
  }
  // all svgs in sidebar + header
  out.svgs = [...document.querySelectorAll('svg')].filter(s=>{const b=s.getBoundingClientRect(); return b.width>0 && b.y < 900 && (b.x<300 || b.y<60);}).map(s=>{
    const use = s.querySelector('use');
    return { rect:r(s), vb:s.getAttribute('viewBox'), href: use ? use.getAttribute('href') : null, color:getComputedStyle(s).color, fill:getComputedStyle(s).fill, stroke:getComputedStyle(s).stroke, html: use ? null : s.outerHTML.slice(0,160) };
  });
  // buttons in header region
  out.topButtons = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect(); return b.width>0 && b.y<56;}).map(e=>({aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','width','height','padding','fontSize','fontWeight','gap','border']), svg: e.querySelector('svg') ? {rect:r(e.querySelector('svg')), href:(e.querySelector('use')||{}).getAttribute? e.querySelector('use').getAttribute('href'):null} : null}));
  // composer
  const ed = document.querySelector('[contenteditable=true], textarea');
  out.editor = ed ? {tag:ed.tagName, rect:r(ed), style:cs(ed,VIS.concat(['minHeight','maxHeight','outline'])), text:(ed.textContent||'').slice(0,40)} : null;
  if (ed) {
    let el = ed; out.editorChain=[];
    for(let i=0;i<10 && el;i++){ out.editorChain.push({tag:el.tagName, cls:String(el.className).slice(0,120), rect:r(el), style:cs(el,['backgroundColor','borderRadius','padding','paddingTop','paddingBottom','paddingLeft','paddingRight','gap','border','boxShadow','maxWidth','width','minHeight','display','flexDirection','alignItems','justifyContent'])}); el=el.parentElement; }
  }
  // composer buttons
  out.composerButtons = [...document.querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect(); return b.width>0 && b.y>380 && b.y<520 && b.x>400 && b.x<1260;}).map(e=>({aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','width','height','padding','fontSize','fontWeight','gap','border','opacity']), svg: e.querySelector('svg') ? {rect:r(e.querySelector('svg')), href:(e.querySelector('use')||{}).getAttribute? (e.querySelector('use')||{}).getAttribute('href') : null} : null, html:e.innerHTML.slice(0,200)}));
  // greeting
  const greet = [...document.querySelectorAll('h1,h2,div,p,span')].filter(e=>{const b=e.getBoundingClientRect(); const t=(e.textContent||'').trim(); return b.width>200 && b.y>300 && b.y<450 && t.length>8 && t.length<60 && e.children.length<=2;}).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
  out.greeting = greet ? {tag:greet.tagName, text:greet.textContent.trim().slice(0,60), rect:r(greet), style:cs(greet, VIS.concat(['margin','textAlign']))} : null;
  // greeting chain
  if (greet) { let el=greet; out.greetingChain=[]; for(let i=0;i<6&&el;i++){ out.greetingChain.push({tag:el.tagName, cls:String(el.className).slice(0,100), rect:r(el), style:cs(el,['display','alignItems','justifyContent','flexDirection','gap','padding','margin','maxWidth','textAlign'])}); el=el.parentElement; } }
  // body/html bg
  out.root = { bodyBg: getComputedStyle(document.body).backgroundColor, htmlBg: getComputedStyle(document.documentElement).backgroundColor, bodyColor:getComputedStyle(document.body).color, font:getComputedStyle(document.body).fontFamily };
  return out;
});
writeFileSync('scratch-shots/align/ref-detail.json', JSON.stringify(data,null,1));
console.log(JSON.stringify(data.rows['New chat']?.slice(0,3), null, 1).slice(0,3000));
console.log('--- greeting', JSON.stringify(data.greeting));
console.log('--- editorChain', JSON.stringify(data.editorChain));
console.log('--- root', JSON.stringify(data.root));
await browser.close();
