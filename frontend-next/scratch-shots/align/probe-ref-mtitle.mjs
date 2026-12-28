import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' }).then(c=>c.newPage());
await p.goto('http://127.0.0.1:4173/c/local-demo-conversation', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(3000);
const out = await p.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(e=>(e.textContent||'').includes('Local tool-flow'));
  if (!btn) return null;
  const s = getComputedStyle(btn); const b=btn.getBoundingClientRect();
  const svg = btn.querySelector('svg');
  return { rect:{x:b.x,y:b.y,w:b.width,h:b.height}, fontSize:s.fontSize, fontWeight:s.fontWeight, lineHeight:s.lineHeight, color:s.color, borderRadius:s.borderRadius, padding:s.padding, gap:s.gap, svg: svg?{w:svg.getBoundingClientRect().width,h:svg.getBoundingClientRect().height}:null, opens: btn.getAttribute('aria-haspopup')||btn.getAttribute('aria-expanded') };
});
console.log(JSON.stringify(out));
await b.close();
