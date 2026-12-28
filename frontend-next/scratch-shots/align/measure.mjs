// Extract semantic UI measurements from both frontends for numeric diffing.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const PROBE = `(() => {
  const out = {};
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
  const cs = (el, props) => { const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const TYPO = ['fontSize','fontWeight','lineHeight','letterSpacing','color','fontFamily'];
  const BOX = ['backgroundColor','borderRadius','padding','paddingLeft','paddingRight','paddingTop','paddingBottom','border','borderColor','borderWidth','boxShadow','gap'];

  const byText = (txt, tag) => {
    const els = [...document.querySelectorAll(tag || 'a,button,div,span,h1,h2,p')];
    return els.find(e => e.children.length < 6 && (e.textContent || '').trim() === txt)
        || els.find(e => (e.textContent || '').trim().startsWith(txt));
  };
  const svgSize = (el) => { const s = el && el.querySelector('svg'); return s ? r(s) : null; };

  // global surfaces
  out.body = cs(document.body, ['backgroundColor','color','fontFamily','fontSize']);
  const aside = document.querySelector('aside,nav,[class*=sidebar],[class*=Sidebar]') || [...document.querySelectorAll('div')].find(d => { const b = d.getBoundingClientRect(); return b.x === 0 && b.width > 180 && b.width < 340 && b.height > 500; });
  if (aside) { out.sidebar = { rect: r(aside), style: cs(aside, BOX) }; }

  // top bar region: first header-ish row
  const header = document.querySelector('header') || [...document.querySelectorAll('div')].find(d => { const b = d.getBoundingClientRect(); return b.y < 60 && b.height > 30 && b.height < 80 && b.width > 400; });
  if (header) out.header = { rect: r(header), style: cs(header, BOX) };

  const grab = (key, el, props) => { if (!el) return; out[key] = { rect: r(el), style: cs(el, props || [...TYPO, ...BOX]) }; };

  for (const t of ['New chat','Images','Learning','Library','Plugins','More','Projects','Recents','No projects','Local demo conversation','Upgrade']) {
    const el = byText(t);
    if (el) { grab('nav:' + t, el, [...TYPO,'padding','paddingLeft','paddingRight','gap','borderRadius','backgroundColor']); out['nav:'+t].svg = svgSize(el); }
  }

  // greeting: large centered text above composer
  const cand = [...document.querySelectorAll('h1,h2,div,p,span')].filter(e => {
    const b = e.getBoundingClientRect(); const t = (e.textContent||'').trim();
    return t.length > 5 && t.length < 60 && b.width > 200 && b.y > 200 && b.y < innerHeight * 0.7 && Math.abs(b.x + b.width/2 - innerWidth/2) < 250 && e.children.length < 4;
  }).sort((a,b) => parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize));
  if (cand[0]) grab('greeting', cand[0], TYPO.concat(['marginBottom','marginTop','textAlign']));

  // composer: the textarea / contenteditable container
  const ta = document.querySelector('textarea,[contenteditable=true]');
  if (ta) {
    grab('composer:input', ta, TYPO.concat(['padding','height']));
    let box = ta; for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; const b = box.getBoundingClientRect(); if (b.width > 400 && b.height > 44) break; }
    // walk up to the rounded container (the one whose radius > 10)
    let c = ta; let found = null;
    for (let i = 0; i < 8 && c.parentElement; i++) { c = c.parentElement; const s = getComputedStyle(c); if (parseFloat(s.borderRadius) >= 10 && c.getBoundingClientRect().width > 300) { found = c; break; } }
    grab('composer:box', found || box, BOX.concat(['maxWidth','width','minHeight','display','alignItems']));
    out['composer:box'].rect = r(found || box);
    const sendBtn = [...document.querySelectorAll('button')].find(b => { const rc = b.getBoundingClientRect(); const tb = (found||box).getBoundingClientRect(); return rc.y >= tb.y && rc.y <= tb.bottom && rc.x > tb.right - 90 && rc.width < 60; });
    if (sendBtn) { grab('composer:send', sendBtn, ['backgroundColor','borderRadius','width','height','color']); out['composer:send'].svg = svgSize(sendBtn); }
  }

  // suggestion chips
  const chips = [...document.querySelectorAll('button,a')].filter(e => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return parseFloat(s.borderRadius) >= 12 && b.height > 20 && b.height < 60 && b.y > innerHeight*0.45 && b.y < innerHeight*0.8 && (e.textContent||'').trim().length < 40; });
  out.chips = chips.slice(0,8).map(e => ({ text: (e.textContent||'').trim().slice(0,30), rect: r(e), style: cs(e, TYPO.concat(['borderRadius','border','borderColor','backgroundColor','padding','paddingLeft','paddingRight'])) }));

  // user card bottom-left
  const userEl = [...document.querySelectorAll('button,a,div')].find(e => { const b = e.getBoundingClientRect(); return b.y > innerHeight - 90 && b.x < 260 && b.width > 100 && b.height > 30 && b.height < 80; });
  if (userEl) grab('usercard', userEl, TYPO.concat(BOX));

  // all icon-ish buttons in top area for sizes
  out.topButtons = [...document.querySelectorAll('button,a')].filter(e => { const b = e.getBoundingClientRect(); return b.y < 56 && b.width > 20 && b.width < 60; }).slice(0,8).map(e => ({ rect: r(e), svg: svgSize(e), aria: e.getAttribute('aria-label') || (e.textContent||'').trim().slice(0,20) }));

  out.viewport = { w: innerWidth, h: innerHeight };
  out.scrollBg = cs(document.documentElement, ['backgroundColor']);
  return out;
})()`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const result = {};
for (const [tag, url] of [['ref', REF], ['next', NEXT]]) {
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  // dismiss cookie banner on next
  if (tag === 'next') {
    const btn = page.getByText('Essential cookies only');
    if (await btn.count()) await btn.first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  result[tag] = await page.evaluate(PROBE);
  await page.close();
}
await browser.close();
writeFileSync(new URL('./home-measure.json', import.meta.url), JSON.stringify(result, null, 2));
console.log('written home-measure.json');
