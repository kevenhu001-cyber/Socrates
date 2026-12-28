import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await ctx.newPage();
  await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => {
    const t = document.body.innerText;
    return t.length > 120 && !/Loading projects|Loading chats/.test(t);
  }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => {
    const body = document.body.innerText.slice(0, 800);
    const sidebar = document.querySelector('aside,nav');
    return { title: document.title, text: body };
  });
  console.log('==', tag, '|', info.title);
  console.log(info.text.split('\n').filter(Boolean).join(' | ').slice(0, 600));
  await page.screenshot({path:`scratch-shots/align/latest-${tag}-home.png`});
  await page.close();
}
await browser.close();
