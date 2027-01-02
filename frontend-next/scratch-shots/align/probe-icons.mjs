import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const result = {};
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => {
    const t = document.body.innerText;
    return t.length > 120 && !/Loading projects|Loading chats/.test(t);
  }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1000);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
  const data = await page.evaluate(() => {
    const out = [];
    const seen = new Set();
    for (const svg of document.querySelectorAll('svg')) {
      const b = svg.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      // nearest labelled ancestor
      let el = svg.parentElement, label = '';
      for (let i=0;i<4 && el;i++){
        const a = el.getAttribute('aria-label') || el.getAttribute('title');
        if (a) { label = a; break; }
        const t = (el.textContent||'').trim();
        if (t && t.length < 40) { label = t; break; }
        el = el.parentElement;
      }
      const key = label + '|' + Math.round(b.width);
      if (seen.has(key)) continue; seen.add(key);
      const html = svg.outerHTML.replace(/\s+/g,' ').slice(0, 500);
      out.push({ label, rect:{x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}, html });
    }
    return out;
  });
  result[tag] = data;
  console.log('====', tag, 'icons:', data.length);
  for (const d of data) console.log(`  [${d.label}] ${d.rect.w}x${d.rect.h} @${d.rect.x},${d.rect.y}  ${d.html.slice(0,150)}`);
  await page.close();
}
writeFileSync('scratch-shots/align/icons-probe.json', JSON.stringify(result,null,1));
await browser.close();
