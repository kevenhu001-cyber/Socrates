import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 415, height: 770 } });
await page.addInitScript(() => {
  localStorage.setItem('socrates-web-chat-options', JSON.stringify({ state: { modelId: null, mode: 'tutor', reasoning: 'auto', speed: 'standard', directive: null }, version: 0 }));
  localStorage.setItem('socrates-cookie-consent', 'accepted');
});
await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const chip = page.locator('[class*="learningChip"]').first();
const out = await chip.evaluate((el) => {
  const label = el.querySelector('.mantine-Button-label');
  // scan all rules matching this label element
  const hits = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    const walk = (list, media) => {
      for (const rule of list) {
        if (rule.cssRules) { walk(rule.cssRules, rule.conditionText ?? media); continue; }
        if (!rule.selectorText) continue;
        for (const sel of rule.selectorText.split(',')) {
          try {
            if (label.matches(sel.trim())) {
              const props = [];
              for (const p of rule.style) if (['height', 'min-height', 'max-height', 'line-height', 'display', 'overflow', 'font-size', 'align-self', 'contain', 'flex'].some((k) => p.includes(k))) props.push(`${p}:${rule.style.getPropertyValue(p)}`);
              hits.push({ sel: sel.trim().slice(0, 90), media: media ?? null, props: props.join('; ') });
            }
          } catch { /* invalid sel */ }
        }
      }
    };
    walk(rules, null);
  }
  return { hits, childNodes: [...label.childNodes].map((n) => `${n.nodeType}:${(n.textContent ?? '').slice(0, 20)}`), innerHTML: label.innerHTML.slice(0, 200) };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
