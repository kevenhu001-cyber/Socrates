import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.waitForTimeout(1500);
const out = await p.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
  const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
  const aside = document.querySelector('aside') || document.querySelector('nav');
  // find recent rows by text
  const rows = [...aside.querySelectorAll('a,button,div')].filter(e=>{
    const t=(e.textContent||'').trim();
    return vis(e) && /品质因数与带宽|Understanding derivatives|Higher-order/.test(t) && e.getBoundingClientRect().height<60;
  });
  const seen = new Set();
  const list = [];
  for (const e of rows) {
    if (seen.has(e)) continue; seen.add(e);
    const chain = [];
    let n = e;
    for (let i=0;i<4&&n;i++){ chain.push({tag:n.tagName,cls:String(n.className).slice(0,50),rect:r(n),style:st(n,['height','padding','paddingTop','paddingBottom','margin','marginTop','marginBottom','display','gap','alignItems','fontSize','lineHeight'])}); n=n.parentElement; }
    list.push(chain);
    if (list.length>2) break;
  }
  // list container (the group holding all rows)
  const first = rows[0];
  let container = first;
  while (container && container.parentElement && container.parentElement.children.length < 2) container = container.parentElement;
  const group = container ? container.parentElement : null;
  const groupInfo = group ? { cls:String(group.className).slice(0,60), rect:r(group), style:st(group,['display','gap','padding','margin','flexDirection']), kids: group.children.length } : null;
  return { list: list.slice(0,2), group: groupInfo };
});
console.log(JSON.stringify(out,null,1));
await b.close();
