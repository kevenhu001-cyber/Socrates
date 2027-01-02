import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [tag,url] of [['ref','http://127.0.0.1:4173/'],['next','http://127.0.0.1:5180/']]) {
  const p = await b.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' }).then(c=>c.newPage());
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForFunction(() => document.body.innerText.length>80 && !/Loading/.test(document.body.innerText), {timeout:15000}).catch(()=>{});
  if (tag==='next') { const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{}); }
  await p.waitForTimeout(1500);
  const out = await p.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const st = (el, props) => { const s=getComputedStyle(el); const o={}; for (const p of props) o[p]=s[p]; return o; };
    const vis = el => { const b=el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const inside = e => e.getBoundingClientRect().x < 260;
    const q = (pred) => [...document.querySelectorAll('a,button,div,span,h2')].filter(e=>vis(e)&&inside(e)).find(pred);
    const o = {};
    // brand
    const brand = q(e=>/^(ChatGPT|Socrates)/.test((e.textContent||'').trim()) && e.children.length<3 && e.getBoundingClientRect().y<60);
    if (brand) o.brand = {rect:r(brand), style:st(brand,['fontSize','fontWeight','color','lineHeight','letterSpacing','fontFamily'])};
    // new chat row
    const nc = q(e=>(e.textContent||'').trim().startsWith('New chat') && (e.tagName==='A'||e.tagName==='BUTTON'));
    if (nc) o.newChat = {rect:r(nc), style:st(nc,['fontSize','fontWeight','color','background','backgroundColor','borderRadius','height','padding'])};
    // first nav row after new chat
    const row1 = q(e=>/^(Images|Learning)/.test((e.textContent||'').trim()) && (e.tagName==='A'||e.tagName==='BUTTON'));
    if (row1) o.row1 = {rect:r(row1), style:st(row1,['fontSize','fontWeight','color','backgroundColor','height','marginTop','padding'])};
    // measure gaps: all nav rows positions
    o.navRowYs = [...document.querySelectorAll('a,button')].filter(e=>vis(e)&&inside(e)&&e.getBoundingClientRect().y>50&&e.getBoundingClientRect().y<260&&e.getBoundingClientRect().width>150).map(e=>({t:(e.textContent||'').trim().slice(0,14),y:+e.getBoundingClientRect().y.toFixed(1),h:+e.getBoundingClientRect().height.toFixed(1)}));
    // section head text (the innermost text element)
    const head = [...document.querySelectorAll('button')].find(e=>(e.textContent||'').trim().startsWith('Recents') && inside(e));
    if (head) {
      const txt = head.querySelector('span,h2,div') || head;
      o.headBtn = {rect:r(head), style:st(head,['color','fontSize','fontWeight','padding','margin'])};
      // find actual text node element
      let deepest = head;
      while (deepest.children.length && deepest.getBoundingClientRect().height>10) {
        const nxt = [...deepest.children].find(c=>(c.textContent||'').includes('Recents') && !c.querySelector('svg') && getComputedStyle(c).fontSize);
        if (!nxt||nxt===deepest) break; deepest = nxt;
        if ([...deepest.children].every(c=>!(c.textContent||'').includes('Recents'))) break;
      }
      o.headText = {cls:String(deepest.className).slice(0,50), style:st(deepest,['color','fontSize','fontWeight','lineHeight','letterSpacing','textTransform'])};
    }
    // recent row text color
    const rr = [...document.querySelectorAll('a')].find(e=>e.getBoundingClientRect().y>350&&inside(e)&&(e.textContent||'').trim().length>3);
    if (rr) o.recentRow = {rect:r(rr), style:st(rr,['color','fontSize','fontWeight','lineHeight'])};
    // empty state "No projects"
    const np = [...document.querySelectorAll('div,span,a,button')].find(e=>(e.textContent||'').trim()==='No projects'&&vis(e)&&inside(e));
    if (np) o.noProjects = {rect:r(np), style:st(np,['color','fontSize','fontWeight','height','padding'])};
    // section action buttons (trailing)
    const acts = [...document.querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect();return vis(e)&&inside(e)&&b.width<=30&&b.y>200&&b.y<420&&b.x>180});
    o.trailingActions = acts.map(e=>({rect:r(e),aria:e.getAttribute('aria-label'),op:getComputedStyle(e).opacity,vis:getComputedStyle(e).visibility})).slice(0,4);
    // footer account + upgrade
    const up = [...document.querySelectorAll('a,button')].find(e=>(e.textContent||'').trim()==='Upgrade'&&vis(e));
    if (up) o.upgrade = {rect:r(up), style:st(up,['color','backgroundColor','borderRadius','height','fontSize','fontWeight','padding'])};
    return o;
  });
  console.log('===',tag);
  console.log(JSON.stringify(out,null,1));
  await p.close();
}
await b.close();
