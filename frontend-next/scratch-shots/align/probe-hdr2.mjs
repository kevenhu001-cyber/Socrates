import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/c/local-demo-conversation'],['next','http://127.0.0.1:5180/chat/local-stub-rlc']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    // find visible top bar covering x>300
    const bars = [...document.querySelectorAll('header,div')].filter(e=>{const b=e.getBoundingClientRect();return b.y<=4&&b.height>=44&&b.height<=60&&b.width>700&&b.x>=0});
    const bar = bars.sort((a,b)=>a.getBoundingClientRect().width-b.getBoundingClientRect().width)[0];
    const kids = bar ? [...bar.children].map(c=>({tag:c.tagName,cls:String(c.className).slice(0,70),rect:r(c)})) : [];
    const barS = bar ? (()=>{const s=getComputedStyle(bar);return {cls:String(bar.className).slice(0,100),rect:r(bar),pad:s.padding,display:s.display,gap:s.gap}})() : null;
    // also list buttons in top-right
    const right = [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.y<56&&b.x>900}).map(e=>({a:e.getAttribute('aria-label'),t:(e.textContent||'').trim().slice(0,14),rect:r(e)}));
    return { bar: barS, kids: kids.slice(0,8), right };
  });
  console.log('===',tag); console.log(JSON.stringify(out,null,1));
  await p.close();
}
await b.close();
