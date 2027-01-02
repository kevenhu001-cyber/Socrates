import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
const b=page.getByText('Essential cookies only'); await page.waitForTimeout(400); if (await b.count()) await b.first().click().catch(()=>{});
await page.waitForTimeout(1200);
const out = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e => /Open navigation/.test(e.getAttribute('aria-label')||''));
  if (!btn) return 'not found';
  const s = getComputedStyle(btn);
  const matched = [];
  for (const sheet of document.styleSheets) {
    try { for (const rule of sheet.cssRules) {
      if (rule.cssText && rule.cssText.includes('chromeButton') && btn.matches(rule.selectorText?.split(' ').pop() || 'x')) matched.push(rule.cssText.slice(0,200));
    }} catch(e){}
  }
  return { cls: btn.className, w:s.width, mw:s.minWidth, h:s.height, mh:s.minHeight, r:s.borderRadius, header: btn.parentElement.className, headerAttrs: btn.parentElement.getAttributeNames().join(' '), shellAttrs: btn.closest('[data-phone-chat]')?.getAttributeNames().join(' ') };
});
console.log(JSON.stringify(out,null,1));
await browser.close();
