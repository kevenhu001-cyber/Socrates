import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1500);
const out = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e => /Open navigation/.test(e.getAttribute('aria-label')||''));
  if (!btn) return {err:'no btn', texts:[...document.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')).slice(0,10)};
  const hits = [];
  const walk = (rules, media) => { for (const rule of rules) {
    if (rule.cssRules) { walk(rule.cssRules, (media?media+' && ':'')+(rule.conditionText||'')); continue; }
    if (!rule.selectorText || !rule.style) continue;
    let m=false; try { m = btn.matches(rule.selectorText); } catch(e){}
    if (!m) continue;
    for (const p of rule.style) {
      if (/^(min-)?(inline|block)?-?size$|^width$|^height$|min-w|min-h|border-radius/.test(p)) hits.push({ media:media||'-', sel: rule.selectorText.slice(0,100), p, v: rule.style.getPropertyValue(p) });
    }
  }};
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules,''); } catch(e){} }
  return {w:getComputedStyle(btn).width, mw:getComputedStyle(btn).minWidth, hits};
});
console.log(JSON.stringify(out,null,1));
await browser.close();
