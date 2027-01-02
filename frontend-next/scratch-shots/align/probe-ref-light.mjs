import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, colorScheme:'light' });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:30000});
await page.waitForTimeout(2500);
const data = await page.evaluate(() => {
  const r = el => { const b=el.getBoundingClientRect(); return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)}; };
  const st = (el, ps) => { const s=getComputedStyle(el); const o={}; for (const p of ps) o[p]=s[p]; return o; };
  const aside = document.querySelector('aside');
  const newChat = aside?.querySelector('button[data-initial-home-action]');
  const other = [...aside.querySelectorAll('a')].find(a => a.getBoundingClientRect().width>0 && !a.getAttribute('href')?.includes('/c/'));
  const recent = [...aside.querySelectorAll('a')].find(a => a.getAttribute('href')?.includes('/c/'));
  const h2btn = document.querySelector('aside h2 button');
  const composer = document.querySelector('main textarea')?.closest('[class]') ?? null;
  const composeBox = document.querySelector('textarea')?.parentElement?.parentElement;
  const send = [...document.querySelectorAll('main button')].pop();
  return {
    asideBg: aside ? getComputedStyle(aside).backgroundColor : null,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    newChat: newChat ? { style: st(newChat,['color','backgroundColor']), rect:r(newChat) } : null,
    other: other ? { style: st(other,['color']), rect:r(other) } : null,
    recent: recent ? { style: st(recent,['color']), rect:r(recent) } : null,
    h2btn: h2btn ? st(h2btn,['color']) : null,
    composeBox: composeBox ? { style: st(composeBox,['backgroundColor','boxShadow','borderRadius','border','padding']), rect:r(composeBox) } : null,
    send: send ? st(send,['backgroundColor','color','opacity']) : null,
  };
});
console.log(JSON.stringify(data,null,1));
await browser.close();
