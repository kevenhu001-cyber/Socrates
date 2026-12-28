import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e=>/Conversation options/.test(e.getAttribute('aria-label')||''));
  if (!btn) return null;
  const s = getComputedStyle(btn);
  const chain = [];
  let e = btn;
  for (let i=0;i<4&&e;i++){ const b=e.getBoundingClientRect(); chain.push({tag:e.tagName, cls:String(e.className).slice(0,60), x:+b.x.toFixed(1)}); e=e.parentElement; }
  return { x: btn.getBoundingClientRect().x, marginLeft: s.marginLeft, marginInlineStart: s.marginInlineStart, chain };
});
console.log(JSON.stringify(out,null,1));
await b.close();
