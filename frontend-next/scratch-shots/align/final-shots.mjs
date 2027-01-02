import { chromium } from 'playwright';
const b = await chromium.launch();
// mobile thread
const mp = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
await mp.goto('http://127.0.0.1:4173/c/local-demo-conversation', {waitUntil:'domcontentloaded'});
await mp.waitForTimeout(3000);
await mp.screenshot({path:'scratch-shots/align/final-ref-mthread.png'});
await mp.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await mp.waitForTimeout(3000);
await mp.screenshot({path:'scratch-shots/align/final-next-mthread.png'});
await mp.close();
// desktop home
const dp = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await dp.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await dp.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
const cb = dp.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await dp.waitForTimeout(1500);
await dp.screenshot({path:'scratch-shots/align/final-next-home.png'});
await dp.close();
await b.close();
console.log('done');
