import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('h1 button', { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(1500);
const out = await p.evaluate(() => {
  const el = document.querySelector('h1 button');
  if (!el) return { err: 'no button' };
  const cs = getComputedStyle(el);
  const matches = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    const walk = (list, media) => {
      for (const r of list) {
        if (r.cssRules) { walk(r.cssRules, r.conditionText || media); continue; }
        if (!r.selectorText) continue;
        let ok = false;
        try { ok = r.selectorText.split(',').some(s => el.matches(s.trim())); } catch {}
        if (!ok) continue;
        const decls = [];
        for (const prop of ['border-radius','padding','padding-inline','padding-inline-start','padding-inline-end','min-height','height','border','border-top','border-right','border-bottom','border-left']) {
          const v = r.style.getPropertyValue(prop);
          if (v) decls.push(`${prop}:${v}${r.style.getPropertyPriority(prop)?' !':''}`);
        }
        if (decls.length) matches.push({ media, sel: r.selectorText.slice(0,120), decls });
      }
    };
    walk(rules, '');
  }
  return {
    cls: el.className,
    comp: { radius: cs.borderRadius, padding: cs.padding, height: cs.height, minHeight: cs.minHeight, fontSize: cs.fontSize, fontWeight: cs.fontWeight },
    matches,
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
