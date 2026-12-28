import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark' }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForTimeout(2500);
const out = await page.evaluate(async () => {
  const info = [];
  for (const sheet of document.styleSheets) {
    let n = 0; try { n = sheet.cssRules.length; } catch(e) { n = 'ERR'; }
    info.push({ href: sheet.href, type: sheet.ownerNode && sheet.ownerNode.tagName, n });
  }
  // fetch the workspace module css through vite
  const res = await fetch('/app/routes/workspace.module.css').then(r=>r.text()).catch(e=>'ERR '+e.message);
  const m = res.match(/[^\n]*chromeButton[^\n]*/g) || [];
  return { sheets: info, chromeInModule: m.slice(0,10), total: m.length };
});
console.log(JSON.stringify(out,null,1));
await browser.close();
