import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForTimeout(2500);
const html = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('aside a, aside button')].find(e => (e.textContent||'').trim()==='New chat' && e.getBoundingClientRect().width>0);
  const images = [...document.querySelectorAll('aside a, aside button')].find(e => (e.textContent||'').trim()==='Images' && e.getBoundingClientRect().width>0);
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const kids = el => [...el.querySelectorAll('*')].filter(k=>k.getBoundingClientRect().width>0).slice(0,8).map(k=>({tag:k.tagName,cls:String(k.getAttribute('class')||'').slice(0,70),rect:r(k),text:k.children.length===0?(k.textContent||'').trim().slice(0,24):'',svg:k.tagName==='svg'?{vb:k.getAttribute('viewBox'),html:k.outerHTML.slice(0,300)}:undefined}));
  return { newchatHTML: btn ? btn.outerHTML.slice(0,1600) : null, newchatKids: btn ? kids(btn) : null, imagesKids: images ? kids(images) : null, imagesHTML: images ? images.outerHTML.slice(0,1200) : null };
});
console.log(JSON.stringify(html,null,1));
await browser.close();
