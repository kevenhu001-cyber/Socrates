import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:4173/c/local-demo-conversation', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  // all small buttons/spans with role=button or button in main below y=100
  const els = [...document.querySelectorAll('main button, main [role=button], main span')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&b.height<=40&&b.y>100&&b.y<800&&b.x>300});
  return els.slice(0,20).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,60),aria:e.getAttribute('aria-label'),rect:r(e),style:st(e,['width','height','borderRadius','color','opacity','backgroundColor','padding']),svg:(()=>{const s=e.querySelector('svg');return s?{w:+s.getBoundingClientRect().width.toFixed(1),h:+s.getBoundingClientRect().height.toFixed(1),sw:s.querySelector('path')?getComputedStyle(s.querySelector('path')).strokeWidth:null}:null})()}));
});
console.log(JSON.stringify(out,null,1));
await b.close();
