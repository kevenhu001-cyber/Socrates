import { chromium } from 'playwright';
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await pg.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
await pg.waitForTimeout(1200);
const out = await pg.evaluate(() => {
  const pick = (el, props) => {
    if (!el) return null;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(), o = {};
    for (const p of props) o[p] = cs[p];
    o.rect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    o.tag = el.tagName + '.' + (el.className||'').toString().slice(0,60);
    return o;
  };
  const props = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','height','borderColor','boxShadow','opacity'];
  const all = [...document.querySelectorAll('*')];
  const byText = (t) => all.find(e => e.children.length === 0 && e.textContent?.trim().includes(t));
  const res = { body: pick(document.body, props) };
  const newChat = byText('New chat');
  res.newChatRow = pick(newChat?.closest('a,button,[role=button]') ?? newChat?.parentElement, props);
  res.newChatText = pick(newChat, props);
  const recent = byText('Local demo');
  res.recentRow = pick(recent?.closest('a,li,div'), props);
  res.recentsLabel = pick(byText('Recents'), props);
  res.projectsLabel = pick(byText('Projects'), props);
  res.greeting = pick(byText('agenda'), props);
  const nav = document.querySelector('nav') ?? byText('New chat')?.closest('div[class*=sidebar]');
  res.sidebar = pick(nav, props.concat(['borderRight']));
  res.userCard = pick(byText('Local Dev')?.closest('a,div,button'), props);
  // composer shell = element containing textbox with big radius
  const tb = document.querySelector('textarea,[contenteditable=true],[role=textbox]');
  let el = tb, best = null;
  while (el) { const r = parseFloat(getComputedStyle(el).borderRadius); if (r >= 16) { best = el; } el = el.parentElement; }
  res.composerShell = pick(best, props.concat(['width','maxWidth']));
  const inner = tb?.closest('form') ?? tb?.parentElement;
  res.composerInner = pick(inner, props);
  res.placeholder = pick(tb, props);
  return res;
});
console.log(JSON.stringify(out, null, 1));
await b.close();
