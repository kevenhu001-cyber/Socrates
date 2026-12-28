import { chromium } from 'playwright';
const browser = await chromium.launch();
async function setup(page, tag, path='') {
  const base = tag==='ref' ? 'http://127.0.0.1:4173' : 'http://127.0.0.1:5180';
  await page.goto(base+path, { waitUntil:'domcontentloaded', timeout:30000 });
  await page.waitForTimeout(tag==='ref'?1500:2200);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
}
for (const tag of ['ref','next']) {
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
  const page = await ctx.newPage();
  await setup(page, tag);
  // account menu: click near bottom-left
  await page.mouse.click(100, 875); await page.waitForTimeout(700);
  await page.screenshot({ path:`scratch-shots/align/menu2-account-${tag}.png` });
  const pop = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const cs = (el,p) => { const s=getComputedStyle(el); const o={}; for(const k of p)o[k]=s[k]; return o; };
    const cands = [...document.querySelectorAll('[role=menu], [role=dialog], [data-workspace-menu], [data-slot=dialog], [data-slot=popover], [data-popper-content-wrapper] > *')].filter(e=>{const b=e.getBoundingClientRect();return b.width>80&&b.height>40&&b.y<900&&b.x>0;});
    return cands.map(e=>{const items=[...e.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option],[data-menu-item],button,a')].filter(x=>x.getBoundingClientRect().height>0).slice(0,10).map(x=>({text:x.textContent.trim().slice(0,30), rect:r(x), style:cs(x,['fontSize','lineHeight','fontWeight','color','backgroundColor','borderRadius','padding','gap','minHeight'])})); return {tag:e.tagName,role:e.getAttribute('role'),slot:e.getAttribute('data-slot'),rect:r(e),style:cs(e,['backgroundColor','borderRadius','padding','boxShadow','border','borderColor','fontSize','color']),items};});
  });
  console.log(tag,'ACCOUNT',JSON.stringify(pop).slice(0,2600));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // thread title menu
  await page.mouse.click(300, 26); await page.waitForTimeout(600);
  await page.screenshot({ path:`scratch-shots/align/menu2-title-${tag}.png` });
  const pop2 = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const cs = (el,p) => { const s=getComputedStyle(el); const o={}; for(const k of p)o[k]=s[k]; return o; };
    const cands = [...document.querySelectorAll('[role=menu], [data-conversation-menu], [data-workspace-menu]')].filter(e=>{const b=e.getBoundingClientRect();return b.width>80&&b.height>40;});
    return cands.map(e=>({rect:r(e), style:cs(e,['backgroundColor','borderRadius','padding','boxShadow','border','fontSize','color']), items:[...e.querySelectorAll('[role=menuitem],[data-menu-item]')].slice(0,8).map(x=>({text:x.textContent.trim().slice(0,30),rect:r(x),style:cs(x,['fontSize','color','backgroundColor','borderRadius','padding','gap','minHeight'])}))}));
  });
  console.log(tag,'TITLEMENU',JSON.stringify(pop2).slice(0,1800));
  await page.keyboard.press('Escape');
  await ctx.close();
}
await browser.close();
