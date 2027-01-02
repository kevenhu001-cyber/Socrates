import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900} }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
console.log(await p.evaluate(() => ({
  hover: matchMedia('(hover: hover)').matches,
  fine: matchMedia('(pointer: fine)').matches,
  wide: matchMedia('(min-width: 48em)').matches,
})));
await b.close();
