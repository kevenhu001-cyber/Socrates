import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForTimeout(1500);
const out = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e => /Open navigation/.test(e.getAttribute('aria-label')||''));
  const hits = [];
  const walk = (rules, media) => { for (const rule of rules) {
    if (rule.cssRules) { walk(rule.cssRules, (media?media+' AND ':'')+(rule.conditionText||rule.media?.mediaText||'')); continue; }
    if (!rule.selectorText || !rule.style) continue;
    try { if (!btn.matches(rule.selectorText)) continue; } catch(e){ continue; }
    for (const p of ['width','min-width','min-inline-size','height','min-height','min-block-size','border-radius']) {
      if (rule.style.getPropertyValue(p)) hits.push({ media, sel: rule.selectorText.slice(0,90), prop: p, val: rule.style.getPropertyValue(p), spec: rule.style.getPropertyPriority(p)||'' });
    }
  }};
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules,''); } catch(e){} }
  return hits;
});
console.log(JSON.stringify(out,null,1));
await browser.close();
