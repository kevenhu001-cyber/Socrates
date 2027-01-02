import { chromium } from 'playwright';
const browser = await chromium.launch();
async function snap(page, name) { await page.screenshot({ path: `scratch-shots/align/hover-${name}.png` }); }
for (const tag of ['ref','next']) {
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
  const page = await ctx.newPage();
  if (tag==='ref') { await page.goto('http://127.0.0.1:4173/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(1500); }
  else { await page.goto('http://127.0.0.1:5180/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(1800); const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
  const addSel = tag==='ref' ? 'button[aria-label="Add files and more"]' : 'button[aria-label="Tools and attachments"]';
  const add = page.locator(addSel).first();
  if (await add.count()) { await add.hover(); await page.waitForTimeout(250); console.log(tag,'add hover', JSON.stringify(await page.evaluate(sel=>{const s=getComputedStyle(document.querySelector(sel)); return {bg:s.backgroundColor,color:s.color,radius:s.borderRadius,transition:s.transition,transform:s.transform};}, addSel))); await snap(page, tag+'-add-hover'); }
  const sendSel = tag==='ref' ? 'button[aria-label="Send"]' : 'button[aria-label="Send message"]';
  if (await page.locator(sendSel).count()) { await page.locator(sendSel).first().hover({force:true}); await page.waitForTimeout(250); console.log(tag,'send hover', JSON.stringify(await page.evaluate(sel=>{const s=getComputedStyle(document.querySelector(sel)); return {bg:s.backgroundColor,color:s.color,opacity:s.opacity,transform:s.transform};}, sendSel))); }
  // hover New chat by coordinates
  await page.mouse.move(100, 77); await page.waitForTimeout(300);
  const nc = await page.evaluate(() => { const btn=[...document.querySelectorAll('a,button')].find(e=>{const b=e.getBoundingClientRect(); return b.x<20&&Math.abs(b.y-60)<4&&b.height>=30;})||[...document.querySelectorAll('a,button')].find(e=>/New chat/.test(e.getAttribute('aria-label')||e.textContent||'')); if(!btn) return null; const s=getComputedStyle(btn); const b=btn.getBoundingClientRect(); return {tag:btn.tagName,rect:{x:b.x,y:b.y,w:b.width,h:b.height},bg:s.backgroundColor,color:s.color,radius:s.borderRadius}; });
  console.log(tag,'newchat hover', JSON.stringify(nc)); await snap(page, tag+'-newchat-hover');
  // hover recent row area
  await page.mouse.move(100, 380); await page.waitForTimeout(250);
  // Think click
  try {
    const think = tag==='ref' ? page.locator('button[aria-label="Think"]').first() : page.locator('button[aria-label*="Model selection"]').first();
    console.log(tag,'think count', await think.count());
    if (await think.count()) {
      await think.click({ force:true, timeout:3000 });
      await page.waitForTimeout(800);
      await snap(page, tag+'-think-open');
      const open = await page.evaluate(() => {
        const all=[...document.querySelectorAll('body *')].filter(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return b.width>200&&b.width<480&&b.height>60&&b.height<700&&(parseFloat(s.borderRadius)>8||s.boxShadow!=='none')&&b.y>60&&s.visibility!=='hidden'&&s.display!=='none';});
        return all.slice(-5).map(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return {tag:e.tagName,cls:String(e.className).slice(0,60),role:e.getAttribute('role'),slot:e.getAttribute('data-slot'),rect:{x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)},bg:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow.slice(0,80),border:s.border,padding:s.padding,font:s.fontSize,html:e.outerHTML.slice(0,300)};});
      });
      console.log(tag,'POPOVER', JSON.stringify(open).slice(0,2200));
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    }
  } catch(e) { console.log(tag,'think err',String(e).slice(0,120)); }
  await ctx.close();
}
await browser.close();
