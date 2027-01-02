import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('h1 button', { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(1500);
const out = await p.evaluate(() => {
  const el = document.querySelector('h1 button');
  if (!el) return { err: 'no button' };
  const props = ['border-radius','padding','padding-inline','padding-left','padding-right','min-height','height','border','gap'];
  const hits = [];
  const walk = (list, ctx) => {
    for (const r of list) {
      if (r.cssRules && r.cssRules.length) { walk(r.cssRules, (ctx?ctx+' > ':'') + (r.conditionText || r.name || r.constructor.name)); continue; }
      if (!r.selectorText) continue;
      let ok = false;
      try { ok = el.matches(r.selectorText); } catch (e) { ok = 'ERR:' + e.message.slice(0,40); }
      if (!ok || typeof ok !== 'boolean') continue;
      const decls = {};
      for (const prop of props) { const v = r.style.getPropertyValue(prop); if (v) decls[prop] = v; }
      if (Object.keys(decls).length) hits.push({ ctx: ctx || '', sel: r.selectorText.slice(0,140), decls });
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, ''); } catch (e) { hits.push({ err: 'sheet: ' + e.message }); }
  }
  return { hits };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
