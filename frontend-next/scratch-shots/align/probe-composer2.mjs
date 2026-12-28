import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/c/local-demo-conversation'],['next','http://127.0.0.1:5180/chat/local-stub-rlc']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    // composer box: wide rounded element near bottom
    const box = [...document.querySelectorAll('main div, main form, main section')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return vis(e)&&b.y>700&&b.y<900&&b.width>400&&parseFloat(s.borderRadius)>=16&&s.backgroundColor!=='rgba(0, 0, 0, 0)'}).sort((a,b)=>a.getBoundingClientRect().y-b.getBoundingClientRect().y)[0];
    return box ? {cls:String(box.className).slice(0,80),rect:r(box),bg:getComputedStyle(box).backgroundColor,br:getComputedStyle(box).borderRadius,pad:getComputedStyle(box).padding,shadow:getComputedStyle(box).boxShadow} : null;
  });
  console.log(tag, JSON.stringify(out));
  await p.close();
}
await b.close();
