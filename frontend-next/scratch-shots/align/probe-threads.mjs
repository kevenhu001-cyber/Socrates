import { chromium } from 'playwright';
const browser = await chromium.launch();
async function run(vp, tag) {
  const ctx = await browser.newContext({ viewport:{width:vp.width,height:vp.height}, colorScheme:'dark', isMobile:!!vp.isMobile, hasTouch:!!vp.hasTouch });
  const page = await ctx.newPage();
  if (tag === 'next') {
    await page.goto('http://127.0.0.1:5180/chat/local-stub-rlc', { waitUntil:'domcontentloaded' });
    await page.waitForTimeout(1500);
    const b = page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{});
    // wait until no skeleton
    await page.waitForFunction(() => !document.querySelector('[class*="skeleton"]') && document.body.innerText.length > 200, { timeout: 20000 }).catch(()=>{});
    await page.waitForTimeout(1500);
  } else {
    await page.goto('http://127.0.0.1:4173/', { waitUntil:'domcontentloaded' });
    await page.waitForTimeout(1200);
    const conv = page.getByText('Local demo conversation').first();
    await conv.click().catch(()=>{});
    await page.waitForTimeout(1800);
  }
  await page.screenshot({ path: `scratch-shots/align/thread2-${vp.name}-${tag}.png` });
  const data = await page.evaluate(() => {
    const r = el => { const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
    const cs = (el, p) => { const s = getComputedStyle(el); const o = {}; for (const k of p) o[k] = s[k]; return o; };
    const main = document.querySelector('main,[role=main]');
    const bubbles = [...(main||document).querySelectorAll('div')].filter(e => { const s=getComputedStyle(e), b=e.getBoundingClientRect(); return b.width>60&&b.width<700&&b.height>20&&b.height<300&&parseFloat(s.borderRadius)>=12&&b.y>52&&b.y<innerHeight; });
    const paras = [...(main||document).querySelectorAll('p')].filter(e => (e.textContent||'').trim().length>20).slice(0,5);
    const actions = [...(main||document).querySelectorAll('button')].filter(e => { const b=e.getBoundingClientRect(); return b.width>=18&&b.width<=48&&b.height>=18&&b.height<=48&&b.y>52; }).slice(0,16);
    const header = [...document.querySelectorAll('header')].find(e => e.getBoundingClientRect().width>200);
    return {
      url: location.href,
      bubbles: bubbles.slice(0,5).map(e => ({ text:e.textContent.trim().slice(0,40), rect:r(e), style:cs(e,['fontSize','lineHeight','color','backgroundColor','borderRadius','padding','maxWidth']) })),
      paras: paras.map(e => ({ text:e.textContent.trim().slice(0,30), rect:r(e), style:cs(e,['fontSize','lineHeight','color','fontWeight','marginTop','marginBottom']) })),
      actions: actions.map(e => ({ label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,16), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','opacity']) })),
      header: header && { rect:r(header), style:cs(header,['backgroundColor','padding','gap']) },
      headerButtons: header ? [...header.querySelectorAll('button,a')].filter(e => { const b=e.getBoundingClientRect(); return b.width>0; }).map(e => ({ label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,20), rect:r(e), style:cs(e,['color','backgroundColor','borderRadius','fontSize','fontWeight']) })) : [],
      title: (() => { const t=[...document.querySelectorAll('button,a,h1,h2,div,span')].find(e => { const s=getComputedStyle(e); const b=e.getBoundingClientRect(); return b.y<52 && b.x>260 && b.x<800 && b.width>60 && b.height>10 && /demo|RLC|电路|tool-flow|品质/i.test(e.textContent||''); }); return t && { text:t.textContent.trim().slice(0,40), rect:r(t), style:cs(t,['fontSize','fontWeight','color','lineHeight']) }; })(),
    };
  });
  console.log(vp.name, tag, JSON.stringify(data));
  await ctx.close();
}
await run({name:'desktop',width:1440,height:900},'ref');
await run({name:'desktop',width:1440,height:900},'next');
await run({name:'mobile',width:390,height:844,isMobile:true,hasTouch:true},'ref');
await run({name:'mobile',width:390,height:844,isMobile:true,hasTouch:true},'next');
await browser.close();
