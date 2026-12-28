import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
for (const [tag, url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForTimeout(tag==='ref'?1600:2500);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(400); }
  const out = await page.evaluate(() => {
    const txt = [];
    const walk = (el, depth) => {
      if (depth > 7) return;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return;
      const own = [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).filter(Boolean).join(' ');
      if (own) txt.push(`${'  '.repeat(depth)}<${el.tagName.toLowerCase()}> "${own.slice(0,80)}" @${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}`);
      for (const c of el.children) walk(c, depth+1);
    };
    walk(document.body, 0);
    return { title: document.title, bodyText: document.body.innerText.slice(0, 1500), txt: txt.slice(0, 250) };
  });
  console.log('===== ' + tag + ' | ' + out.title);
  console.log(out.txt.join('\n'));
  await page.close();
}
await browser.close();
