// Fresh home probe for both frontends (desktop + mobile, dark + light).
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const REF = 'http://127.0.0.1:4173/';
const NEXT = 'http://127.0.0.1:5180/';

const PROBE = `(() => {
  const out = {};
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const vis = (el) => { if (!el) return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const byText = (txt) => [...document.querySelectorAll('a,button,div,span,p,h1,h2,h3,li')].find(e => vis(e) && (e.textContent||'').trim() === txt);

  out.bodyBg = getComputedStyle(document.body).backgroundColor;
  out.htmlBg = getComputedStyle(document.documentElement).backgroundColor;
  const main = document.querySelector('main,[role=main]');
  out.main = main ? { rect: r(main), bg: getComputedStyle(main).backgroundColor, style: cs(main, ['padding','display','flexDirection','overflow']) } : null;

  // sidebar
  const aside = document.querySelector('aside,nav');
  if (aside) out.sidebar = { rect: r(aside), style: cs(aside, ['backgroundColor','padding','paddingLeft','paddingRight','borderRight','borderRightColor','width']) };
  const brand = [...document.querySelectorAll('a,div,span,button')].find(e => vis(e) && /^(ChatGPT|Socrates)$/.test((e.textContent||'').trim()) && e.getBoundingClientRect().y < 60);
  out.brand = brand ? { text: brand.textContent.trim(), rect: r(brand), style: cs(brand, ['fontSize','fontWeight','lineHeight','color','padding','margin']) } : null;
  for (const t of ['New chat','Learning','Library','Images','Plugins','More','Projects','Recents','No projects','Local demo conversation','Upgrade','Sign in']) {
    const el = [...document.querySelectorAll('a,button,div,span,p,h1,h2,h3,li')].find(e => vis(e) && (e.textContent||'').trim() === t && e.getBoundingClientRect().width < 300);
    if (!el) continue;
    out['t:' + t] = { rect: r(el), style: cs(el, ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','paddingLeft','paddingRight','gap','border']), svg: (() => { const s = el.querySelector('svg'); return s ? r(s) : null; })() };
  }

  // top bar
  const header = [...document.querySelectorAll('header')].find(e => vis(e) && e.getBoundingClientRect().width > 200);
  out.header = header ? { rect: r(header), style: cs(header, ['backgroundColor','padding','paddingLeft','paddingRight','height','gap','borderBottom']) } : null;
  out.topButtons = [...document.querySelectorAll('header button, header a, body > div button, body > div a')].filter(e => { const b = e.getBoundingClientRect(); return vis(e) && b.y < 60 && b.width > 18 && b.width < 140 && b.height > 18; }).slice(0, 12).map(e => ({ label: e.getAttribute('aria-label') || (e.textContent||'').trim().slice(0,20), rect: r(e), bg: getComputedStyle(e).backgroundColor, radius: getComputedStyle(e).borderRadius, color: getComputedStyle(e).color, font: getComputedStyle(e).fontSize + '/' + getComputedStyle(e).fontWeight }));

  // greeting
  const texts = [...document.querySelectorAll('h1,h2,h3,div,p,span')].filter(e => {
    const b = e.getBoundingClientRect(); const t = (e.textContent||'').trim();
    return vis(e) && t.length > 5 && t.length < 90 && b.width > 120 && b.y > 100 && b.y < innerHeight * 0.85 && e.children.length <= 3 && e.querySelectorAll('h1').length === 0;
  });
  const greet = texts.sort((a,b) => parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize))[0];
  out.greeting = greet ? { text: (greet.textContent||'').trim().slice(0,40), rect: r(greet), parentRect: r(greet.parentElement), style: cs(greet, ['fontSize','fontWeight','lineHeight','letterSpacing','color','textAlign','minHeight','padding','margin']) } : null;

  // viewport / footer / composer
  const ta = document.querySelector('textarea,[contenteditable=true]');
  if (ta) {
    out.input = { rect: r(ta), style: cs(ta, ['fontSize','lineHeight','color','padding','minHeight','maxHeight','height']) };
    let c = ta; let composer = null;
    for (let i = 0; i < 8 && c.parentElement; i++) { c = c.parentElement; const s = getComputedStyle(c); if (parseFloat(s.borderRadius) >= 10 && c.getBoundingClientRect().width > 300) { composer = c; break; } }
    out.composer = composer ? { rect: r(composer), style: cs(composer, ['backgroundColor','borderRadius','padding','gap','boxShadow','border','width','minHeight','height','gridTemplateAreas','gridTemplateColumns']) } : null;
    if (composer) {
      let p = composer; const chain = [];
      for (let i = 0; i < 5 && p.parentElement; i++) { p = p.parentElement; chain.push({ tag: p.tagName, rect: r(p), style: cs(p, ['padding','gap','marginTop','marginBottom','backgroundColor','width','justifyContent','alignItems']) }); }
      out.composerChain = chain;
      out.composerButtons = [...composer.querySelectorAll('button')].map(b => ({ label: b.getAttribute('aria-label') || (b.textContent||'').trim().slice(0,20), rect: r(b), style: cs(b, ['backgroundColor','borderRadius','color','width','height','padding','fontSize','fontWeight']), svg: (() => { const s = b.querySelector('svg'); return s ? r(s) : null; })() }));
    }
  }
  const ph = [...document.querySelectorAll('p,div,span')].find(e => vis(e) && /Socrates can make mistakes|ChatGPT can make mistakes|AI can make mistakes/i.test(e.textContent||'') && (e.textContent||'').length < 140);
  out.disclaimer = ph ? { text: ph.textContent.trim().slice(0,80), rect: r(ph), style: cs(ph, ['fontSize','lineHeight','color']) } : null;
  const sug = [...document.querySelectorAll('[role=group],ul,[role=list]')].find(e => vis(e) && /suggest|推荐/i.test(e.getAttribute('aria-label') || ''));
  out.suggestions = sug ? { label: sug.getAttribute('aria-label'), rect: r(sug), buttons: [...sug.querySelectorAll('button')].slice(0,6).map(b => ({ t: (b.textContent||'').trim().slice(0,20), rect: r(b), style: cs(b, ['fontSize','borderRadius','backgroundColor','border','padding','height']) })) } : null;

  out.viewport = { w: innerWidth, h: innerHeight };
  return out;
})()`;

const browser = await chromium.launch();
const result = {};
for (const vp of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
]) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    colorScheme: 'dark',
    isMobile: vp.isMobile || false,
    hasTouch: vp.hasTouch || false,
    deviceScaleFactor: 1,
  });
  for (const [tag, url] of [['ref', REF], ['next', NEXT]]) {
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1200);
    if (tag === 'next') {
      const b = page.getByText('Essential cookies only');
      if (await b.count()) await b.first().click().catch(() => {});
      await page.waitForTimeout(400);
    }
    result[`${vp.name}-${tag}`] = await page.evaluate(PROBE);
    await page.screenshot({ path: new URL(`./live-${vp.name}-${tag}.png`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(new URL('./live-measure.json', import.meta.url), JSON.stringify(result, null, 2));
console.log('done');
