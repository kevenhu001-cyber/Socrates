import { chromium } from 'playwright';
const browser = await chromium.launch();
async function snap(page, name) {
  await page.screenshot({ path: `scratch-shots/align/hover-${name}.png` });
}
const styleOf = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel); if (!el) return null;
  const s = getComputedStyle(el);
  return { bg: s.backgroundColor, color: s.color, opacity: s.opacity, radius: s.borderRadius, shadow: s.boxShadow, transform: s.transform, border: s.border, fgVar: s.getPropertyValue('--button-fg') };
}, sel);
for (const tag of ['ref','next']) {
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
  const page = await ctx.newPage();
  if (tag==='ref') { await page.goto('http://127.0.0.1:4173/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(1500); }
  else { await page.goto('http://127.0.0.1:5180/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(1800); const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
  // identify buttons
  const btns = await page.evaluate(() => [...document.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.y<900;}).map(e=>({label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,30), r:e.getBoundingClientRect().toJSON()})).filter(x=>x.r.width<300));
  console.log(tag,'BUTTONS',JSON.stringify(btns.filter(b=>/Think|Files|Dictate|Send|New chat|Upgrade|Local|Search|Images|Plugins/i.test(b.label)).slice(0,14)));
  // hover add button
  const addSel = tag==='ref' ? 'button[aria-label="Add files and more"]' : 'button[aria-label="Tools and attachments"]';
  const add = page.locator(addSel).first();
  if (await add.count()) { await add.hover(); await page.waitForTimeout(250); console.log(tag,'add hover', JSON.stringify(await styleOf(page, addSel))); await snap(page, tag+'-add-hover'); }
  // hover send
  const sendSel = tag==='ref' ? 'button[aria-label="Send"]' : 'button[aria-label="Send message"]';
  const send = page.locator(sendSel).first();
  if (await send.count()) { await send.hover({force:true}); await page.waitForTimeout(250); console.log(tag,'send hover', JSON.stringify(await styleOf(page, sendSel))); }
  // hover New chat
  const nc = page.getByText('New chat', { exact: true }).first();
  if (await nc.count()) { await nc.hover(); await page.waitForTimeout(250); const s = await page.evaluate(() => { const l=[...document.querySelectorAll('a,button,span,div')].find(e=>(e.textContent||'').trim()==='New chat'&&e.children.length===0); let el=l; for(let i=0;i<5&&el;i++){const c=getComputedStyle(el); if(c.backgroundColor!=='rgba(0, 0, 0, 0)') return {tag:el.tagName,bg:c.backgroundColor,color:c.color}; el=el.parentElement;} return null; }); console.log(tag,'newchat hover',JSON.stringify(s)); await snap(page,tag+'-newchat-hover'); }
  // Think click
  const think = tag==='ref' ? page.locator('button[aria-label="Think"], button:has-text("Think")').first() : page.locator('button[aria-label*="Model selection"]').first();
  if (await think.count()) {
    await think.click({ timeout:3000 }).catch(e=>console.log(tag,'think click err',String(e).slice(0,80)));
    await page.waitForTimeout(600);
    const open = await page.evaluate(() => {
      const cands = [...document.querySelectorAll('[role=menu],[role=dialog],[data-slot=model-selector],[data-popper-content-wrapper],[data-placement],dialog,[popover]')].filter(e=>{const b=e.getBoundingClientRect();return b.width>80&&b.height>30;});
      return cands.map(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return {tag:e.tagName,role:e.getAttribute('role'),slot:e.getAttribute('data-slot'),rect:{x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)},bg:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow,border:s.border,padding:s.padding,font:s.fontSize,html:e.outerHTML.slice(0,500)};});
    });
    console.log(tag,'POPOVER',JSON.stringify(open).slice(0,2000));
    await snap(page,tag+'-think-open');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  }
  await ctx.close();
}
await browser.close();
