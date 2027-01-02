import { chromium } from 'playwright';
const browser = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const page = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.body.innerText.length>120 && !/Loading projects|Loading chats/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); }
  await page.waitForTimeout(1000);
  const out = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),w:+b.width.toFixed(1)}; };
    const aside = document.querySelector('aside,nav');
    // find the top row holding Search+sidebar buttons
    const search = [...document.querySelectorAll('button')].find(e => /search|search chats/i.test(e.getAttribute('aria-label')||'') && e.getBoundingClientRect().x < 260);
    let header = search;
    for (let i=0;i<6 && header.parentElement;i++){ header=header.parentElement; if (header.getBoundingClientRect().width > 240) break; }
    return { aside: aside ? {tag:aside.tagName, ...r(aside)} : null, header: header ? {tag:header.tagName, cls:String(header.className).slice(0,60), ...r(header), pad:getComputedStyle(header).padding} : null, actions: header ? r(header.lastElementChild) : null, brand: header ? r(header.firstElementChild) : null };
  });
  console.log(tag, JSON.stringify(out));
  await page.close();
}
await browser.close();
