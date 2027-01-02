import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  await p.screenshot({path:`scratch-shots/align/side-${tag}.png`, clip:{x:0,y:0,width:280,height:900}});
  await p.close();
}
await b.close();
console.log('done');
