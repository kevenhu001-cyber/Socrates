import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url,recentText] of [['ref','http://127.0.0.1:4173/','Local demo'],['next','http://127.0.0.1:5180/','品质因数']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  const out = await p.evaluate((rt) => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    // find recent row by text
    const row = [...document.querySelectorAll('a')].find(e=>(e.textContent||'').includes(rt) && e.getBoundingClientRect().x<260);
    if (!row) return {err:'no row'};
    const chain = [];
    let n = row;
    for (let i=0;i<6&&n;i++){
      chain.push({tag:n.tagName,cls:String(n.className).slice(0,70),rect:r(n),style:st(n,['height','padding','paddingTop','paddingBottom','margin','marginTop','marginBottom','display','gap','flexDirection','borderRadius','background'])});
      n=n.parentElement;
    }
    // section head row chain: find "Projects" or "Recents" button
    const head = [...document.querySelectorAll('button')].find(e=>(e.textContent||'').trim().startsWith('Recents') && e.getBoundingClientRect().x<260);
    const hchain = [];
    if (head) { let m=head; for (let i=0;i<5&&m;i++){ hchain.push({tag:m.tagName,cls:String(m.className).slice(0,70),rect:r(m),style:st(m,['height','padding','margin','marginTop','marginBottom','display','gap','overflow','width','opacity'])}); m=m.parentElement; } }
    // trailing action buttons container visibility
    const actions = head ? [...head.parentElement.parentElement.querySelectorAll('button')].filter(b2=>b2!==head).map(b2=>({cls:String(b2.className).slice(0,40),rect:r(b2),op:getComputedStyle(b2).opacity,vis:getComputedStyle(b2).visibility,display:getComputedStyle(b2).display,parentW:getComputedStyle(b2.parentElement).width,parentOverflow:getComputedStyle(b2.parentElement).overflow})) : [];
    return { chain, hchain, actions };
  }, recentText);
  console.log('===',tag);
  console.log(JSON.stringify(out,null,1));
  await p.close();
}
await b.close();
