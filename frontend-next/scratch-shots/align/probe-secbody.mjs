import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await page.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await page.waitForFunction(() => document.body.innerText.length>120 && !/Loading projects|Loading chats/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{});
await page.waitForTimeout(1200);
const out = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const heads = [...document.querySelectorAll('button')].filter(e => /^(Projects|Recents)$/.test((e.textContent||'').trim().slice(0,20)) || /^(Projects|Recents)/.test((e.textContent||'').trim()));
  const res = heads.map(h => {
    const headRow = h.parentElement; // sectionHead
    const body = headRow.nextElementSibling;
    const firstRow = body && body.firstElementChild;
    const link = firstRow && firstRow.querySelector('a,button,div');
    return { head:(h.textContent||'').trim().slice(0,12), headRect:r(headRow), bodyCls: String(body?.className).slice(0,50), bodyRect: body?r(body):null, bodyPad: body?getComputedStyle(body).padding:null, firstRowRect: firstRow?r(firstRow):null, firstRowPad: firstRow?getComputedStyle(firstRow).padding:null, firstRowCls:String(firstRow?.className).slice(0,50), linkRect: link?r(link):null };
  });
  return res;
});
console.log(JSON.stringify(out,null,1));
await browser.close();
