import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'dark' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:5180/', { waitUntil:'networkidle' });
await page.waitForTimeout(1200);
const cookie = page.getByText('Essential cookies only');
if (await cookie.count()) await cookie.first().click().catch(()=>{});
await page.waitForTimeout(300);
// list sidebar links
const links = await page.evaluate(() => [...document.querySelectorAll('a')].filter(a => a.getBoundingClientRect().y > 320 && a.getBoundingClientRect().y < 700).map(a => ({ text: a.textContent.trim().slice(0,40), href: a.getAttribute('href'), rect: a.getBoundingClientRect().toJSON() })));
console.log('LINKS', JSON.stringify(links));
const target = page.locator('a').filter({ hasText:'高品质因数与带宽' }).first();
if (await target.count()) { await target.click(); } else if (links[0]) { await page.goto('http://127.0.0.1:5180' + links[0].href); }
await page.waitForTimeout(2500);
console.log('URL', page.url());
await page.screenshot({ path: new URL('./thread-fix-desktop-next.png', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1') });
const data = await page.evaluate(() => {
  const out = {};
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const main = document.querySelector('main,[role=main]');
  const bubbles = [...(main||document).querySelectorAll('div')].filter(e => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return b.width > 60 && b.width < 700 && b.height > 20 && b.height < 300 && parseFloat(s.borderRadius) >= 12 && b.y > 52 && b.y < innerHeight; });
  out.bubbles = bubbles.slice(0,6).map(e => ({ text:(e.textContent||'').trim().slice(0,50), rect:r(e), style:cs(e,['fontSize','lineHeight','color','backgroundColor','borderRadius','padding','maxWidth']) }));
  const actionBtns = [...(main||document).querySelectorAll('button')].filter(e => { const b=e.getBoundingClientRect(); return b.width>=18&&b.width<=48&&b.height>=18&&b.height<=48&&b.y>52; });
  out.actions = actionBtns.slice(0,14).map(e => ({ label:e.getAttribute('aria-label')||(e.textContent||'').trim().slice(0,16), rect:r(e), style:cs(e,['backgroundColor','borderRadius','color','width','height','padding']) }));
  const header = [...document.querySelectorAll('header')].find(e => e.getBoundingClientRect().width > 200);
  out.header = header ? { rect:r(header), style:cs(header,['backgroundColor','padding','height','gap','boxShadow']) } : null;
  const paras = [...(main||document).querySelectorAll('p')].filter(e => (e.textContent||'').trim().length > 20).slice(0,4);
  out.paras = paras.map(e => ({ text:(e.textContent||'').trim().slice(0,40), rect:r(e), style:cs(e,['fontSize','lineHeight','color','fontWeight','margin','padding']) }));
  return out;
});
writeFileSync(new URL('./thread-fix-measure.json', import.meta.url), JSON.stringify(data,null,2));
console.log(JSON.stringify(data).slice(0,3000));
await browser.close();
