// Deeper alignment probe: sidebar, header, conversation, model menu.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const PROBE_SIDEBAR = `(() => {
  const out = {};
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const vis = (el) => { if (!el) return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const leaf = (txt) => [...document.querySelectorAll('a,button,div,span,p,h1,h2,h3,li')].find(e => vis(e) && (e.textContent||'').trim() === txt && e.children.length === 0);
  const row = (txt) => {
    const l = leaf(txt);
    if (!l) return null;
    let el = l;
    for (let i = 0; i < 4 && el.parentElement; i++) {
      const b = el.getBoundingClientRect();
      if (b.width > 150 && b.height >= 24) break;
      el = el.parentElement;
    }
    const svg = el.querySelector('svg');
    return {
      leaf: { rect: r(l), style: cs(l, ['fontSize','fontWeight','lineHeight','color','letterSpacing']) },
      row: { tag: el.tagName, rect: r(el), style: cs(el, ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','paddingLeft','paddingRight','gap','border','height']) },
      svg: svg ? { rect: r(svg), color: getComputedStyle(svg).color, stroke: getComputedStyle(svg).stroke } : null,
    };
  };
  for (const t of ['New chat','Learning','Library','Images','Plugins','More','Projects','Recents','No projects','Local demo conversation','Upgrade']) out[t] = row(t);
  const brand = [...document.querySelectorAll('a,div,span,button')].find(e => vis(e) && /^(ChatGPT|Socrates)$/.test((e.textContent||'').trim()) && e.getBoundingClientRect().y < 60);
  out.brand = brand ? { rect: r(brand), style: cs(brand, ['fontSize','fontWeight','lineHeight','color','letterSpacing','padding','gap']) } : null;
  const headerBtns = [...document.querySelectorAll('header button, header a, [role=banner] button, [role=banner] a, body > div button, body > div a')].filter(e => { const b = e.getBoundingClientRect(); return vis(e) && b.y < 60 && b.width >= 18 && b.width < 160 && b.height >= 18; }).slice(0, 16);
  out.headerBtns = headerBtns.map(e => ({
    label: e.getAttribute('aria-label') || (e.textContent||'').trim().slice(0, 24),
    rect: r(e),
    style: cs(e, ['backgroundColor','borderRadius','color','fontSize','fontWeight','padding','border','boxShadow']),
    svg: (() => { const s = e.querySelector('svg'); return s ? { rect: r(s), color: getComputedStyle(s).color } : null; })(),
  }));
  const acct = [...document.querySelectorAll('button,a,div')].find(e => { const t = (e.textContent||''); const b = e.getBoundingClientRect(); return vis(e) && b.y > innerHeight - 120 && /Local Dev/.test(t) && t.length < 40 && b.width < 300; });
  out.account = acct ? { tag: acct.tagName, rect: r(acct), style: cs(acct, ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','gap']), html: acct.innerHTML.slice(0, 400) } : null;
  return out;
})()`;

const PROBE_THREAD = `(() => {
  const out = {};
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const vis = (el) => { if (!el) return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const main = document.querySelector('main,[role=main]');
  out.main = main ? { rect: r(main), style: cs(main, ['backgroundColor','padding','display','overflow']) } : null;
  const header = [...document.querySelectorAll('header')].find(e => vis(e) && e.getBoundingClientRect().width > 200);
  out.header = header ? { rect: r(header), style: cs(header, ['backgroundColor','padding','height','gap','borderBottom','boxShadow']) } : null;
  // all visible text blocks in main
  const blocks = [...(main || document).querySelectorAll('p,div,h1,h2,h3,pre,code,button')].filter(e => vis(e));
  const bright = blocks.map(e => ({ el: e })).filter(x => {
    const b = x.el.getBoundingClientRect();
    return b.y > 52 && b.y < innerHeight - 60 && b.width > 200;
  });
  const firstText = bright.find(x => (x.el.textContent||'').trim().length > 20 && x.el.children.length < 6);
  out.sampleText = firstText ? { tag: firstText.el.tagName, text: (firstText.el.textContent||'').trim().slice(0,80), rect: r(firstText.el), style: cs(firstText.el, ['fontSize','fontWeight','lineHeight','color','backgroundColor','padding','margin','borderRadius','letterSpacing']) } : null;
  // user bubble candidates: right aligned rounded
  const bubbles = [...document.querySelectorAll('div')].filter(e => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return vis(e) && parseFloat(s.borderRadius) >= 12 && b.width > 60 && b.width < 700 && b.height > 20 && b.height < 300 && b.y > 40 && b.y < innerHeight; });
  out.bubbles = bubbles.slice(0, 8).map(e => ({ text: (e.textContent||'').trim().slice(0,50), rect: r(e), style: cs(e, ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','maxWidth','marginLeft']) }));
  // message actions
  const actionBtns = [...(main || document).querySelectorAll('button')].filter(e => { const b = e.getBoundingClientRect(); return vis(e) && b.width >= 18 && b.width <= 48 && b.height >= 18 && b.height <= 48 && b.y > 52; });
  out.actionBtns = actionBtns.slice(0, 14).map(e => ({ label: e.getAttribute('aria-label') || (e.textContent||'').trim().slice(0,16), rect: r(e), style: cs(e, ['backgroundColor','borderRadius','color','width','height','padding','border']), svg: (() => { const s = e.querySelector('svg'); return s ? r(s) : null; })() }));
  // composer at bottom
  const form = [...document.querySelectorAll('form,fieldset')].filter(e => vis(e) && e.getBoundingClientRect().width > 300).sort((a,b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y)[0];
  if (form) {
    let c = form;
    for (let i = 0; i < 6 && c.parentElement; i++) { const s = getComputedStyle(c); if (parseFloat(s.borderRadius) >= 10) break; c = c.parentElement; }
    out.composer = { rect: r(c), style: cs(c, ['backgroundColor','borderRadius','padding','boxShadow','border','minHeight','height']), buttons: [...c.querySelectorAll('button')].map(b => ({ label: b.getAttribute('aria-label') || (b.textContent||'').trim().slice(0,20), rect: r(b), style: cs(b, ['backgroundColor','borderRadius','color','width','height','padding','opacity','fontSize']) })) };
  }
  return out;
})()`;

const browser = await chromium.launch();
const result = {};

async function prep(page, tag) {
  await page.goto(tag === 'ref' ? REF : NEXT, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (tag === 'next') {
    const b = page.getByText('Essential cookies only');
    if (await b.count()) await b.first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
}

for (const vp of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: 'dark', isMobile: vp.isMobile || false, hasTouch: vp.hasTouch || false, deviceScaleFactor: 1 });
  for (const [tag, url] of [['ref', REF], ['next', NEXT]]) {
    const page = await ctx.newPage();
    await prep(page, tag);
    result[`${vp.name}-${tag}-home`] = await page.evaluate(PROBE_SIDEBAR);

    // model menu
    try {
      if (vp.name === 'desktop') {
        const trigger = page.locator('button[aria-label*="reasoning"], button[aria-label*="Model selection"], button:has-text("Think")').first();
        if (await trigger.count()) {
          await trigger.click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(500);
          await page.screenshot({ path: new URL(`./menu-${vp.name}-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
          result[`${vp.name}-${tag}-menu`] = await page.evaluate(() => {
            const pop = [...document.querySelectorAll('[role=menu], [role=dialog], [data-placement], .popover, [data-radix-popper-content-wrapper]')].find(e => { const b = e.getBoundingClientRect(); return b.width > 100 && b.height > 40; });
            if (!pop) return null;
            const cs = getComputedStyle(pop);
            const items = [...pop.querySelectorAll('[role=menuitem], [role=menuitemradio], [role=option], button')].slice(0, 8).map(e => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return { text: (e.textContent||'').trim().slice(0,40), rect: {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}, bg: s.backgroundColor, color: s.color, radius: s.borderRadius, padding: s.padding, fontSize: s.fontSize, fontWeight: s.fontWeight, gap: s.gap }; });
            const b = pop.getBoundingClientRect();
            return { tag: pop.tagName, rect: {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}, bg: cs.backgroundColor, radius: cs.borderRadius, padding: cs.padding, shadow: cs.boxShadow, border: cs.border, items };
          });
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(300);
        }
      }
    } catch (e) { result[`${vp.name}-${tag}-menu`] = { error: String(e).slice(0, 120) }; }

    // open first conversation in sidebar
    try {
      const conv = page.locator('a,button').filter({ hasText: tag === 'ref' ? 'Local demo conversation' : '高品质因数与带宽' }).first();
      const link = (await conv.count()) ? conv : page.locator('aside a, nav a').filter({ hasText: /.+/ }).nth(2);
      await link.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(1800);
      result[`${vp.name}-${tag}-thread`] = await page.evaluate(PROBE_THREAD);
      await page.screenshot({ path: new URL(`./thread-${vp.name}-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    } catch (e) { result[`${vp.name}-${tag}-thread`] = { error: String(e).slice(0, 200) }; }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(new URL('./more-measure.json', import.meta.url), JSON.stringify(result, null, 2));
console.log('done');
