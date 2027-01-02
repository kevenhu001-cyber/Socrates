import { chromium } from 'playwright';
const browser = await chromium.launch();
const out = {};
const css = (el, p) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const k of p) o[k] = s[k]; return o; };
async function home(page, tag) {
  const m = await page.evaluate(() => {
    const r = el => { if(!el) return null; const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const cs = (el,p) => { if(!el) return null; const s=getComputedStyle(el); const o={}; for(const k of p)o[k]=s[k]; return o; };
    const leaf = t => [...document.querySelectorAll('a,button,span,p,div')].find(e => (e.textContent||'').trim()===t && e.children.length===0 && e.getBoundingClientRect().width>0);
    const info = (t) => { const l=leaf(t); if(!l) return null; let row=l; for(let i=0;i<5&&row.parentElement;i++){ const b=row.getBoundingClientRect(); if(b.width>150&&b.height>=24) break; row=row.parentElement;} return {leaf:r(l), leafStyle:cs(l,['fontSize','lineHeight','fontWeight','color']), row:r(row), rowStyle:cs(row,['backgroundColor','borderRadius','padding','gap'])}; };
    const navBtn = [...document.querySelectorAll('button,a')].find(e=>{const b=e.getBoundingClientRect();return b.y<52&&b.x>150&&b.x<260&&b.width>=30&&b.width<60;});
    const addBtn = document.querySelector('button[aria-label="Tools and attachments"],button[aria-label="Add files and more"]');
    const modelBtn = document.querySelector('button[aria-label*="Model selection"]');
    const header = document.querySelector('header');
    return {
      newchat: info('New chat'), projects: info('Projects'), recents: info('Recents'), noprojects: info('No projects'),
      navBtn: navBtn && { rect:r(navBtn), style:cs(navBtn,['color','backgroundColor','borderRadius']) },
      addBtn: addBtn && { rect:r(addBtn), style:cs(addBtn,['width','height','color','borderRadius']) },
      modelBtn: modelBtn && { rect:r(modelBtn), style:cs(modelBtn,['width','height','color','fontSize','fontWeight','padding']), svg: modelBtn.querySelector('svg') && r(modelBtn.querySelector('svg')) },
      header: header && { rect:r(header), buttons:[...header.querySelectorAll('button,a')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0;}).map(e=>({label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,20),rect:r(e),style:cs(e,['color','backgroundColor','borderRadius','fontSize'])})) },
      greeting: (()=>{const g=[...document.querySelectorAll('h1,h2,div,p')].find(e=>/What can I help|What’s on the agenda|Where should we begin|Ready when/.test(e.textContent||'')&&e.children.length<4); return g && {text:g.textContent.trim().slice(0,40), rect:r(g), style:cs(g,['fontSize','lineHeight','color'])};})(),
    };
  });
  return m;
}
async function thread(page, tag) {
  return page.evaluate(() => {
    const r = el => { if(!el) return null; const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
    const cs = (el,p) => { if(!el) return null; const s=getComputedStyle(el); const o={}; for(const k of p)o[k]=s[k]; return o; };
    const main = document.querySelector('main,[role=main]');
    const bubbles = [...(main||document).querySelectorAll('div')].filter(e => {const s=getComputedStyle(e),b=e.getBoundingClientRect(); return b.width>60&&b.width<700&&b.height>20&&b.height<300&&parseFloat(s.borderRadius)>=12&&b.y>52&&b.y<innerHeight;});
    const actions = [...(main||document).querySelectorAll('button')].filter(e=>{const b=e.getBoundingClientRect();return b.width>=18&&b.width<=48&&b.height>=18&&b.height<=48&&b.y>52;});
    const title = document.querySelector('button[aria-label*="options"], button[aria-label*="Conversation options"]');
    return {
      bubbles: bubbles.slice(0,3).map(e=>({text:e.textContent.trim().slice(0,30),rect:r(e),style:cs(e,['backgroundColor','color','fontSize','lineHeight','borderRadius','padding','maxWidth'])})),
      actions: actions.slice(0,14).map(e=>({label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,16),rect:r(e),style:cs(e,['color','backgroundColor','borderRadius','opacity'])})),
      titleBtn: title && {rect:r(title), style:cs(title,['borderRadius','fontSize','fontWeight'])},
      scrollBtn: (()=>{const b=[...document.querySelectorAll('button')].find(e=>/Scroll to bottom/i.test(e.getAttribute('aria-label')||'')); return b && {rect:r(b), style:cs(b,['backgroundColor','color','borderRadius','boxShadow','opacity'])};})(),
    };
  });
}
async function setup(page, tag, path='') {
  const base = tag==='ref' ? 'http://127.0.0.1:4173' : 'http://127.0.0.1:5180';
  await page.goto(base+path, { waitUntil:'domcontentloaded', timeout:30000 });
  await page.waitForTimeout(tag==='ref'?1600:2200);
  if (tag==='next') { const b=page.getByText('Essential cookies only'); if (await b.count()) await b.first().click().catch(()=>{}); await page.waitForTimeout(300); }
  if (tag==='next') await page.waitForFunction(() => document.body.innerText.length > 160 && !/couldn’t open|Failed to fetch/.test(document.body.innerText), { timeout: 20000 }).catch(()=>{});
}
for (const vp of [{name:'desktop',width:1440,height:900},{name:'mobile',width:390,height:844,isMobile:true,hasTouch:true}]) {
  const ctx = await browser.newContext({ viewport:{width:vp.width,height:vp.height}, colorScheme:'dark', isMobile:!!vp.isMobile, hasTouch:!!vp.hasTouch });
  for (const tag of ['ref','next']) {
    const page = await ctx.newPage();
    await setup(page, tag);
    out[`${vp.name}-${tag}-home`] = await home(page, tag);
    await page.screenshot({ path:`scratch-shots/align/v2-${vp.name}-${tag}-home.png` });
    if (vp.name==='desktop') {
      // hover add
      const addSel = tag==='ref' ? 'button[aria-label="Add files and more"]' : 'button[aria-label="Tools and attachments"]';
      if (await page.locator(addSel).count()) { await page.locator(addSel).first().hover(); await page.waitForTimeout(250); out[tag+'-addHover'] = await page.evaluate(s=>{const e=document.querySelector(s),c=getComputedStyle(e);return {bg:c.backgroundColor,color:c.color,radius:c.borderRadius};},addSel); }
      // hover newchat
      await page.mouse.move(100,77); await page.waitForTimeout(250);
      out[tag+'-newchatHover'] = await page.evaluate(()=>{const e=[...document.querySelectorAll('a,button')].find(x=>/New chat/.test(x.getAttribute('aria-label')||x.textContent||'')&&x.getBoundingClientRect().width>100); if(!e)return null; const c=getComputedStyle(e); return {bg:c.backgroundColor,color:c.color};});
      // open model menu
      try {
        const trigger = page.locator(tag==='ref' ? 'button:has-text("Think")' : 'button[aria-label*="Model selection"]').first();
        if (await trigger.count()) { await trigger.click({ force:true, timeout:3000 }); await page.waitForTimeout(700); await page.screenshot({path:`scratch-shots/align/v2-menu-${tag}.png`}); }
      } catch(e) {}
    }
    await page.close();
  }
  await ctx.close();
}
// threads
{
  const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
  for (const tag of ['ref','next']) {
    const page = await ctx.newPage();
    if (tag==='ref') { await setup(page,'ref'); await page.getByText('Local demo conversation').first().click().catch(()=>{}); await page.waitForTimeout(1600); }
    else { await setup(page,'next','/chat/local-stub-rlc'); await page.waitForFunction(()=>document.body.innerText.length>300,{timeout:15000}).catch(()=>{}); await page.waitForTimeout(1800); }
    out[`desktop-${tag}-thread`] = await thread(page, tag);
    await page.screenshot({ path:`scratch-shots/align/v2-desktop-${tag}-thread.png` });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(out,null,1));
