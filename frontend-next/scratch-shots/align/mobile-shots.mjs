import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', deviceScaleFactor:2, isMobile:true, hasTouch:true });
  const p = await ctx.newPage();
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  await p.screenshot({path:`scratch-shots/align/m-home-${tag}.png`});
  // open the navigation drawer: click the sidebar/menu button top-left
  const opener = p.locator('button[aria-label*="navigation" i], button[aria-label*="menu" i], button[aria-label*="sidebar" i]').first();
  if (await opener.count()) { await opener.click().catch(()=>{}); await p.waitForTimeout(900); }
  await p.screenshot({path:`scratch-shots/align/m-drawer-${tag}.png`});
  await p.close();
  await ctx.close();
}
await b.close();
console.log('done');
