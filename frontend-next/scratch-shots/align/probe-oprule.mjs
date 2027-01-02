import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(1800);
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
const out = await p.evaluate(() => {
  const el = document.querySelector('[class*=sectionActions]');
  if (!el) return {err:'none'};
  const hits = [];
  const walk = (list, ctx) => {
    for (const rule of list) {
      if (rule.cssRules && rule.cssRules.length) { walk(rule.cssRules, `${ctx} > ${rule.type === 4 ? rule.conditionText : rule.constructor.name}`); continue; }
      if (!rule.selectorText) continue;
      let m = false;
      try { m = el.matches(rule.selectorText); } catch {}
      if (!m) continue;
      if (rule.style.getPropertyValue('opacity') || rule.style.getPropertyValue('display') || rule.style.getPropertyValue('width'))
        hits.push({sel: rule.selectorText.slice(0,90), ctx: ctx.slice(-60), op: rule.style.getPropertyValue('opacity'), w: rule.style.getPropertyValue('width')});
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, sheet.href ? sheet.href.split('/').pop().slice(0,30) : 'inline'); } catch {}
  }
  return { cls: String(el.className), op: getComputedStyle(el).opacity, hits };
});
console.log(JSON.stringify(out,null,1));
await b.close();
