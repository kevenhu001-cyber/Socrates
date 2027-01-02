import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:4173/c/local-demo-conversation', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const st = (el, props) => { if (!el) return null; const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const o = {};
  // find the header element containing title
  const titleBtn = [...document.querySelectorAll('button')].find(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y<56&&(e.textContent||'').includes('Local tool-flow')});
  let hdr = titleBtn;
  while (hdr && hdr.tagName!=='HEADER' && !(hdr.getAttribute('class')||'').match(/header/i)) hdr = hdr.parentElement;
  o.titleBtn = titleBtn ? {rect:r(titleBtn), outer:titleBtn.outerHTML.slice(0,500)} : null;
  o.header = hdr ? {cls:String(hdr.className).slice(0,120), rect:r(hdr), style:st(hdr,['padding','paddingLeft','paddingRight','gap','height','display','alignItems'])} : null;
  o.headerParent = hdr && hdr.parentElement ? {cls:String(hdr.parentElement.className).slice(0,80), style:st(hdr.parentElement,['padding','paddingLeft','paddingRight','gap','height'])} : null;
  // scroll to bottom button
  const sb = [...document.querySelectorAll('button,span')].find(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.width===32&&b.y>700&&b.y<800&&getComputedStyle(e).borderRadius.includes('9999')});
  o.scrollWrap = sb ? {tag:sb.tagName, cls:String(sb.className).slice(0,80), rect:r(sb), style:st(sb,['backgroundColor','border','borderColor','boxShadow','color']), html: sb.outerHTML.slice(0,600)} : null;
  // message action buttons row (assistant)
  const acts = [...document.querySelectorAll('main button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.y>200&&b.y<300&&b.height<=36});
  o.msgActions = acts.slice(0,6).map(e=>({aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['width','height','borderRadius','padding','color','opacity']),svg:(()=>{const s=e.querySelector('svg');return s?{w:s.getBoundingClientRect().width,h:s.getBoundingClientRect().height}:null})()}));
  // user bubble
  const bub = [...document.querySelectorAll('main div')].find(e=>{const s=getComputedStyle(e);return s.backgroundColor==='rgb(23, 62, 118)'});
  o.bubble = bub ? {cls:String(bub.className).slice(0,80), rect:r(bub), style:st(bub,['borderRadius','padding','maxWidth','color','fontSize','lineHeight'])} : null;
  // composer form
  const form = document.querySelector('main form, main [class*=composer], textarea')?.closest('form') || document.querySelector('textarea')?.parentElement;
  o.composerForm = form ? {rect:r(form), style:st(form,['backgroundColor','borderRadius','padding','border','boxShadow','width','maxWidth'])} : null;
  return o;
});
console.log(JSON.stringify(out,null,1));
await b.close();
