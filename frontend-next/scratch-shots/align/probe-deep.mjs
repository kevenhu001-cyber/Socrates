// Deep probe: CSS vars, exact typography, composer details, conversation view.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const PROBE = `(() => {
  const out = {};
  const r = (el) => { const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1) }; };
  const cs = (el, props) => { const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const TYPO = ['fontSize','fontWeight','lineHeight','letterSpacing','color'];
  const ALL = [...TYPO,'backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','margin','marginTop','marginBottom','border','borderWidth','borderColor','boxShadow','gap','maxWidth','width','minHeight','height','display','alignItems','justifyContent'];

  // all :root CSS custom properties that look like color/surface tokens
  const rootStyle = getComputedStyle(document.documentElement);
  const vars = {};
  for (const sheet of document.styleSheets) {
    try { for (const rule of sheet.cssRules) {
      if (rule.selectorText === ':root' || (rule.selectorText||'').includes('html')) {
        for (const name of rule.style || []) if (name.startsWith('--')) vars[name] = rule.style.getPropertyValue(name).trim();
      }
    }} catch(e){}
  }
  // filter to interesting ones
  out.vars = Object.fromEntries(Object.entries(vars).filter(([k]) => /surface|text|bg|color|border|main|sidebar|message|composer|gray|grey|fill|stroke/i.test(k)).slice(0,80));

  // greeting exact typography — largest text in center
  const texts = [...document.querySelectorAll('h1,h2,h3,div,p,span')].filter(e => {
    const b = e.getBoundingClientRect(); const t=(e.textContent||'').trim();
    return t.length>5 && t.length<80 && b.width>150 && b.y>150 && b.y<innerHeight*0.75 && (e.childElementCount<=3);
  });
  const greet = texts.sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
  if (greet) out.greeting = { text:(greet.textContent||'').trim().slice(0,40), rect:r(greet), style:cs(greet,[...TYPO,'textAlign']) };

  // composer container chain — report each ancestor level
  const ta = document.querySelector('textarea,[contenteditable=true]');
  if (ta) {
    out.input = { rect:r(ta), style:cs(ta,[...TYPO,'padding','height','minHeight','maxHeight']) };
    out.inputPlaceholder = (()=>{ try { return cs(ta,['fontSize']); } catch(e){ return null; } })();
    let c = ta; out.ancestors = [];
    for (let i=0;i<8 && c.parentElement;i++){ c=c.parentElement; const s=getComputedStyle(c); const b=c.getBoundingClientRect();
      if (b.width<200) continue;
      out.ancestors.push({ tag:c.tagName+'.'+(c.className&&String(c.className).split(' ')[0]||''), rect:r(c), style:cs(c,['backgroundColor','borderRadius','padding','paddingTop','paddingBottom','paddingLeft','paddingRight','border','borderWidth','borderColor','boxShadow','maxWidth','marginBottom','gap']) });
      if (out.ancestors.length>=5) break;
    }
    // composer buttons with labels
    const box = out.ancestors[out.ancestors.length-1];
    const boxEl = c;
    out.composerButtons = [...boxEl.querySelectorAll('button')].map(b => ({ aria:b.getAttribute('aria-label')||(b.textContent||'').trim().slice(0,20), rect:r(b), style:cs(b,['backgroundColor','borderRadius','width','height','color','border','padding']) , svg:(b.querySelector('svg')?r(b.querySelector('svg')):null)}));
  }

  // sidebar nav items — first-level rows
  const navRows = [...document.querySelectorAll('a,button,li,div[role=button]')].filter(e=>{
    const b=e.getBoundingClientRect(); return b.x<270 && b.x<20 && b.width>150 && b.width<280 && b.height>25 && b.height<60 && b.y>40 && b.y<600;
  });
  out.navRows = navRows.slice(0,12).map(e=>({ text:(e.textContent||'').trim().slice(0,30), rect:r(e), style:cs(e,[...TYPO,'padding','paddingLeft','borderRadius','backgroundColor','gap']), svg:(e.querySelector('svg')?r(e.querySelector('svg')):null) }));

  // sidebar container paddings
  const aside = document.querySelector('aside,nav') || navRows[0]?.parentElement;
  if (aside) {
    out.sidebar = { rect:r(aside), style:cs(aside,['backgroundColor','padding','paddingLeft','paddingRight','borderRight','border']) };
    if (aside.parentElement) out.sidebarWrap = { rect:r(aside.parentElement), style:cs(aside.parentElement,['backgroundColor','padding','paddingLeft','paddingRight','width']) };
  }

  // user card text details
  const avatar = [...document.querySelectorAll('div,span')].find(e=>{const b=e.getBoundingClientRect(); return b.y>innerHeight-100 && b.x<60 && b.width>=24 && b.width<=48 && Math.abs(b.width-b.height)<2;});
  if (avatar) out.avatar = { rect:r(avatar), style:cs(avatar,['backgroundColor','borderRadius','color','fontSize','fontWeight']) };
  out.disclaimer = (()=>{ const el=[...document.querySelectorAll('div,p,span')].find(e=>/mistakes|important information|can make/i.test(e.textContent||'') && (e.textContent||'').length<120); return el?{text:el.textContent.trim().slice(0,60),rect:r(el),style:cs(el,TYPO)}:null; })();
  return out;
})()`;

const THREAD_PROBE = `(() => {
  const out = {};
  const r = (el) => { const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1) }; };
  const cs = (el, props) => { const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const TYPO = ['fontSize','fontWeight','lineHeight','letterSpacing','color'];
  const ALL = [...TYPO,'backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','margin','marginTop','marginBottom','border','borderWidth','borderColor','maxWidth','width','gap','alignSelf'];

  // message articles / turn containers
  const arts = [...document.querySelectorAll('article,[data-message],div[class*=message],div[class*=Message],div[class*=turn]')];
  out.articleCount = arts.length;
  // user bubble: right-aligned or bg-filled message
  const bubbles = [...document.querySelectorAll('div')].filter(e=>{
    const b=e.getBoundingClientRect(); const s=getComputedStyle(e);
    return b.width>60 && b.width<800 && b.height>20 && b.height<400 && b.y>60 && b.y<innerHeight-100 &&
      parseFloat(s.borderRadius)>=10 && s.backgroundColor!=='rgba(0, 0, 0, 0)' && (e.textContent||'').trim().length>3;
  }).slice(0,6);
  out.bubbles = bubbles.map(e=>({text:(e.textContent||'').trim().slice(0,40),rect:r(e),style:cs(e,ALL)}));
  // assistant text paragraphs
  const paras = [...document.querySelectorAll('p')].filter(e=>{const b=e.getBoundingClientRect(); return b.width>200 && b.y>60 && b.y<innerHeight-60 && (e.textContent||'').trim().length>20;}).slice(0,4);
  out.paras = paras.map(e=>({text:(e.textContent||'').trim().slice(0,40),rect:r(e),style:cs(e,TYPO.concat(['marginBottom','maxWidth']))}));
  // main column width
  const main = document.querySelector('main') || paras[0]?.parentElement;
  if (main) out.main = { rect:r(main), style:cs(main,['maxWidth','padding','paddingLeft','paddingRight','backgroundColor']) };
  // composer in thread
  const ta = document.querySelector('textarea,[contenteditable=true]');
  if (ta){ let c=ta; for(let i=0;i<8&&c.parentElement;i++){c=c.parentElement; const s=getComputedStyle(c); if(parseFloat(s.borderRadius)>=10&&c.getBoundingClientRect().width>300){out.threadComposer={rect:r(c),style:cs(c,['backgroundColor','borderRadius','border','boxShadow','padding','maxWidth'])};break;}} }
  out.h1 = (()=>{ const el=document.querySelector('h1,h2'); return el?{text:el.textContent.trim().slice(0,30),rect:r(el),style:cs(el,TYPO)}:null;})();
  return out;
})()`;

const browser = await chromium.launch();
const result = {};
for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  for (const [tag, url] of [['ref', REF], ['next', NEXT]]) {
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1200);
    if (tag === 'next') { const b = page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
    result[`${scheme}-home-${tag}`] = await page.evaluate(PROBE);
    // open first conversation
    const link = page.locator('a,button,li,div[role=button]').filter({ hasText: tag==='ref' ? 'Local demo conversation' : '.' }).first();
    try {
      if (tag === 'ref') { await page.getByText('Local demo conversation').first().click({ timeout: 3000 }); }
      else { await page.locator('aside a, nav a, [class*=sidebar] a').nth(1).click({ timeout: 3000 }).catch(async()=>{ await page.locator('a').filter({hasText:'品质'}).first().click({timeout:2000}); }); }
      await page.waitForTimeout(2000);
    } catch(e) { console.log(tag, 'nav click failed', String(e).slice(0,120)); }
    await page.screenshot({ path: new URL(`./${scheme}-thread-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1') });
    result[`${scheme}-thread-${tag}`] = await page.evaluate(THREAD_PROBE);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(new URL('./deep-measure.json', import.meta.url), JSON.stringify(result, null, 2));
console.log('done');
