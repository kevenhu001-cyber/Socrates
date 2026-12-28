// Round 3: hover states, New chat row, brand, usercard, light scheme, mobile, threads.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const STYLE_PROBE = `(() => {
  const out = {};
  const r = (el) => { const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
  const cs = (el, props) => { const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const TYPO = ['fontSize','fontWeight','lineHeight','letterSpacing','color'];
  const ALL = [...TYPO,'backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','margin','marginTop','marginBottom','border','borderWidth','borderColor','boxShadow','gap','maxWidth','width','minHeight','height','opacity'];

  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const byTextVis = (txt) => [...document.querySelectorAll('a,button,div,span,p,h1,h2,h3,li')].find(e => vis(e) && (e.textContent||'').trim() === txt);

  // visible "New chat" row (the full row element: climb until parent has different box)
  let nc = byTextVis('New chat');
  if (nc) {
    let row = nc;
    while (row.parentElement && row.parentElement.getBoundingClientRect().width < 150 && row.parentElement.children.length === 1) row = row.parentElement;
    out.newChatRow = { rect: r(row), style: cs(row, ALL) };
    const svg = row.querySelector('svg'); if (svg) out.newChatRow.svg = r(svg);
    // hover bg
    row.dispatchEvent(new MouseEvent('mouseover', {bubbles:true}));
  }
  // brand wordmark (top-left large text)
  const brand = [...document.querySelectorAll('a,div,span,button')].find(e => vis(e) && {ChatGPT:1,Socrates:1}[(e.textContent||'').trim()] && e.getBoundingClientRect().y < 60);
  if (brand) out.brand = { text: brand.textContent.trim(), rect: r(brand), style: cs(brand, TYPO), svg: brand.querySelector('svg,img') ? r(brand.querySelector('svg,img')) : null };

  // top icon buttons
  out.topBtns = [...document.querySelectorAll('button,a')].filter(e => { const b = e.getBoundingClientRect(); return b.y < 60 && b.width > 20 && b.width < 60 && b.height > 20; }).map(e => ({ aria: e.getAttribute('aria-label') || (e.textContent||'').trim().slice(0,24), rect: r(e), style: cs(e, ['borderRadius','backgroundColor','color','padding']), svg: e.querySelector('svg') ? r(e.querySelector('svg')) : null }));

  // nav row normal (Images / Learning / Plugins) for color
  for (const t of ['Images','Learning','Library','Plugins','More']) {
    const el = byTextVis(t); if (el) { out['nav_'+t] = { rect: r(el), style: cs(el, [...TYPO,'paddingLeft','paddingRight','paddingTop','paddingBottom','borderRadius','backgroundColor','gap']), svg: el.querySelector('svg') ? r(el.querySelector('svg')) : null }; }
  }
  // section labels
  for (const t of ['Projects','Recents']) { const el = byTextVis(t); if (el) out['sec_'+t] = { rect: r(el), style: cs(el, TYPO), svg: el.querySelector('svg') ? r(el.querySelector('svg')) : null }; }
  // recent row (first)
  const recent = [...document.querySelectorAll('a')].find(e => { const b = e.getBoundingClientRect(); return b.x < 270 && b.y > 250 && b.y < 700 && b.width > 100 && (e.textContent||'').trim().length > 3 && !/chat|Images|Plugins|More|Library|Learning/i.test(e.textContent); });
  if (recent) out.recentRow = { text: (recent.textContent||'').trim().slice(0,30), rect: r(recent), style: cs(recent, [...TYPO,'paddingLeft','borderRadius','height','minHeight','display','alignItems']) };

  // user card: name strong + plan + avatar + trigger
  const trigger = [...document.querySelectorAll('button,a,div')].find(e => { const b = e.getBoundingClientRect(); return b.y > innerHeight-100 && b.x < 260 && b.width > 120 && b.height > 30 && b.height < 90 && (e.textContent||'').length > 1; });
  if (trigger) {
    out.userCard = { rect: r(trigger), style: cs(trigger, ['padding','borderRadius','backgroundColor','gap','height']) };
    const av = trigger.querySelector('img,svg,span,div'); if (av) out.userAvatar = { rect: r(av), style: cs(av,['width','height','borderRadius','backgroundColor','fontSize','fontWeight','color']) };
    const strong = trigger.querySelector('strong') || [...trigger.querySelectorAll('*')].find(x => parseFloat(getComputedStyle(x).fontWeight) >= 500);
    if (strong) out.userName = { text: strong.textContent.trim().slice(0,20), rect: r(strong), style: cs(strong, TYPO) };
    const plan = [...trigger.querySelectorAll('*')].find(x => { const t = (x.textContent||'').trim(); return /^(Free|Pro|Plus|Go)$/.test(t); });
    if (plan) out.userPlan = { text: plan.textContent.trim(), rect: r(plan), style: cs(plan, TYPO) };
  }
  // disclaimer line under composer
  const disc = [...document.querySelectorAll('div,p,span,a')].find(e => vis(e) && /mistakes|提供/i.test(e.textContent||'') && (e.textContent||'').length < 130);
  if (disc) out.disclaimer = { text: disc.textContent.trim().slice(0,60), rect: r(disc), style: cs(disc, TYPO) };

  out.bodyBg = getComputedStyle(document.body).backgroundColor;
  out.htmlBg = getComputedStyle(document.documentElement).backgroundColor;
  const main = document.querySelector('main,[role=main]') || document.body.firstElementChild;
  if (main) out.mainBg = getComputedStyle(main).backgroundColor;
  // sidebar bg
  const sb = document.querySelector('aside,nav,[class*=sidebar],[class*=rail]');
  if (sb) out.sidebarBg = { bg: getComputedStyle(sb).backgroundColor, rect: r(sb) };
  return out;
})()`;

const HOVER_PROBE = `(() => {
  const el = [...document.querySelectorAll('a,button')].find(e => { const b=e.getBoundingClientRect(); return b.width>150 && b.y>80 && b.y<200 && /Images|Learning|Plugins/.test(e.textContent||''); });
  if (!el) return null;
  el.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));
  el.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
  const s = getComputedStyle(el);
  return { bg: s.backgroundColor, color: s.color };
})()`;

const THREAD_PROBE = `(() => {
  const out = {};
  const r = (el) => { const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1) }; };
  const cs = (el, props) => { const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const TYPO = ['fontSize','fontWeight','lineHeight','letterSpacing','color'];
  const ALL = [...TYPO,'backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','margin','marginTop','marginBottom','marginLeft','marginRight','border','borderWidth','borderColor','maxWidth','width','gap','alignSelf','display'];
  out.url = location.pathname;
  out.bodyBg = getComputedStyle(document.body).backgroundColor;
  // find user bubbles: right aligned colored boxes
  const boxes = [...document.querySelectorAll('div,article,section')].filter(e=>{const b=e.getBoundingClientRect();const s=getComputedStyle(e);const bg=s.backgroundColor;
    return b.width>60&&b.width<900&&b.height>20&&b.height<500&&b.y>50&&b.y<innerHeight-80&&bg!=='rgba(0, 0, 0, 0)'&&bg!=='rgb(0, 0, 0)'&&bg!=='rgb(33, 33, 33)'&&(e.textContent||'').trim().length>3&&e.children.length<8;});
  out.bubbles = boxes.slice(0,8).map(e=>({text:(e.textContent||'').trim().slice(0,36),rect:r(e),style:cs(e,ALL)}));
  const paras=[...document.querySelectorAll('p')].filter(e=>{const b=e.getBoundingClientRect();return b.width>200&&b.y>50&&b.y<innerHeight-60&&(e.textContent||'').trim().length>10;}).slice(0,5);
  out.paras=paras.map(e=>({text:(e.textContent||'').trim().slice(0,36),rect:r(e),style:cs(e,[...TYPO,'marginBottom','marginTop','maxWidth'])}));
  const ta=document.querySelector('textarea,[contenteditable=true]');
  if(ta){let c=ta;for(let i=0;i<8&&c.parentElement;i++){c=c.parentElement;const s=getComputedStyle(c);if(parseFloat(s.borderRadius)>=10&&c.getBoundingClientRect().width>300){out.composer={rect:r(c),style:cs(c,['backgroundColor','borderRadius','border','boxShadow','padding','maxWidth','marginBottom','width'])};break;}}}
  const header=document.querySelector('header');
  if(header) out.header={rect:r(header),style:cs(header,['height','padding','backgroundColor'])};
  // turn spacing: gap between consecutive message articles
  return out;
})()`;

const browser = await chromium.launch();
const result = {};
for (const scheme of ['dark','light']) {
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme: scheme });
  for (const [tag,url] of [['ref',REF],['next',NEXT]]) {
    const page = await ctx.newPage();
    if (tag==='next') await page.addInitScript(() => { try { localStorage.clear(); } catch(e){} });
    await page.goto(url,{waitUntil:'networkidle',timeout:30000}).catch(()=>{});
    await page.waitForTimeout(1200);
    if (tag==='next'){const b=page.getByText('Essential cookies only');if(await b.count())await b.first().click().catch(()=>{});await page.waitForTimeout(300);}
    // set next theme via their control? just probe what renders
    result[`${scheme}-home-${tag}`] = await page.evaluate(STYLE_PROBE);
    result[`${scheme}-hover-${tag}`] = await page.evaluate(HOVER_PROBE);
    // navigate to a thread
    if (tag==='ref') { const l = await page.locator('a',{hasText:'Local demo conversation'}).first(); const href = await l.getAttribute('href').catch(()=>null); if (href) await page.goto(new URL(href, url).href,{waitUntil:'networkidle'}).catch(()=>{}); else await l.click().catch(()=>{}); }
    else { const href = await page.locator('aside a[href], nav a[href]').nth(3).getAttribute('href').catch(()=>null); const cand = await page.locator('a[href]').all(); let picked=null; for (const a of cand){ const h=await a.getAttribute('href'); if (h && /^\/c\/|^\/chat|conversation/.test(h)) { picked=h; break; } }
      if (!picked && href) picked=href;
      if (picked) await page.goto(new URL(picked, url).href,{waitUntil:'networkidle'}).catch(()=>{});
    }
    await page.waitForTimeout(2000);
    result[`${scheme}-thread-${tag}`] = await page.evaluate(THREAD_PROBE);
    await page.screenshot({ path: new URL(`./${scheme}-thread-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1') });
    await page.close();
  }
  await ctx.close();
}
// mobile dark
const ctx = await browser.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', hasTouch:true, isMobile:true });
for (const [tag,url] of [['ref',REF],['next',NEXT]]) {
  const page = await ctx.newPage();
  if (tag==='next') await page.addInitScript(()=>{try{localStorage.clear()}catch(e){}});
  await page.goto(url,{waitUntil:'networkidle',timeout:30000}).catch(()=>{});
  await page.waitForTimeout(1200);
  if (tag==='next'){const b=page.getByText('Essential cookies only');if(await b.count())await b.first().click().catch(()=>{});await page.waitForTimeout(300);}
  result[`mob-${tag}`] = await page.evaluate(STYLE_PROBE);
  await page.screenshot({ path: new URL(`./mob-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1') });
  await page.close();
}
await ctx.close();
await browser.close();
writeFileSync(new URL('./probe3.json', import.meta.url), JSON.stringify(result, null, 2));
console.log('done');
