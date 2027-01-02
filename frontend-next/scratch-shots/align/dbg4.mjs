import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1000);
const out = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e => /Open navigation/.test(e.getAttribute('aria-label')||''));
  const sels = ['.chromeButton', '.header[data-chat-header] .chromeButton', '[class*=chromeButton]', '.header [class*=chromeButton]'];
  const res = { found: !!btn };
  if (btn) for (const s of sels) { try { res[s] = btn.matches(s); } catch(e) { res[s] = 'ERR '+e.message.slice(0,50); } }
  // count cssRules containing chromeButton
  let texts = [];
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch(e) { continue; }
    const walk = rr => { for (const r of rr) { if (r.cssRules) walk(r.cssRules); else if (r.cssText && r.cssText.includes('chromeButton')) texts.push(r.cssText.slice(0,160)); } };
    try { walk(rules); } catch(e){}
  }
  res.chromeRules = texts;
  return res;
});
console.log(JSON.stringify(out,null,1));
await browser.close();
