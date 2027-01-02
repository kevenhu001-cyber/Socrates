import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded'});
await page.waitForTimeout(1500);
// click More
const more = page.locator('button', {hasText:'More'}).first();
await more.click();
await page.waitForTimeout(500);
const items = await page.evaluate(() => [...document.querySelectorAll('[role=menu] a,[role=menu] button,[role=menuitem],[data-radix-popper-content-wrapper] a,[data-radix-popper-content-wrapper] button')]
  .map(e=>{const b=e.getBoundingClientRect(); return {text:(e.textContent||'').trim().slice(0,30), href:e.getAttribute('href'), x:b.x, y:b.y, w:b.width, h:b.height};}).filter(i=>i.w>0));
console.log(JSON.stringify(items,null,1));
// also dump any floating panels
const panels = await page.evaluate(() => [...document.querySelectorAll('body > div, body > * [data-radix-popper-content-wrapper]')].filter(e=>{const b=e.getBoundingClientRect();return b.width>50&&b.width<400&&b.height>40&&b.height<500;}).map(e=>({cls:String(e.className).slice(0,60), html:e.innerHTML.slice(0,800)})));
console.log('PANELS', JSON.stringify(panels.slice(0,2),null,1));
await page.screenshot({path:'scratch-shots/align/ref-more-menu.png'});
await browser.close();
