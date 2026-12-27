import { chromium } from 'playwright';
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
await pg.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
await pg.waitForTimeout(1500);
const dump = await pg.evaluate(() => {
  const pick = (el, props) => {
    if (!el) return null;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(), o = {};
    for (const p of props) o[p] = cs[p];
    o.rect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    return o;
  };
  const q = (s) => document.querySelector(s);
  const all = [...document.querySelectorAll('*')];
  const byText = (t) => all.find(e => e.children.length === 0 && e.textContent?.trim().includes(t));
  const greeting = byText('agenda');
  const newChat = byText('New chat');
  const recents = byText('Recents');
  const recent = byText('Local demo');
  const props = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','height','border','boxShadow','letterSpacing','fontFamily'];
  const out = {
    body: pick(document.body, props),
    greeting: pick(greeting, props), greetingParent: pick(greeting?.parentElement, props),
    newChat: pick(newChat?.closest('a,div,button'), props),
    recentsLabel: pick(recents, props), recentRow: pick(recent?.closest('a,div,button'), props),
    sidebar: pick(q('nav, aside, [class*=sidebar]'), props),
  };
  // composer: find textbox
  const tb = q('[contenteditable], textarea, [role=textbox]');
  const comp = tb ? (tb.closest('[class*=composer]') ?? tb.parentElement.parentElement) : null;
  out.composer = pick(comp, props.concat(['opacity','borderWidth']));
  // send button: last button in composer area
  if (comp) {
    const btns = [...comp.querySelectorAll('button')];
    out.sendBtn = pick(btns[btns.length-1], props.concat(['opacity','width']));
    out.firstBtn = pick(btns[0], props);
  }
  return out;
});
console.log(JSON.stringify(dump, null, 1));
// nav to chat page for bubble/disclaimer
const c = await pg.evaluate(() => {
  const a = [...document.querySelectorAll('a')].find(x => /demo|conversation/i.test(x.textContent));
  return a?.href;
});
if (c) { await pg.goto(c, { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200); }
const dump2 = await pg.evaluate(() => {
  const pick = (el, props) => {
    if (!el) return null;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(), o = {};
    for (const p of props) o[p] = cs[p];
    o.rect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    return o;
  };
  const props = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','border','boxShadow','textAlign'];
  const all = [...document.querySelectorAll('*')];
  const byText = (t) => all.find(e => e.children.length === 0 && e.textContent?.trim().includes(t));
  const bubble = byText('quantum entanglement') || byText('local demo data');
  const disc = byText('mistakes');
  const worked = byText('Worked');
  return {
    bubble: pick(bubble?.closest('div'), props),
    disclaimer: pick(disc, props),
    worked: pick(worked?.closest('div'), props),
    header: pick(byText('Local tool-flow')?.closest('button,div'), props),
  };
});
console.log(JSON.stringify(dump2, null, 1));
await b.close();
