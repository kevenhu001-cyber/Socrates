import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const o = {};
  // user bubble: find deepest element with solid bg & radius>=16 in main right-aligned
  const cands = [...document.querySelectorAll('main div, main p, main span')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&b.x>500&&parseFloat(s.borderRadius)>=16&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&b.height<120&&b.y<600});
  o.bubbles = cands.slice(0,4).map(e=>({cls:String(e.className).slice(0,70),rect:r(e),style:st(e,['backgroundColor','borderRadius','padding','maxWidth','color','fontSize','lineHeight','marginLeft'])}));
  // scroll btn internals
  const sb = [...document.querySelectorAll('button')].find(e=>/scroll to bottom/i.test(e.getAttribute('aria-label')||''));
  o.scroll = sb ? {rect:r(sb), style:st(sb,['backgroundColor','border','borderColor','color','opacity']), html: sb.outerHTML.slice(0,700)} : null;
  // msg action buttons
  const acts = [...document.querySelectorAll('main button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.width<=36&&b.y>100&&b.y<800});
  o.msgActions = acts.slice(0,8).map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['width','height','borderRadius','color','opacity','backgroundColor'])}));
  return o;
});
console.log(JSON.stringify(out,null,1));
await b.close();
