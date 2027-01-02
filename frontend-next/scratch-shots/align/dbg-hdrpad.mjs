import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:5180/chat/local-stub-rlc', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const hdr = [...document.querySelectorAll('header')].find(e=>e.getBoundingClientRect().width>0);
  if (!hdr) return 'none';
  const s = getComputedStyle(hdr);
  const slot = hdr.querySelector('[class*=headerSlot]');
  const ss = slot ? getComputedStyle(slot) : null;
  return { cls: hdr.className, pr: s.paddingRight, pl: s.paddingLeft, w: hdr.getBoundingClientRect().width, slotCls: slot?.className, slotPr: ss?.paddingRight, slotPl: ss?.paddingLeft, slotX: slot?.getBoundingClientRect().x, slotW: slot?.getBoundingClientRect().width };
});
console.log(JSON.stringify(out,null,1));
await b.close();
