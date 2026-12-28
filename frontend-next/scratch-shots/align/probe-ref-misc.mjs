import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const out = {};
// dark thread header
{
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1200);
  // hover the Think button
  const think = page.locator('button:has-text("Think")').first();
  if (await think.count()) {
    out.thinkRest = await think.evaluate(e => ({ opacity:getComputedStyle(e).opacity, color:getComputedStyle(e).color, gap:getComputedStyle(e).gap, padding:getComputedStyle(e).padding, fontSize:getComputedStyle(e).fontSize, fontWeight:getComputedStyle(e).fontWeight }));
    await think.hover(); await page.waitForTimeout(400);
    out.thinkHover = await think.evaluate(e => ({ opacity:getComputedStyle(e).opacity, color:getComputedStyle(e).color, bg:getComputedStyle(e).backgroundColor }));
    out.thinkHoverHTML = await think.evaluate(e => e.outerHTML.slice(0,800));
  }
  // hover the add (plus) button to see glyph color rest vs hover
  const add = page.locator('button[aria-label="Add files and more"]').first();
  if (await add.count()) {
    out.addRest = await add.evaluate(e => { const s=e.querySelector('svg'); return { color:getComputedStyle(e).color, svgColor:s?getComputedStyle(s).color:null, fill:s?getComputedStyle(s).fill:null }; });
    await add.hover(); await page.waitForTimeout(400);
    out.addHover = await add.evaluate(e => { const s=e.querySelector('svg'); return { color:getComputedStyle(e).color, bg:getComputedStyle(e).backgroundColor, svgColor:s?getComputedStyle(s).color:null }; });
  }
  // go to thread
  await page.getByText('Local demo conversation').first().click().catch(()=>{});
  await page.waitForTimeout(2500);
  out.threadHeader = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = e => { const b=e.getBoundingClientRect(); return b.width>0&&b.height>0; };
    return [...document.querySelectorAll('button,a')].filter(e => vis(e) && e.getBoundingClientRect().y < 60).map(e => {
      const s=getComputedStyle(e); const svgs=[...e.querySelectorAll('svg')].filter(vis);
      return { aria:e.getAttribute('aria-label'), text:(e.textContent||'').trim().slice(0,20), rect:r(e), color:s.color, radius:s.borderRadius, gap:s.gap, fontSize:s.fontSize, fontWeight:s.fontWeight, svgs: svgs.map(v => ({ rect:r(v), color:getComputedStyle(v).color, vb:v.getAttribute('viewBox'), href:(v.querySelector('use')||{}).getAttribute?v.querySelector('use').getAttribute('href'):null })) };
    });
  });
  // message action buttons (visible ones)
  out.threadActions = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = e => { const b=e.getBoundingClientRect(); return b.width>0&&b.height>0; };
    return [...document.querySelectorAll('button')].filter(e => vis(e) && (e.getAttribute('data-turn-actions') !== null || e.closest('[data-turn-actions]'))).slice(0,12).map(e => {
      const s=getComputedStyle(e); const svg=[...e.querySelectorAll('svg')].filter(vis)[0];
      return { aria:e.getAttribute('aria-label'), rect:r(e), color:s.color, radius:s.borderRadius, fontWeight:s.fontWeight, fontSize:s.fontSize, svg: svg?{rect:r(svg),color:getComputedStyle(svg).color,vb:svg.getAttribute('viewBox')}:null };
    });
  });
  await ctx.close();
}
// light home
{
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'light' });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForFunction(() => { const t=document.body.innerText; return t.length>120 && !/Loading projects|Loading chats/.test(t); }, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1200);
  out.light = await page.evaluate(() => {
    const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const vis = e => { const b=e.getBoundingClientRect(); return b.width>0&&b.height>0; };
    const aside = document.querySelector('aside');
    const ta = document.querySelector('textarea,[contenteditable="true"]');
    let box = ta; for (let i=0;i<8 && box.parentElement;i++){ box=box.parentElement; if (parseFloat(getComputedStyle(box).borderRadius)>=20) break; }
    const bs = getComputedStyle(box);
    const greet = [...document.querySelectorAll('h1,h2,p,div')].filter(e => { const b=e.getBoundingClientRect(); const t=(e.textContent||'').trim(); return vis(e) && b.y>250&&b.y<500&&t.length>8&&t.length<70&&e.children.length<=1; }).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0];
    const send = [...document.querySelectorAll('button')].filter(e => (e.getAttribute('aria-label')==='Send')||((e.getAttribute('aria-label')||'').startsWith('Send')))[0];
    const asideBg = aside?getComputedStyle(aside).backgroundColor:null;
    const navBtn = [...document.querySelectorAll('a,button')].filter(e => vis(e) && (e.textContent||'').trim()==='New chat' && e.getBoundingClientRect().x<60)[0];
    const rowSub = [...document.querySelectorAll('a,button')].filter(e => vis(e) && (e.textContent||'').trim()==='Images' && e.getBoundingClientRect().x<60)[0];
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      asideBg,
      composer: { bg: bs.backgroundColor, border: bs.border, shadow: bs.boxShadow, radius: bs.borderRadius, padding: bs.padding },
      greeting: greet ? { color:getComputedStyle(greet).color, fontSize:getComputedStyle(greet).fontSize, fontWeight:getComputedStyle(greet).fontWeight } : null,
      newChat: navBtn ? { color:getComputedStyle(navBtn).color, bg:getComputedStyle(navBtn).backgroundColor } : null,
      subRow: rowSub ? { color:getComputedStyle(rowSub).color } : null,
      send: send ? { bg:getComputedStyle(send).backgroundColor, color:getComputedStyle(send).color, opacity:getComputedStyle(send).opacity, radius:getComputedStyle(send).borderRadius } : null,
    };
  });
  await ctx.close();
}
await browser.close();
writeFileSync('scratch-shots/align/ref-misc.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1).slice(0, 9000));
