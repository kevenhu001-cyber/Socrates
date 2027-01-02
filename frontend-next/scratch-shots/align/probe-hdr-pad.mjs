import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/c/local-demo-conversation'],['next','http://127.0.0.1:5180/chat/local-stub-rlc']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),w:+b.width.toFixed(1)}; };
    const hdr = document.querySelector('header') || [...document.querySelectorAll('*')].find(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return b.y===0&&b.height>40&&b.height<60&&b.width>800});
    if (!hdr) return 'no hdr';
    const chain = [];
    let e = hdr;
    for (let i=0;i<4&&e;i++){ const s=getComputedStyle(e); chain.push({tag:e.tagName,cls:String(e.className).slice(0,60),rect:r(e),pl:s.paddingLeft,pr:s.paddingRight,h:e.getBoundingClientRect().height}); e=e.firstElementChild; }
    return chain;
  });
  console.log('===',tag); console.log(JSON.stringify(out,null,1));
  await p.close();
}
await b.close();
