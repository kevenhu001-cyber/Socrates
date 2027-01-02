import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
await page.waitForTimeout(1200);
const links = await page.evaluate(() => [...document.querySelectorAll('a[href*="/chat/"]')].map(a=>a.getAttribute('href')));
console.log(links);
await browser.close();
