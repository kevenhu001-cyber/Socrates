import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(800);
await page.click('a[href="/chat/local-stub-rlc"]').catch(()=>{});
await page.waitForTimeout(3500);
const out = await page.evaluate(() => {
  const h1 = document.querySelector('h1');
  const btn = h1 && h1.querySelector('button');
  if (!btn) return 'no btn';
  return { cls: btn.className, r: getComputedStyle(btn).borderRadius, pad: getComputedStyle(btn).padding, outer: btn.outerHTML.slice(0,300) };
});
console.log(JSON.stringify(out,null,1));
await browser.close();
