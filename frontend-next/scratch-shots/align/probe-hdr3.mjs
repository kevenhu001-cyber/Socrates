import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),w:+b.width.toFixed(1)}; };
  const tbtn = document.querySelector('h1 button');
  const share = [...document.querySelectorAll('button')].find(e=>/share/i.test(e.getAttribute('aria-label')||'')&&e.getBoundingClientRect().y<56);
  return { title: tbtn?r(tbtn):null, share: share?r(share):null };
});
console.log(JSON.stringify(out));
await b.close();
