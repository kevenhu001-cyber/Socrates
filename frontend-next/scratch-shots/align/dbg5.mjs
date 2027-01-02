import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80, {timeout:15000}).catch(()=>{});
await page.waitForTimeout(800);
const out = await page.evaluate(() => {
  const texts = [];
  const walk = (rr) => { for (const r of rr) { if (r.cssRules) walk(r.cssRules); else if (r.cssText && /chromeButton|iconButton|mobileIcon/.test(r.cssText)) texts.push(r.cssText.slice(0,200)); } };
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch(e){} }
  for (const sheet of document.adoptedStyleSheets || []) { try { walk(sheet.cssRules); } catch(e){} }
  // also fetch the raw css module url via vite
  return { nSheets: document.styleSheets.length, nAdopted: (document.adoptedStyleSheets||[]).length, texts: texts.slice(0,40) };
});
console.log(JSON.stringify(out,null,1));
await browser.close();
