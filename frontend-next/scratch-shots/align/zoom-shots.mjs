import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const ctx = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark', deviceScaleFactor:2 });
  const p = await ctx.newPage();
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  // section heads + first recents region
  await p.screenshot({path:`scratch-shots/align/zoom-heads-${tag}.png`, clip:{x:0,y:tag==='ref'?210:250,width:270,height:260}});
  // nav rows region
  await p.screenshot({path:`scratch-shots/align/zoom-nav-${tag}.png`, clip:{x:0,y:0,width:270,height:230}});
  // footer
  await p.screenshot({path:`scratch-shots/align/zoom-foot-${tag}.png`, clip:{x:0,y:820,width:270,height:80}});
  await p.close();
}
await b.close();
console.log('done');
